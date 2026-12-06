import { getSupabaseClient } from './supabaseClient';
import type {
  AiAdvisorResponse,
  IntakeLog,
  IntakeStatus,
  MaterialClass,
  ModelComparisonData,
  OnnxParityData,
  RecoveryValueEstimate,
  ShiftSummaryResponse,
  Station,
} from '../types';

export async function fetchStations(): Promise<Station[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('stations')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw new Error(`Failed to load stations: ${error.message}`);
  return (data ?? []) as Station[];
}

export async function fetchIntakeLogs(limit = 100): Promise<IntakeLog[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('intake_logs')
    .select('*, stations(name, district)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Failed to load intake logs: ${error.message}`);
  return (data ?? []) as IntakeLog[];
}

export async function updateIntakeVerification(
  id: string,
  status: IntakeStatus,
  operatorOverrideClass: string | null,
  verifiedBy?: string | null
): Promise<IntakeLog> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('intake_logs')
    .update({
      status,
      operator_override_class: operatorOverrideClass || null,
      verified_by: verifiedBy ?? null,
      verified_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*, stations(name, district)')
    .single();
  if (error) throw new Error(`Failed to update intake #${id}: ${error.message}`);
  return data as IntakeLog;
}

export async function uploadWasteImage(
  blob: Blob,
  fileName: string
): Promise<{ publicUrl: string; storagePath: string }> {
  const supabase = getSupabaseClient();
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `web/${Date.now()}-${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from('waste-images')
    .upload(storagePath, blob, {
      contentType: blob.type || 'image/jpeg',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Storage upload failed: ${uploadError.message}`);
  }

  const { data } = supabase.storage
    .from('waste-images')
    .getPublicUrl(storagePath);

  return { publicUrl: data.publicUrl, storagePath };
}

export interface CreateIntakeInput {
  image_url: string | null;
  image_path?: string | null;
  predicted_class: MaterialClass;
  confidence: number;
  class_probabilities?: Record<string, number> | null;
  model_used: string;
  weight_kg: number | null;
  station_id: string;
  collector_id: string;
  ai_advice_summary?: string | null;
  notes?: string | null;
}

export async function insertIntakeLog(
  input: CreateIntakeInput
): Promise<IntakeLog> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('intake_logs')
    .insert({
      image_url: input.image_url,
      image_path: input.image_path ?? null,
      predicted_class: input.predicted_class,
      confidence: input.confidence,
      class_probabilities: input.class_probabilities ?? null,
      model_used: input.model_used,
      weight_kg: input.weight_kg,
      station_id: input.station_id,
      collector_id: input.collector_id,
      status: 'pending',
      notes: input.notes ?? null,
      ai_advice_summary: input.ai_advice_summary ?? null,
    })
    .select('*, stations(name, district)')
    .single();

  if (error) {
    throw new Error(`Failed to submit intake log: ${error.message}`);
  }
  return data as IntakeLog;
}

export function normalizeAiAdvisorPayload(
  raw: Record<string, unknown>,
  fallbackClass: string
): AiAdvisorResponse {
  const steps = Array.isArray(raw.preparation_steps)
    ? raw.preparation_steps.map(String)
    : Array.isArray(raw.steps)
      ? raw.steps.map(String)
      : typeof raw.advice === 'string'
        ? [raw.advice]
        : [];

  const warnings = Array.isArray(raw.contamination_warnings)
    ? raw.contamination_warnings.map(String)
    : Array.isArray(raw.warnings)
      ? raw.warnings.map(String)
      : [];

  const value =
    (raw.estimated_recovery_value_idr as
      | number
      | string
      | RecoveryValueEstimate
      | undefined) ??
    (raw.estimated_value_idr as number | string | undefined) ??
    (raw.recovery_value as number | string | undefined) ??
    'See MRF pricing sheet';

  return {
    ok: typeof raw.ok === 'boolean' ? raw.ok : undefined,
    provider: typeof raw.provider === 'string' ? raw.provider : undefined,
    model: typeof raw.model === 'string' ? raw.model : undefined,
    material_class: String(raw.material_class ?? fallbackClass),
    diversion_priority:
      typeof raw.diversion_priority === 'string'
        ? raw.diversion_priority
        : undefined,
    preparation_steps: steps,
    contamination_warnings: warnings,
    estimated_recovery_value_idr: value,
    recyclability_notes:
      typeof raw.recyclability_notes === 'string'
        ? raw.recyclability_notes
        : typeof raw.summary === 'string'
          ? raw.summary
          : undefined,
    summary: typeof raw.summary === 'string' ? raw.summary : undefined,
    raw,
  };
}

export async function invokeAiAdvisor(params: {
  material_class: string;
  confidence: number;
  weight_kg: number;
  station_name: string;
  notes?: string;
}): Promise<AiAdvisorResponse> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke('ai-advisor', {
    body: params,
  });
  if (error) {
    throw new Error(`ai-advisor error: ${error.message}`);
  }
  const payload = (
    data && typeof data === 'object' ? data : { summary: String(data) }
  ) as Record<string, unknown>;
  return normalizeAiAdvisorPayload(payload, params.material_class);
}

export function normalizeShiftSummaryPayload(
  raw: Record<string, unknown>
): ShiftSummaryResponse {
  const summary =
    typeof raw.executive_summary === 'string'
      ? raw.executive_summary
      : typeof raw.summary === 'string'
        ? raw.summary
        : typeof raw.briefing === 'string'
          ? raw.briefing
          : JSON.stringify(raw);

  const alerts = Array.isArray(raw.contamination_hotspots)
    ? raw.contamination_hotspots.map(String)
    : Array.isArray(raw.contamination_alerts)
      ? raw.contamination_alerts.map(String)
      : Array.isArray(raw.warnings)
        ? raw.warnings.map(String)
        : [];

  const actions = Array.isArray(raw.operator_action_items)
    ? raw.operator_action_items.map(String)
    : Array.isArray(raw.recommended_actions)
      ? raw.recommended_actions.map(String)
      : Array.isArray(raw.actions)
        ? raw.actions.map(String)
        : [];

  const kpis =
    raw.kpis && typeof raw.kpis === 'object'
      ? (raw.kpis as Record<string, unknown>)
      : null;

  const diversionPct =
    typeof raw.diversion_rate_pct === 'number'
      ? raw.diversion_rate_pct
      : typeof kpis?.diversion_rate_pct === 'number'
        ? kpis.diversion_rate_pct
        : undefined;

  return {
    ok: typeof raw.ok === 'boolean' ? raw.ok : undefined,
    provider: typeof raw.provider === 'string' ? raw.provider : undefined,
    model: typeof raw.model === 'string' ? raw.model : undefined,
    executive_summary: summary,
    diversion_rate_assessment:
      typeof raw.diversion_rate_assessment === 'string'
        ? raw.diversion_rate_assessment
        : undefined,
    top_material_stream:
      typeof raw.top_material_stream === 'string'
        ? raw.top_material_stream
        : undefined,
    contamination_alerts: alerts,
    recommended_actions: actions,
    diversion_rate_pct: diversionPct,
    raw,
  };
}

export async function invokeShiftSummary(payload: {
  station_name: string;
  time_window: string;
  logs: Array<{
    predicted_class: string;
    operator_override_class: string | null;
    confidence: number;
    weight_kg: number | null;
    status: string;
  }>;
  stats?: Record<string, unknown>;
}): Promise<ShiftSummaryResponse> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke('shift-summary', {
    body: payload,
  });
  if (error) {
    throw new Error(`shift-summary error: ${error.message}`);
  }
  const obj = (
    data && typeof data === 'object' ? data : { summary: String(data) }
  ) as Record<string, unknown>;
  return normalizeShiftSummaryPayload(obj);
}

export async function fetchModelComparison(): Promise<ModelComparisonData | null> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/model_comparison.json`);
  if (!res.ok) return null;
  return (await res.json()) as ModelComparisonData;
}

export async function fetchOnnxParity(): Promise<OnnxParityData | null> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/onnx_parity.json`);
  if (!res.ok) return null;
  return (await res.json()) as OnnxParityData;
}
