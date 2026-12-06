import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  MATERIAL_CLASSES,
  type AiAdvisorResponse,
  type IntakeLog,
  type ShiftSummaryResponse,
  type Station,
} from '../types';
import { invokeAiAdvisor, invokeShiftSummary } from '../lib/api';
import { effectiveMaterial, formatIdr } from '../lib/formatters';

interface AiInsightsPageProps {
  logs: IntakeLog[];
  stations: Station[];
}

export function AiInsightsPage({ logs, stations }: AiInsightsPageProps) {
  // Shift Summary state
  const [shiftLoading, setShiftLoading] = useState(false);
  const [shiftError, setShiftError] = useState<string | null>(null);
  const [shiftResult, setShiftResult] = useState<ShiftSummaryResponse | null>(
    null
  );

  // Advisor state
  const [materialClass, setMaterialClass] = useState<string>('plastic');
  const [confidence, setConfidence] = useState<string>('0.88');
  const [weightKg, setWeightKg] = useState<string>('2.5');
  const [stationName, setStationName] = useState<string>(
    stations[0]?.name ?? 'UGM Bulaksumur MRF'
  );
  const [notes, setNotes] = useState<string>(
    'PET bottles with caps and slight beverage residue'
  );
  const [advisorLoading, setAdvisorLoading] = useState(false);
  const [advisorError, setAdvisorError] = useState<string | null>(null);
  const [advisorResult, setAdvisorResult] = useState<AiAdvisorResponse | null>(
    null
  );

  async function handleGenerateShiftSummary() {
    setShiftLoading(true);
    setShiftError(null);
    try {
      const breakdown: Record<string, number> = {};
      for (const log of logs) {
        const cls = effectiveMaterial(log);
        breakdown[cls] = (breakdown[cls] || 0) + 1;
      }
      const totalWeight = logs.reduce((s, l) => s + (l.weight_kg ?? 0), 0);

      const res = await invokeShiftSummary({
        station_name: stations[0]?.name ?? 'All Yogyakarta MRF Stations',
        time_window: 'Current Shift (Live Supabase Sync)',
        logs: logs.slice(0, 30).map((l) => ({
          predicted_class: l.predicted_class,
          operator_override_class: l.operator_override_class,
          confidence: l.confidence,
          weight_kg: l.weight_kg,
          status: l.status,
        })),
        stats: {
          total_intakes: logs.length,
          total_weight_kg: Number(totalWeight.toFixed(2)),
          class_breakdown: breakdown,
          pending_count: logs.filter((l) => l.status === 'pending').length,
          verified_count: logs.filter((l) => l.status === 'verified').length,
          rejected_count: logs.filter((l) => l.status === 'rejected').length,
        },
      });
      setShiftResult(res);
    } catch (err) {
      setShiftError(
        err instanceof Error
          ? err.message
          : 'Failed to invoke shift-summary Edge Function.'
      );
    } finally {
      setShiftLoading(false);
    }
  }

  async function handleRunAdvisor(e: FormEvent) {
    e.preventDefault();
    setAdvisorLoading(true);
    setAdvisorError(null);
    try {
      const res = await invokeAiAdvisor({
        material_class: materialClass,
        confidence: Number(confidence) || 0.85,
        weight_kg: Number(weightKg) || 1.0,
        station_name: stationName || stations[0]?.name || 'SortLoop MRF',
        notes,
      });
      setAdvisorResult(res);
    } catch (err) {
      setAdvisorError(
        err instanceof Error
          ? err.message
          : 'Failed to invoke ai-advisor Edge Function.'
      );
    } finally {
      setAdvisorLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-forest">
          SUPABASE EDGE FUNCTIONS · XKIRO AI ADVISORY
        </p>
        <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink">
          AI Shift Summary &amp; Recycling Advisor
        </h1>
        <p className="mt-1 text-sm text-muted">
          Server-side LLM intelligence deployed on Supabase Edge Functions
          (<code>shift-summary</code> &amp; <code>ai-advisor</code>).
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Shift Summary Panel */}
        <section className="rounded-2xl border border-line bg-white p-6 lg:col-span-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-forest" />
              <h2 className="font-display text-xl font-bold text-ink">
                MRF Shift Contamination Briefing
              </h2>
            </div>
            <span className="rounded-full bg-mineral px-3 py-1 font-mono text-xs text-muted">
              {logs.length} logs ready
            </span>
          </div>

          <p className="mb-4 text-sm text-muted">
            Synthesizes current shift intake weights, operator overrides, and
            contamination risks across Yogyakarta MRF stations.
          </p>

          <button
            type="button"
            disabled={shiftLoading}
            onClick={() => void handleGenerateShiftSummary()}
            className="mb-5 flex w-full items-center justify-center gap-2 rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-forest-dark disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {shiftLoading
                ? 'Generating AI Shift Briefing…'
                : 'Generate Shift Summary Report'}
            </span>
          </button>

          {shiftError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {shiftError}
            </div>
          )}

          {shiftResult && (
            <div className="space-y-4 rounded-2xl border border-line bg-mineral/50 p-4">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-forest">
                  Executive Summary
                </h3>
                <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ink">
                  {shiftResult.executive_summary}
                </p>
              </div>

              {shiftResult.contamination_alerts.length > 0 && (
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-800">
                    <AlertTriangle className="h-4 w-4" />
                    <span>Contamination Alerts</span>
                  </h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink">
                    {shiftResult.contamination_alerts.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}

              {shiftResult.recommended_actions.length > 0 && (
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-forest">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Recommended Actions</span>
                  </h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink">
                    {shiftResult.recommended_actions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        {/* AI Recycling Advisor Check */}
        <section className="rounded-2xl border border-line bg-white p-6 lg:col-span-6">
          <div className="mb-4 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-forest" />
            <h2 className="font-display text-xl font-bold text-ink">
              AI Recycling Advisor Check
            </h2>
          </div>

          <form
            onSubmit={(e) => void handleRunAdvisor(e)}
            className="space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="adv-class"
                  className="mb-1 block text-xs font-semibold text-muted"
                >
                  Material
                </label>
                <select
                  id="adv-class"
                  value={materialClass}
                  onChange={(e) => setMaterialClass(e.target.value)}
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm capitalize text-ink outline-none focus:border-forest"
                >
                  {MATERIAL_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="adv-conf"
                  className="mb-1 block text-xs font-semibold text-muted"
                >
                  Confidence (0–1)
                </label>
                <input
                  id="adv-conf"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="1"
                  value={confidence}
                  onChange={(e) => setConfidence(e.target.value)}
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-forest"
                />
              </div>
              <div>
                <label
                  htmlFor="adv-weight"
                  className="mb-1 block text-xs font-semibold text-muted"
                >
                  Weight (kg)
                </label>
                <input
                  id="adv-weight"
                  type="number"
                  step="0.1"
                  min="0.01"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-forest"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="adv-station"
                className="mb-1 block text-xs font-semibold text-muted"
              >
                MRF Station
              </label>
              <input
                id="adv-station"
                type="text"
                value={stationName}
                onChange={(e) => setStationName(e.target.value)}
                className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-forest"
              />
            </div>

            <div>
              <label
                htmlFor="adv-notes"
                className="mb-1 block text-xs font-semibold text-muted"
              >
                Inspection Notes
              </label>
              <textarea
                id="adv-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-forest"
              />
            </div>

            <button
              type="submit"
              disabled={advisorLoading}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-forest bg-forest-light/80 px-4 py-2.5 text-sm font-semibold text-forest transition-colors hover:bg-forest hover:text-white disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {advisorLoading
                  ? 'Consulting AI Advisor…'
                  : 'Check Recycling Preparation & Value'}
              </span>
            </button>
          </form>

          {advisorError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {advisorError}
            </div>
          )}

          {advisorResult && (
            <div className="mt-4 space-y-3 rounded-2xl border border-line bg-mineral/50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-muted">
                  Estimated Recovery Value
                </span>
                <span className="font-mono text-base font-extrabold text-forest">
                  {formatIdr(advisorResult.estimated_recovery_value_idr)}
                </span>
              </div>

              {advisorResult.preparation_steps.length > 0 && (
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-forest">
                    Preparation Steps
                  </h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink">
                    {advisorResult.preparation_steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {advisorResult.contamination_warnings.length > 0 && (
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-amber-800">
                    Contamination Warnings
                  </h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink">
                    {advisorResult.contamination_warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {advisorResult.recyclability_notes && (
                <p className="text-xs leading-relaxed text-muted">
                  {advisorResult.recyclability_notes}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
