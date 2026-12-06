import { describe, expect, it } from 'vitest';
import {
  ONNX_CONFIG,
  preprocessRgbToNchw,
  rankClassPredictions,
  softmax,
} from '../lib/onnxInference';
import { MATERIAL_CLASSES } from '../types';

describe('ONNX inference preprocessing and postprocessing', () => {
  it('computes numerically stable softmax probabilities summing to 1', () => {
    const probs = softmax([1000, 1001, 999, 998, 997, 996]);
    expect(probs).toHaveLength(6);
    const sum = probs.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1.0, 6);
    expect(probs[1]).toBeGreaterThan(probs[0]);
  });

  it('converts RGBA uint8 pixels to ImageNet-normalized NCHW Float32Array', () => {
    // 2x2 image: pixel 0 is pure white (255,255,255,255), pixel 1..3 are black (0,0,0,255)
    const rgba = new Uint8ClampedArray([
      255, 255, 255, 255,
      0, 0, 0, 255,
      0, 0, 0, 255,
      0, 0, 0, 255,
    ]);
    const tensor = preprocessRgbToNchw(rgba, 2, 2);
    expect(tensor).toBeInstanceOf(Float32Array);
    expect(tensor.length).toBe(3 * 2 * 2);

    // Channel 0 (R) pixel 0: (1 - 0.485) / 0.229
    expect(tensor[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    // Channel 1 (G) pixel 0: (1 - 0.456) / 0.224
    expect(tensor[4]).toBeCloseTo((1 - 0.456) / 0.224, 4);
    // Channel 2 (B) pixel 1: (0 - 0.406) / 0.225
    expect(tensor[9]).toBeCloseTo((0 - 0.406) / 0.225, 4);
  });

  it('throws when RGBA buffer is smaller than expected dimensions', () => {
    expect(() => preprocessRgbToNchw(new Uint8ClampedArray(4), 2, 2)).toThrow(
      /Expected RGBA buffer/
    );
  });

  it('ranks top-6 class predictions in descending probability order', () => {
    const logits = [0.1, 0.2, 3.5, 0.4, 1.2, -0.5];
    const ranked = rankClassPredictions(logits);
    expect(ranked).toHaveLength(MATERIAL_CLASSES.length);
    expect(ranked[0].label).toBe('metal');
    expect(ranked[1].label).toBe('plastic');
    expect(ranked[5].label).toBe('trash');
    expect(ONNX_CONFIG.classes).toEqual([
      'cardboard',
      'glass',
      'metal',
      'paper',
      'plastic',
      'trash',
    ]);
  });
});
