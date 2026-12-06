import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Filter,
  Image as ImageIcon,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  MATERIAL_CLASSES,
  type IntakeLog,
  type IntakeStatus,
  type Station,
} from '../types';
import {
  buildIntakeLogsCsv,
  effectiveMaterial,
  formatConfidence,
  formatJakartaDate,
  formatWeightKg,
  MATERIAL_COLORS,
  STATUS_BADGE_STYLES,
} from '../lib/formatters';
import { updateIntakeVerification } from '../lib/api';

interface OperationsPageProps {
  logs: IntakeLog[];
  stations: Station[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onLogUpdated: (updated: IntakeLog) => void;
}

export function OperationsPage({
  logs,
  stations,
  loading,
  onRefresh,
  onLogUpdated,
}: OperationsPageProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | IntakeStatus>('all');
  const [materialFilter, setMaterialFilter] = useState<string>('all');
  const [stationFilter, setStationFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overrideClass, setOverrideClass] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (statusFilter !== 'all' && log.status !== statusFilter) return false;
      if (
        materialFilter !== 'all' &&
        effectiveMaterial(log) !== materialFilter
      ) {
        return false;
      }
      if (stationFilter !== 'all' && log.station_id !== stationFilter) {
        return false;
      }
      return true;
    });
  }, [logs, statusFilter, materialFilter, stationFilter]);

  const stats = useMemo(() => {
    const totalKg = logs.reduce((acc, l) => acc + (l.weight_kg ?? 0), 0);
    const pending = logs.filter((l) => l.status === 'pending').length;
    const verified = logs.filter((l) => l.status === 'verified').length;
    const overridden = logs.filter(
      (l) =>
        l.operator_override_class &&
        l.operator_override_class !== l.predicted_class
    ).length;
    return {
      total: logs.length,
      totalKg,
      pending,
      verified,
      overrideRate: logs.length ? Math.round((overridden / logs.length) * 100) : 0,
    };
  }, [logs]);

  const selectedLog = useMemo(
    () => logs.find((l) => l.id === selectedId) ?? filteredLogs[0] ?? null,
    [logs, selectedId, filteredLogs]
  );

  function selectRow(log: IntakeLog) {
    setSelectedId(log.id);
    setOverrideClass(log.operator_override_class || log.predicted_class);
  }

  async function handleVerify(log: IntakeLog, nextStatus: IntakeStatus) {
    setSavingId(log.id);
    setToast(null);
    try {
      const targetOverride =
        selectedId === log.id && overrideClass
          ? overrideClass === log.predicted_class
            ? null
            : overrideClass
          : log.operator_override_class;
      const updated = await updateIntakeVerification(
        log.id,
        nextStatus,
        targetOverride
      );
      onLogUpdated(updated);
      setToast(
        `Intake ${log.id.slice(0, 8)} marked as ${nextStatus}${
          updated.operator_override_class
            ? ` (override: ${updated.operator_override_class})`
            : ''
        }.`
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingId(null);
    }
  }

  function handleExportCsv() {
    if (!filteredLogs.length) {
      setToast('No intake logs match the current filters to export.');
      return;
    }
    const csv = buildIntakeLogsCsv(filteredLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sortloop-mrf-intakes-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setToast(`Exported ${filteredLogs.length} intake logs to CSV.`);
  }

  return (
    <div className="space-y-6">
      {/* Header & actions */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-forest">
            MRF OPERATIONS &amp; HUMAN-IN-THE-LOOP QA
          </p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink">
            Live Intake &amp; Verification Queue
          </h1>
          <p className="mt-1 text-sm text-muted">
            Synced in real time with field collector Android submissions and
            browser lab intakes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-mineral disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Feed</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-forest px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-forest-dark"
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className="rounded-xl border border-forest/25 bg-forest-light/70 px-4 py-2.5 text-sm font-medium text-forest-dark"
        >
          {toast}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Total Intakes
          </p>
          <p className="mt-1 font-display text-3xl font-extrabold text-ink">
            {stats.total}
          </p>
          <p className="mt-1 text-xs text-muted">
            {stats.verified} verified by operators
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Recorded Mass
          </p>
          <p className="mt-1 font-display text-3xl font-extrabold text-ink">
            {stats.totalKg.toFixed(1)} <span className="text-lg">kg</span>
          </p>
          <p className="mt-1 text-xs text-muted">Across {stations.length} MRF stations</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Pending QA Review
          </p>
          <p className="mt-1 font-display text-3xl font-extrabold text-amber-700">
            {stats.pending}
          </p>
          <p className="mt-1 text-xs text-muted">Awaiting operator sign-off</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Operator Override Rate
          </p>
          <p className="mt-1 font-display text-3xl font-extrabold text-forest">
            {stats.overrideRate}%
          </p>
          <p className="mt-1 text-xs text-muted">Human-in-the-loop corrections</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
          <Filter className="h-4 w-4 text-forest" />
          <span>Filters</span>
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | IntakeStatus)
          }
          className="rounded-lg border border-line bg-mineral/60 px-3 py-1.5 text-sm text-ink outline-none focus:border-forest"
        >
          <option value="all">All statuses</option>
          <option value="pending">Pending review</option>
          <option value="verified">Verified</option>
          <option value="rejected">Rejected</option>
        </select>

        <select
          aria-label="Filter by material"
          value={materialFilter}
          onChange={(e) => setMaterialFilter(e.target.value)}
          className="rounded-lg border border-line bg-mineral/60 px-3 py-1.5 text-sm text-ink outline-none focus:border-forest"
        >
          <option value="all">All materials</option>
          {[...MATERIAL_CLASSES, 'unknown'].map((m) => (
            <option key={m} value={m}>
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by station"
          value={stationFilter}
          onChange={(e) => setStationFilter(e.target.value)}
          className="rounded-lg border border-line bg-mineral/60 px-3 py-1.5 text-sm text-ink outline-none focus:border-forest"
        >
          <option value="all">All MRF stations</option>
          {stations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <span className="ml-auto font-mono text-xs text-muted">
          Showing {filteredLogs.length} of {logs.length} logs
        </span>
      </div>

      {/* Main Split: Feed Table + Selected Verification Inspector */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-2xl border border-line bg-white lg:col-span-8">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-mineral/70 text-xs font-semibold uppercase tracking-wider text-muted">
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">CNN Prediction</th>
                  <th className="px-4 py-3">Override / Final</th>
                  <th className="px-4 py-3">Weight</th>
                  <th className="px-4 py-3">Station</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-12 text-center text-sm text-muted"
                    >
                      No intake logs match your filters. Submit an item from
                      the ONNX CNN Lab or SortLoop Android app.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => {
                    const isSelected = selectedLog?.id === log.id;
                    const finalMat = effectiveMaterial(log);
                    return (
                      <tr
                        key={log.id}
                        onClick={() => selectRow(log)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-forest-light/50'
                            : 'hover:bg-mineral/50'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {log.image_url ? (
                              <img
                                src={log.image_url}
                                alt={log.predicted_class}
                                className="h-11 w-11 rounded-lg border border-line object-cover"
                              />
                            ) : (
                              <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-mineral text-muted">
                                <ImageIcon className="h-4 w-4" />
                              </div>
                            )}
                            <div>
                              <div className="font-mono text-xs font-semibold text-ink">
                                SL-{log.id.slice(0, 6).toUpperCase()}
                              </div>
                              <div className="text-xs text-muted">
                                {formatJakartaDate(log.created_at)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize text-white"
                            style={{
                              backgroundColor:
                                MATERIAL_COLORS[log.predicted_class] ||
                                '#174F46',
                            }}
                          >
                            {log.predicted_class}
                          </span>
                          <div className="mt-1 font-mono text-xs text-muted">
                            {formatConfidence(log.confidence)} · {log.model_used}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {log.operator_override_class ? (
                            <span className="font-semibold capitalize text-forest">
                              {finalMat} (overridden)
                            </span>
                          ) : (
                            <span className="capitalize text-muted">
                              {finalMat}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-ink">
                          {formatWeightKg(log.weight_kg)}
                        </td>
                        <td className="px-4 py-3 text-xs text-ink">
                          {log.stations?.name || 'Unassigned'}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${
                              STATUS_BADGE_STYLES[log.status] ||
                              'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Log QA Panel */}
        <aside className="rounded-2xl border border-line bg-white p-5 lg:col-span-4">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <h2 className="font-display text-lg font-bold text-ink">
              Operator QA Inspector
            </h2>
            {selectedLog && (
              <span className="font-mono text-xs text-muted">
                #{selectedLog.id.slice(0, 8)}
              </span>
            )}
          </div>

          {!selectedLog ? (
            <p className="py-10 text-center text-sm text-muted">
              Select any intake log row to inspect its photo, AI advisory, and
              override classification.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {selectedLog.image_url ? (
                <div className="relative overflow-hidden rounded-xl border border-line bg-mineral">
                  <img
                    src={selectedLog.image_url}
                    alt={`Intake ${selectedLog.predicted_class}`}
                    className="h-52 w-full object-contain"
                  />
                  <a
                    href={selectedLog.image_url}
                    target="_blank"
                    rel="noreferrer"
                    className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1 text-xs font-semibold text-ink shadow-sm hover:bg-white"
                  >
                    <span>Open image</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ) : (
                <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-line bg-mineral text-xs text-muted">
                  No photo attached to this intake
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 rounded-xl bg-mineral p-3 text-xs">
                <div>
                  <span className="text-muted">Model Prediction</span>
                  <p className="mt-0.5 font-semibold capitalize text-ink">
                    {selectedLog.predicted_class} (
                    {formatConfidence(selectedLog.confidence)})
                  </p>
                </div>
                <div>
                  <span className="text-muted">Recorded Weight</span>
                  <p className="mt-0.5 font-mono font-semibold text-ink">
                    {formatWeightKg(selectedLog.weight_kg)}
                  </p>
                </div>
              </div>

              {selectedLog.ai_advice_summary && (
                <div className="rounded-xl border border-forest/20 bg-forest-light/40 p-3 text-xs leading-relaxed text-ink">
                  <span className="font-semibold text-forest">
                    AI Recycling Advice:
                  </span>{' '}
                  {selectedLog.ai_advice_summary}
                </div>
              )}

              <div>
                <label
                  htmlFor="override-select"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted"
                >
                  Operator Override Class
                </label>
                <select
                  id="override-select"
                  value={
                    selectedId === selectedLog.id
                      ? overrideClass
                      : selectedLog.operator_override_class ||
                        selectedLog.predicted_class
                  }
                  onChange={(e) => {
                    setSelectedId(selectedLog.id);
                    setOverrideClass(e.target.value);
                  }}
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm capitalize text-ink outline-none focus:border-forest"
                >
                  {[...MATERIAL_CLASSES, 'unknown'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={savingId === selectedLog.id}
                  onClick={() => void handleVerify(selectedLog, 'verified')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-forest px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-forest-dark disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Verify</span>
                </button>
                <button
                  type="button"
                  disabled={savingId === selectedLog.id}
                  onClick={() => void handleVerify(selectedLog, 'rejected')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-semibold text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-60"
                >
                  <XCircle className="h-4 w-4" />
                  <span>Reject</span>
                </button>
              </div>

              {selectedLog.confidence < 0.65 && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Low model confidence (&lt;65%). Manual visual inspection is
                    strongly recommended before verifying.
                  </span>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
