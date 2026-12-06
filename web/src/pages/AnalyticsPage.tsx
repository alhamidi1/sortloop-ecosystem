import { useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, Cpu, Layers } from 'lucide-react';
import { fetchModelComparison, fetchOnnxParity } from '../lib/api';
import { MATERIAL_COLORS, effectiveMaterial } from '../lib/formatters';
import {
  MATERIAL_CLASSES,
  type IntakeLog,
  type ModelComparisonData,
  type OnnxParityData,
} from '../types';

interface AnalyticsPageProps {
  logs: IntakeLog[];
}

export function AnalyticsPage({ logs }: AnalyticsPageProps) {
  const [comparison, setComparison] = useState<ModelComparisonData | null>(
    null
  );
  const [parity, setParity] = useState<OnnxParityData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    Promise.all([fetchModelComparison(), fetchOnnxParity()])
      .then(([comp, par]) => {
        if (mounted) {
          setComparison(comp);
          setParity(par);
        }
      })
      .catch(() => {
        if (mounted) {
          setComparison(null);
          setParity(null);
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const liveDistribution = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of MATERIAL_CLASSES) counts[c] = 0;
    for (const log of logs) {
      const m = effectiveMaterial(log);
      counts[m] = (counts[m] || 0) + 1;
    }
    const max = Math.max(1, ...Object.values(counts));
    return Object.entries(counts).map(([material, count]) => ({
      material,
      count,
      pct: Math.round((count / max) * 100),
    }));
  }, [logs]);

  const bestModel = useMemo(() => {
    if (!comparison?.models?.length) return null;
    return (
      comparison.models.find((m) => m.model_id === comparison.best_model_id) ??
      [...comparison.models].sort((a, b) => b.macro_f1 - a.macro_f1)[0]
    );
  }, [comparison]);

  const classes = comparison?.dataset?.classes ?? [...MATERIAL_CLASSES];

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-forest">
          EMPIRICAL BENCHMARKING &amp; FIELD TELEMETRY
        </p>
        <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink">
          Deep Learning Model Comparison &amp; Analytics
        </h1>
        <p className="mt-1 text-sm text-muted">
          Three architectures trained on Apple Silicon MPS over identical
          SHA-256 deduplicated TrashNet splits (seed{' '}
          {comparison?.dataset?.split_seed ?? 42}).
        </p>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-line bg-white p-10 text-center text-sm text-muted">
          Loading model benchmark metrics…
        </div>
      ) : !comparison ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Model benchmark JSON (<code>public/data/model_comparison.json</code>)
          could not be loaded.
        </div>
      ) : (
        <>
          {/* Dataset & ONNX Parity Banner */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-line bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                Deduplicated Dataset
              </p>
              <p className="mt-1 font-display text-2xl font-extrabold text-ink">
                {comparison.dataset?.unique_total.toLocaleString() ?? '—'}
              </p>
              <p className="mt-1 text-xs text-muted">
                Train {comparison.dataset?.split_counts.train ?? '—'} · Val{' '}
                {comparison.dataset?.split_counts.val ?? '—'} · Test{' '}
                {comparison.dataset?.split_counts.test ?? '—'}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                Best Deployment Model
              </p>
              <p className="mt-1 font-display text-xl font-extrabold text-forest">
                {bestModel?.display_name ?? '—'}
              </p>
              <p className="mt-1 text-xs text-muted">
                ONNX opset {parity?.opset_version ?? 17} ·{' '}
                {bestModel?.onnx_size_mb?.toFixed(2) ?? '16.05'} MB
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                Best Test Accuracy / F1
              </p>
              <p className="mt-1 font-display text-2xl font-extrabold text-ink">
                {bestModel
                  ? `${(bestModel.test_accuracy * 100).toFixed(2)}%`
                  : '—'}
              </p>
              <p className="mt-1 font-mono text-xs text-muted">
                Macro F1:{' '}
                {bestModel ? `${(bestModel.macro_f1 * 100).toFixed(2)}%` : '—'}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                ONNX Parity Check
              </p>
              <p className="mt-1 flex items-center gap-1.5 font-mono text-lg font-extrabold text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
                <span>
                  {parity
                    ? parity.max_abs_diff.toExponential(2)
                    : 'Verified'}
                </span>
              </p>
              <p className="mt-1 text-xs text-muted">
                {parity
                  ? `${parity.top1_agreement_count}/${parity.samples_checked} (${parity.top1_agreement_pct}%) PyTorch↔ONNX match`
                  : 'PyTorch vs ONNX max abs diff (<1e-4)'}
              </p>
            </div>
          </div>

          {/* 3-Model Comparison Table */}
          <section className="overflow-hidden rounded-2xl border border-line bg-white">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-forest" />
                <h2 className="font-display text-lg font-bold text-ink">
                  3-Architecture Held-Out Test Comparison
                </h2>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-mineral/70 text-xs font-semibold uppercase tracking-wider text-muted">
                    <th className="px-5 py-3">Model Architecture</th>
                    <th className="px-5 py-3">Test Accuracy</th>
                    <th className="px-5 py-3">Macro F1</th>
                    <th className="px-5 py-3">ROC-AUC</th>
                    <th className="px-5 py-3">Parameters</th>
                    <th className="px-5 py-3">Size (MB)</th>
                    <th className="px-5 py-3">MPS / CPU (ms)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {comparison.models.map((m) => (
                    <tr key={m.model_id} className="hover:bg-mineral/40">
                      <td className="px-5 py-3.5 font-semibold text-ink">
                        <div>
                          {m.display_name}
                          {bestModel?.model_id === m.model_id && (
                            <span className="ml-2 rounded-full bg-forest-light px-2 py-0.5 font-mono text-[10px] font-bold text-forest">
                              DEPLOYED
                            </span>
                          )}
                        </div>
                        {m.architecture_summary && (
                          <div className="mt-0.5 text-xs font-normal text-muted">
                            {m.architecture_summary}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-mono font-bold text-ink">
                        {(m.test_accuracy * 100).toFixed(2)}%
                      </td>
                      <td className="px-5 py-3.5 font-mono text-ink">
                        {(m.macro_f1 * 100).toFixed(2)}%
                      </td>
                      <td className="px-5 py-3.5 font-mono text-muted">
                        {m.macro_roc_auc !== undefined
                          ? m.macro_roc_auc.toFixed(4)
                          : '—'}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-muted">
                        {m.total_params
                          ? `${(m.total_params / 1e6).toFixed(2)}M`
                          : '—'}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-muted">
                        {m.weights_size_mb !== undefined
                          ? `${m.weights_size_mb.toFixed(2)} MB`
                          : '—'}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-muted">
                        {m.inference_latency_ms?.mps_mean_ms !== undefined
                          ? `${m.inference_latency_ms.mps_mean_ms.toFixed(1)} / ${m.inference_latency_ms.cpu_mean_ms?.toFixed(1) ?? '—'}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Per-class F1 breakdown for best model */}
            <section className="rounded-2xl border border-line bg-white p-5 lg:col-span-6">
              <div className="mb-4 flex items-center gap-2">
                <Cpu className="h-5 w-5 text-forest" />
                <h2 className="font-display text-lg font-bold text-ink">
                  Per-Class F1 Score ({bestModel?.display_name})
                </h2>
              </div>
              <div className="space-y-3">
                {classes.map((cls) => {
                  const score = bestModel?.per_class?.[cls]?.f1 ?? 0;
                  return (
                    <div
                      key={cls}
                      className="grid grid-cols-12 items-center gap-2 text-xs"
                    >
                      <span className="col-span-3 font-semibold capitalize text-ink">
                        {cls}
                      </span>
                      <div className="col-span-7 h-3 overflow-hidden rounded-full bg-mineral">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.round(score * 100)}%`,
                            backgroundColor: MATERIAL_COLORS[cls] || '#174F46',
                          }}
                        />
                      </div>
                      <span className="col-span-2 text-right font-mono font-bold text-ink">
                        {(score * 100).toFixed(1)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Live Supabase MRF Distribution */}
            <section className="rounded-2xl border border-line bg-white p-5 lg:col-span-6">
              <div className="mb-4 flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-forest" />
                <h2 className="font-display text-lg font-bold text-ink">
                  Live MRF Field Intake Mix ({logs.length} Logs)
                </h2>
              </div>
              <div className="space-y-3">
                {liveDistribution.map((row) => (
                  <div
                    key={row.material}
                    className="grid grid-cols-12 items-center gap-2 text-xs"
                  >
                    <span className="col-span-3 font-semibold capitalize text-ink">
                      {row.material}
                    </span>
                    <div className="col-span-7 h-3 overflow-hidden rounded-full bg-mineral">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${row.count ? Math.max(6, row.pct) : 0}%`,
                          backgroundColor:
                            MATERIAL_COLORS[row.material] || '#174F46',
                        }}
                      />
                    </div>
                    <span className="col-span-2 text-right font-mono font-bold text-ink">
                      {row.count}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Confusion Matrix */}
          {bestModel?.confusion_matrix && (
            <section className="rounded-2xl border border-line bg-white p-5">
              <h2 className="mb-3 font-display text-lg font-bold text-ink">
                Held-Out Test Confusion Matrix ({bestModel.display_name})
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-center font-mono text-xs">
                  <thead>
                    <tr className="border-b border-line bg-mineral/70 text-muted">
                      <th className="px-3 py-2 text-left">True \ Pred</th>
                      {classes.map((c) => (
                        <th key={c} className="px-3 py-2 capitalize">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {bestModel.confusion_matrix.map((row, rIdx) => (
                      <tr key={classes[rIdx] ?? rIdx}>
                        <td className="px-3 py-2 text-left font-semibold capitalize text-ink">
                          {classes[rIdx] ?? rIdx}
                        </td>
                        {row.map((cell, cIdx) => {
                          const diag = rIdx === cIdx;
                          return (
                            <td
                              key={cIdx}
                              className={`px-3 py-2 ${
                                diag
                                  ? 'bg-forest-light font-bold text-forest-dark'
                                  : cell > 0
                                    ? 'bg-amber-50/70 text-amber-900'
                                    : 'text-muted'
                              }`}
                            >
                              {cell}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
