import 'dart:math' as math;
import 'dart:typed_data';
import 'package:flutter/services.dart';
import 'package:image/image.dart' as img;
import '../config/app_config.dart';
import '../models/intake_models.dart';

class OnnxClassifierService {
  static const MethodChannel _channel = MethodChannel('sortloop/onnx');

  /// Decodes JPEG/PNG bytes, resizes to [inputSize]x[inputSize], and outputs
  /// an ImageNet-normalized NCHW Float32List ([1, 3, H, W]).
  static Float32List preprocessImageBytes(
    Uint8List bytes, {
    int inputSize = AppConfig.modelInputSize,
  }) {
    final decoded = img.decodeImage(bytes);
    if (decoded == null) {
      throw const FormatException('Unable to decode image bytes.');
    }
    final resized = img.copyResize(
      decoded,
      width: inputSize,
      height: inputSize,
      interpolation: img.Interpolation.linear,
    );

    final pixelCount = inputSize * inputSize;
    final tensor = Float32List(3 * pixelCount);
    const mean = AppConfig.imagenetMean;
    const std = AppConfig.imagenetStd;

    var idx = 0;
    for (var y = 0; y < inputSize; y++) {
      for (var x = 0; x < inputSize; x++) {
        final pixel = resized.getPixel(x, y);
        tensor[idx] = ((pixel.r / 255.0) - mean[0]) / std[0];
        tensor[pixelCount + idx] = ((pixel.g / 255.0) - mean[1]) / std[1];
        tensor[2 * pixelCount + idx] = ((pixel.b / 255.0) - mean[2]) / std[2];
        idx++;
      }
    }
    return tensor;
  }

  /// Numerically stable softmax across raw model logits.
  static List<double> softmax(List<double> logits) {
    if (logits.isEmpty) return const [];
    final maxVal = logits.reduce(math.max);
    final exps = logits.map((v) => math.exp(v - maxVal)).toList();
    final sum = exps.fold<double>(0.0, (a, b) => a + b);
    return exps.map((e) => e / (sum == 0 ? 1.0 : sum)).toList();
  }

  static List<ClassScore> rankLogits(
    List<double> logits, {
    List<String> classes = AppConfig.materialClasses,
  }) {
    if (logits.length != classes.length) {
      throw ArgumentError(
        'Expected ${classes.length} logits, received ${logits.length}.',
      );
    }
    final probs = softmax(logits);
    final scores = List<ClassScore>.generate(
      classes.length,
      (i) => ClassScore(label: classes[i], probability: probs[i]),
    )..sort((a, b) => b.probability.compareTo(a.probability));
    return scores;
  }

  Future<ClassificationResult> classifyBytes(Uint8List imageBytes) async {
    final tensor = preprocessImageBytes(imageBytes);
    final sw = Stopwatch()..start();
    final raw = await _channel.invokeMethod<List<dynamic>>('runInference', {
      'assetPath': AppConfig.onnxModelAsset,
      'input': tensor,
      'shape': [1, 3, AppConfig.modelInputSize, AppConfig.modelInputSize],
    });
    sw.stop();

    if (raw == null || raw.isEmpty) {
      throw StateError('On-device ONNX Runtime returned empty output.');
    }

    final logits = raw.map((e) => (e as num).toDouble()).toList();
    final scores = rankLogits(logits);

    return ClassificationResult(
      topClass: scores.first.label,
      confidence: scores.first.probability,
      scores: scores,
      latencyMs: sw.elapsedMilliseconds,
    );
  }
}
