import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:sortloop_mobile/models/intake_models.dart';
import 'package:sortloop_mobile/screens/auth_screen.dart';
import 'package:sortloop_mobile/services/onnx_classifier_service.dart';
import 'package:sortloop_mobile/services/supabase_service.dart';

void main() {
  group('ONNX preprocessing & probability ranking', () {
    test('softmax produces normalized probabilities summing to 1.0', () {
      final probs = OnnxClassifierService.softmax([2.0, 1.0, 0.0, -1.0, 0.5, 0.2]);
      expect(probs.length, 6);
      final total = probs.reduce((a, b) => a + b);
      expect(total, closeTo(1.0, 1e-6));
      expect(probs[0], greaterThan(probs[1]));
    });

    test('rankLogits returns top-6 classes sorted descending', () {
      final ranked = OnnxClassifierService.rankLogits([0.1, 0.2, 4.0, 0.3, 1.5, -0.4]);
      expect(ranked.length, 6);
      expect(ranked.first.label, 'metal');
      expect(ranked.last.label, 'trash');
    });

    test('preprocessImageBytes resizes and normalizes to NCHW float32', () {
      final image = img.Image(width: 4, height: 4);
      img.fill(image, color: img.ColorRgb8(255, 255, 255));
      final encoded = Uint8List.fromList(img.encodePng(image));

      final tensor = OnnxClassifierService.preprocessImageBytes(
        encoded,
        inputSize: 8,
      );
      expect(tensor.length, 3 * 8 * 8);
      // White pixel normalized with ImageNet R channel: (1 - 0.485) / 0.229
      expect(tensor[0], closeTo((1.0 - 0.485) / 0.229, 1e-3));
    });
  });

  group('Model JSON parsing', () {
    test('IntakeLogItem resolves effective override class cleanly', () {
      final item = IntakeLogItem.fromJson({
        'id': 'abc-123',
        'predicted_class': 'plastic',
        'operator_override_class': 'glass',
        'confidence': 0.85,
        'status': 'verified',
        'weight_kg': 2.5,
        'created_at': '2026-12-07T02:00:00Z',
        'stations': {'name': 'UGM Bulaksumur MRF'},
      });

      expect(item.effectiveClass, 'glass');
      expect(item.stationName, 'UGM Bulaksumur MRF');
      expect(item.weightKg, 2.5);
    });
  });

  group('AuthScreen widget', () {
    testWidgets('renders Google Sign-In, Email login, and Demo Reviewer button', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: AuthScreen(supabase: SupabaseService()),
        ),
      );

      expect(find.text('Fill Demo Reviewer Account'), findsOneWidget);
      expect(find.text('Continue with Google'), findsOneWidget);
      expect(find.text('Sign In'), findsOneWidget);
    });
  });
}
