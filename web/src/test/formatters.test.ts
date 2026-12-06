import { describe, expect, it } from 'vitest';
import {
  buildIntakeLogsCsv,
  effectiveMaterial,
  escapeCsvCell,
  formatConfidence,
  formatIdr,
  formatWeightKg,
} from '../lib/formatters';
import type { IntakeLog } from '../types';

describe('Data formatters and CSV export', () => {
  it('formats confidence from 0-1 range and percentage range', () => {
    expect(formatConfidence(0.874)).toBe('87%');
    expect(formatConfidence(92.3)).toBe('92%');
    expect(formatConfidence(Number.NaN)).toBe('0%');
  });

  it('formats weight in kg with null fallback', () => {
    expect(formatWeightKg(1.25)).toBe('1.25 kg');
    expect(formatWeightKg(null)).toBe('Not recorded');
  });

  it('escapes commas, quotes, and newlines in CSV cells', () => {
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('builds valid CSV with effective override material', () => {
    const sampleLogs: IntakeLog[] = [
      {
        id: '11111111-2222-3333-4444-555555555555',
        image_url: 'https://example.com/a.jpg',
        predicted_class: 'plastic',
        confidence: 0.72,
        model_used: 'mobilenetv3_large',
        operator_override_class: 'glass',
        weight_kg: 1.5,
        station_id: 'st-1',
        collector_id: 'col-1',
        status: 'verified',
        ai_advice_summary: 'Rinse bottle, remove cap',
        created_at: '2026-12-07T01:00:00Z',
        stations: { name: 'UGM MRF' },
      },
    ];

    expect(effectiveMaterial(sampleLogs[0])).toBe('glass');
    const csv = buildIntakeLogsCsv(sampleLogs);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('effective_class');
    expect(lines[1]).toContain('UGM MRF,plastic,0.7200,glass,glass,1.5,verified');
  });

  it('formats IDR values cleanly', () => {
    expect(formatIdr(4500)).toMatch(/IDR\s+4[.,]500/);
    expect(formatIdr(undefined)).toBe('N/A');
  });
});
