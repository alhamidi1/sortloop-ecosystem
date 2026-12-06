import { useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Send,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import {
  MATERIAL_CLASSES,
  type InferenceResult,
  type IntakeLog,
  type MaterialClass,
  type Station,
} from '../types';
import { runImageInference } from '../lib/onnxInference';
import {
  insertIntakeLog,
  invokeAiAdvisor,
  uploadWasteImage,
} from '../lib/api';
import { MATERIAL_COLORS } from '../lib/formatters';

interface InferenceLabPageProps {
  user: User;
  stations: Station[];
  onIntakeCreated: (log: IntakeLog) => void;
}

export function InferenceLabPage({
  user,
  stations,
  onIntakeCreated,
}: InferenceLabPageProps) {
  const sampleBase = `${import.meta.env.BASE_URL}samples/`;
  const [selectedSample, setSelectedSample] = useState<MaterialClass>('cardboard');
  const [previewUrl, setPreviewUrl] = useState<string>(
    `${sampleBase}cardboard.jpg`
  );
  const [imageLabel, setImageLabel] = useState<string>(
    'TrashNet held-out sample · cardboard'
  );
  const [selectedBlob, setSelectedBlob] = useState<Blob | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('cardboard.jpg');

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<InferenceResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Submission state
  const [stationId, setStationId] = useState<string>(stations[0]?.id ?? '');
  const [weightKg, setWeightKg] = useState<string>('0.5');
  const [submitting, setSubmitting] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);

  function chooseSample(mat: MaterialClass) {
    setSelectedSample(mat);
    setPreviewUrl(`${sampleBase}${mat}.jpg`);
    setImageLabel(`TrashNet held-out sample · ${mat}`);
    setSelectedBlob(null);
    setSelectedFileName(`${mat}.jpg`);
    setResult(null);
    setError(null);
    setSubmitNotice(null);
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please choose a JPG, PNG, or WebP image.');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setImageLabel(file.name);
    setSelectedBlob(file);
    setSelectedFileName(file.name);
    setResult(null);
    setError(null);
    setSubmitNotice(null);
  }

  function onFileInput(e: ChangeEvent<HTMLInputElement>) {
    handleFile(e.target.files?.[0]);
    e.target.value = '';
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    handleFile(e.dataTransfer.files?.[0]);
  }

  async function handleRunInference() {
    setRunning(true);
    setError(null);
    setSubmitNotice(null);
    try {
      const res = await runImageInference(previewUrl);
      setResult(res);
      if (!stationId && stations.length > 0) {
        setStationId(stations[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'ONNX Runtime Web inference failed.'
      );
    } finally {
      setRunning(false);
    }
  }

  async function handleSubmitToSupabase(e: FormEvent) {
    e.preventDefault();
    if (!result) return;
    const chosenStation = stationId || stations[0]?.id;
    if (!chosenStation) {
      setError('No MRF station available in Supabase.');
      return;
    }

    const weightVal = weightKg.trim() ? Number(weightKg) : null;
    if (weightVal !== null && (!Number.isFinite(weightVal) || weightVal <= 0)) {
      setError('Enter a valid positive weight in kg.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSubmitNotice(null);

    try {
      let blobToUpload = selectedBlob;
      if (!blobToUpload) {
        const res = await fetch(previewUrl);
        blobToUpload = await res.blob();
      }
      const { publicUrl, storagePath } = await uploadWasteImage(
        blobToUpload,
        selectedFileName
      );

      const stationObj = stations.find((s) => s.id === chosenStation);
      let adviceSummary: string | null = null;
      try {
        const advisor = await invokeAiAdvisor({
          material_class: result.topClass,
          confidence: result.confidence,
          weight_kg: weightVal ?? 0.5,
          station_name: stationObj?.name ?? 'SortLoop MRF',
          notes: 'Submitted from browser ONNX CNN Inference Lab',
        });
        adviceSummary =
          advisor.summary ||
          advisor.preparation_steps.slice(0, 2).join(' ') ||
          advisor.recyclability_notes ||
          null;
      } catch {
        adviceSummary = null;
      }

      const classProbabilities: Record<string, number> = {};
      for (const s of result.scores) {
        classProbabilities[s.label] = Number(s.probability.toFixed(6));
      }

      const created = await insertIntakeLog({
        image_url: publicUrl,
        image_path: storagePath,
        predicted_class: result.topClass,
        confidence: result.confidence,
        class_probabilities: classProbabilities,
        model_used: 'mobilenet_v3_large_onnx_web',
        weight_kg: weightVal,
        station_id: chosenStation,
        collector_id: user.id,
        ai_advice_summary: adviceSummary,
      });

      onIntakeCreated(created);
      setSubmitNotice(
        `Submitted ${result.topClass} (${Math.round(
          result.confidence * 100
        )}%) to Supabase intake_logs!`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to submit to Supabase.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-forest">
          EDGE AI · ONNX RUNTIME WEB (WASM)
        </p>
        <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink">
          Browser CNN Inference Lab
        </h1>
        <p className="mt-1 text-sm text-muted">
          Runs <code>public/model/sortloop.onnx</code> locally inside your
          browser via WebAssembly—no image leaves your device until you choose
          to sync an intake.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Image Inspection Tray & Samples */}
        <section className="rounded-2xl border border-line bg-white p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-ink">
              1. Inspect Material Image
            </h2>
            <span className="rounded-full bg-mineral px-3 py-1 font-mono text-xs text-muted">
              1:1 Local Tray
            </span>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
            className="relative flex h-72 items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-line bg-mineral p-4"
          >
            <span className="tray-corner left-3 top-3 border-l-2 border-t-2" />
            <span className="tray-corner right-3 top-3 border-r-2 border-t-2" />
            <span className="tray-corner bottom-3 left-3 border-b-2 border-l-2" />
            <span className="tray-corner bottom-3 right-3 border-b-2 border-r-2" />

            <img
              src={previewUrl}
              alt={imageLabel}
              className="max-h-full max-w-full rounded-xl object-contain shadow-sm"
            />
            <span className="absolute bottom-3 left-4 rounded-md bg-white/90 px-2.5 py-1 font-mono text-[11px] font-medium text-ink shadow-sm">
              {imageLabel}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-mineral">
              <Upload className="h-4 w-4 text-forest" />
              <span>Upload Photo</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={onFileInput}
                className="hidden"
              />
            </label>
            <span className="text-xs text-muted">
              Or drag &amp; drop JPG, PNG, WebP
            </span>
          </div>

          <div className="mt-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
              TrashNet Held-Out Samples
            </p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {MATERIAL_CLASSES.map((mat) => {
                const active =
                  !selectedBlob && selectedSample === mat;
                return (
                  <button
                    key={mat}
                    type="button"
                    onClick={() => chooseSample(mat)}
                    className={`flex flex-col items-center rounded-xl border p-1.5 text-xs font-medium capitalize transition-all ${
                      active
                        ? 'border-forest bg-forest-light text-forest shadow-sm'
                        : 'border-line bg-white text-ink hover:bg-mineral'
                    }`}
                  >
                    <img
                      src={`${sampleBase}${mat}.jpg`}
                      alt={mat}
                      className="mb-1 h-11 w-full rounded-lg object-cover"
                    />
                    <span>{mat}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Inference Results & Supabase Submission */}
        <section className="flex flex-col justify-between rounded-2xl border border-line bg-white p-5 lg:col-span-6">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-ink">
                2. Top-6 Softmax Probabilities
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-forest-light px-3 py-1 font-mono text-xs font-semibold text-forest">
                <Cpu className="h-3.5 w-3.5" />
                <span>WASM CNN</span>
              </span>
            </div>

            <button
              type="button"
              disabled={running}
              onClick={() => void handleRunInference()}
              className="mb-5 flex w-full items-center justify-center gap-2 rounded-xl bg-forest px-4 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-forest-dark disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {running
                  ? 'Running ONNX Inference…'
                  : 'Run Local CNN Classification'}
              </span>
            </button>

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
              >
                {error}
              </div>
            )}

            {submitNotice && (
              <div
                role="status"
                className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{submitNotice}</span>
              </div>
            )}

            {!result ? (
              <div className="rounded-2xl border border-dashed border-line bg-mineral/60 p-8 text-center">
                <p className="text-sm font-medium text-ink">
                  Ready to classify material
                </p>
                <p className="mt-1 text-xs text-muted">
                  Select a TrashNet sample or upload your own photo, then click{' '}
                  <strong>Run Local CNN Classification</strong>.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-2xl bg-mineral p-4">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-muted">
                      Predicted Material
                    </span>
                    <p className="mt-0.5 font-display text-3xl font-extrabold capitalize text-ink">
                      {result.topClass}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="font-mono text-2xl font-extrabold text-forest">
                      {(result.confidence * 100).toFixed(1)}%
                    </span>
                    <p className="font-mono text-xs text-muted">
                      {result.latencyMs} ms · {result.modelInputSize}×
                      {result.modelInputSize}
                    </p>
                  </div>
                </div>

                {result.confidence < 0.65 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Uncertain prediction (&lt;65% confidence). Operator review
                      is advised before routing.
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  {result.scores.map((s) => (
                    <div
                      key={s.label}
                      className="grid grid-cols-12 items-center gap-2 text-xs"
                    >
                      <span className="col-span-3 font-medium capitalize text-ink">
                        {s.label}
                      </span>
                      <div className="col-span-7 h-2.5 overflow-hidden rounded-full bg-mineral">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(2, s.probability * 100)}%`,
                            backgroundColor:
                              MATERIAL_COLORS[s.label] || '#174F46',
                          }}
                        />
                      </div>
                      <span className="col-span-2 text-right font-mono font-semibold text-muted">
                        {(s.probability * 100).toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {result && (
            <form
              onSubmit={(e) => void handleSubmitToSupabase(e)}
              className="mt-6 space-y-3 border-t border-line pt-4"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                3. Sync Prediction to Supabase MRF Log
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="lab-station"
                    className="mb-1 block text-xs font-medium text-muted"
                  >
                    MRF Station
                  </label>
                  <select
                    id="lab-station"
                    value={stationId || stations[0]?.id || ''}
                    onChange={(e) => setStationId(e.target.value)}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-forest"
                  >
                    {stations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="lab-weight"
                    className="mb-1 block text-xs font-medium text-muted"
                  >
                    Weight (kg)
                  </label>
                  <input
                    id="lab-weight"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="10000"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-forest"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-forest bg-forest-light/80 px-4 py-2.5 text-sm font-semibold text-forest transition-colors hover:bg-forest hover:text-white disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                <span>
                  {submitting
                    ? 'Uploading & Requesting AI Advice…'
                    : 'Submit to Supabase MRF Queue'}
                </span>
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
