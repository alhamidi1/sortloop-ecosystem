import { describe, expect, it } from 'vitest';
import {
  normalizeAiAdvisorPayload,
  normalizeShiftSummaryPayload,
} from '../lib/api';
import { getOAuthRedirectUrl } from '../lib/supabaseClient';

describe('API normalizers and OAuth helpers', () => {
  it('normalizes ai-advisor responses with alternate key names', () => {
    const normalized = normalizeAiAdvisorPayload(
      {
        material_class: 'plastic',
        steps: ['Rinse residue', 'Crush bottle'],
        warnings: ['Remove non-PET PVC label'],
        estimated_value_idr: 3500,
        summary: 'Clean PET yields higher value.',
      },
      'plastic'
    );

    expect(normalized.material_class).toBe('plastic');
    expect(normalized.preparation_steps).toEqual([
      'Rinse residue',
      'Crush bottle',
    ]);
    expect(normalized.contamination_warnings).toEqual([
      'Remove non-PET PVC label',
    ]);
    expect(normalized.estimated_recovery_value_idr).toBe(3500);
  });

  it('normalizes shift-summary responses across structured or text payloads', () => {
    const normalized = normalizeShiftSummaryPayload({
      executive_summary: 'Shift diverted 42 kg with 94% purity.',
      contamination_hotspots: ['Wet cardboard batch at Station 2'],
      operator_action_items: ['Inspect plastic bale moisture'],
      kpis: { diversion_rate_pct: 82.5 },
    });

    expect(normalized.executive_summary).toContain('42 kg');
    expect(normalized.contamination_alerts).toHaveLength(1);
    expect(normalized.recommended_actions).toHaveLength(1);
    expect(normalized.diversion_rate_pct).toBe(82.5);
  });

  it('computes GitHub Pages OAuth redirect URL using Vite BASE_URL', () => {
    const redirect = getOAuthRedirectUrl();
    expect(redirect).toContain('/sortloop-ecosystem/');
  });
});
