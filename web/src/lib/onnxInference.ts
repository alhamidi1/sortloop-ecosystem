import * as ort from 'onnxruntime-web';
import {
  MATERIAL_CLASSES,
  type ClassPrediction,
  type InferenceResult,
  type MaterialClass,
} from '../types';

// Default preprocessing configuration (synced with PyTorch/ONNX export specification)
export const ONNX_CONFIG = {
  modelPath: `${import.meta.env.BASE_URL}model/sortloop.onnx`,
  ortWasmPath: `${import.meta.env.BASE_URL}ort/`,
  inputName: 'image',
  outputName: 'logits',
  inputSize: 224,
  mean: [0.485, 0.456, 0.406] as const,
  std: [0.229, 0.224, 0.225] as const,
  classes: [...MATERIAL_CLASSES] as MaterialClass[],
};

let cachedSession: ort.InferenceSession | null = null;

export function softmax(logits: ArrayLike<number>): number[] {
  const arr = Array.from(logits);
  if (arr.length === 0) return [];
  const maxVal = Math.max(...arr);
  const exps = arr.map((v) => Math.exp(v - maxVal));
  const sum = exps.reduce((acc, v) => acc + v, 0);
  return exps.map((v) => v / (sum || 1));
}

export function preprocessRgbToNchw(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  mean: readonly [number, number, number] = ONNX_CONFIG.mean,
  std: readonly [number, number, number] = ONNX_CONFIG.std
): Float32Array {
  const pixelCount = width * height;
  if (rgba.length < pixelCount * 4) {
    throw new Error(
      `Expected RGBA buffer of at least ${pixelCount * 4} bytes, got ${rgba.length}.`
    );
  }
  const tensor = new Float32Array(3 * pixelCount);
  for (let p = 0; p < pixelCount; p++) {
    const base = p * 4;
    tensor[p] = (rgba[base] / 255 - mean[0]) / std[0];
    tensor[pixelCount + p] = (rgba[base + 1] / 255 - mean[1]) / std[1];
    tensor[2 * pixelCount + p] = (rgba[base + 2] / 255 - mean[2]) / std[2];
  }
  return tensor;
}

export function rankClassPredictions(
  logits: ArrayLike<number>,
  classes: readonly MaterialClass[] = ONNX_CONFIG.classes
): ClassPrediction[] {
  if (logits.length !== classes.length) {
    throw new Error(
      `Expected ${classes.length} logits, received ${logits.length}.`
    );
  }
  const probs = softmax(logits);
  return classes
    .map((label, idx) => ({ label, probability: probs[idx] }))
    .sort((a, b) => b.probability - a.probability);
}

export async function getOnnxSession(): Promise<ort.InferenceSession> {
  if (cachedSession) return cachedSession;

  ort.env.wasm.wasmPaths = ONNX_CONFIG.ortWasmPath;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;

  const response = await fetch(ONNX_CONFIG.modelPath);
  if (!response.ok) {
    throw new Error(
      `Failed to download ONNX model (${response.status} ${response.statusText}).`
    );
  }
  const buffer = await response.arrayBuffer();
  cachedSession = await ort.InferenceSession.create(buffer, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return cachedSession;
}

export async function runImageInference(imageSrc: string): Promise<InferenceResult> {
  const session = await getOnnxSession();

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = imageSrc;
  await img.decode();

  const size = ONNX_CONFIG.inputSize;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for preprocessing.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  const nchw = preprocessRgbToNchw(data, size, size);
  const inputName = session.inputNames[0] || ONNX_CONFIG.inputName;
  const outputName = session.outputNames[0] || ONNX_CONFIG.outputName;
  const inputTensor = new ort.Tensor('float32', nchw, [1, 3, size, size]);

  const start = performance.now();
  const outputs = await session.run({ [inputName]: inputTensor });
  const latencyMs = Math.round(performance.now() - start);

  const outputTensor = outputs[outputName] ?? Object.values(outputs)[0];
  if (!outputTensor) {
    throw new Error('ONNX session returned no output tensor.');
  }

  const scores = rankClassPredictions(outputTensor.data as Float32Array);
  return {
    topClass: scores[0].label,
    confidence: scores[0].probability,
    scores,
    latencyMs,
    modelInputSize: size,
  };
}
