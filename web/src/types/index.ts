export const MATERIAL_CLASSES = [
  'cardboard',
  'glass',
  'metal',
  'paper',
  'plastic',
  'trash',
] as const;

export type MaterialClass = (typeof MATERIAL_CLASSES)[number];
export type OverrideMaterialClass = MaterialClass | 'unknown';
export type IntakeStatus = 'pending' | 'verified' | 'rejected';

export interface Station {
  id: string;
  code?: string;
  name: string;
  district?: string;
  address?: string;
  station_type?: string;
  capacity_kg_day?: number;
  is_active?: boolean;
}

export interface IntakeLog {
  id: string;
  image_url: string | null;
  image_path?: string | null;
  predicted_class: MaterialClass;
  confidence: number;
  class_probabilities?: Record<string, number> | null;
  model_used: string;
  operator_override_class: string | null;
  weight_kg: number | null;
  station_id: string | null;
  collector_id: string | null;
  verified_by?: string | null;
  status: IntakeStatus;
  notes?: string | null;
  ai_advice_summary: string | null;
  created_at: string;
  verified_at?: string | null;
  stations?: { name: string; district?: string } | null;
}

export interface ClassPrediction {
  label: MaterialClass;
  probability: number;
}

export interface InferenceResult {
  topClass: MaterialClass;
  confidence: number;
  scores: ClassPrediction[];
  latencyMs: number;
  modelInputSize: number;
}

export interface RecoveryValueEstimate {
  min_idr_per_kg?: number;
  max_idr_per_kg?: number;
  estimated_batch_idr?: number;
  market_grade?: string;
  note?: string;
}

export interface AiAdvisorResponse {
  ok?: boolean;
  provider?: string;
  model?: string;
  material_class: string;
  diversion_priority?: string;
  preparation_steps: string[];
  contamination_warnings: string[];
  estimated_recovery_value_idr: number | string | RecoveryValueEstimate;
  recyclability_notes?: string;
  summary?: string;
  raw?: unknown;
}

export interface ShiftSummaryResponse {
  ok?: boolean;
  provider?: string;
  model?: string;
  executive_summary: string;
  diversion_rate_assessment?: string;
  top_material_stream?: string;
  contamination_alerts: string[];
  recommended_actions: string[];
  diversion_rate_pct?: number;
  raw?: unknown;
}

export interface PerClassMetrics {
  precision: number;
  recall: number;
  f1: number;
  support: number;
  roc_auc?: number;
}

export interface ModelMetricEntry {
  model_id: string;
  display_name: string;
  architecture_summary?: string;
  epochs_trained?: number;
  best_epoch?: number;
  training_seconds?: number;
  total_params?: number;
  trainable_params?: number;
  weights_size_mb?: number;
  onnx_size_mb?: number;
  best_val_accuracy?: number;
  test_accuracy: number;
  macro_precision?: number;
  macro_recall?: number;
  macro_f1: number;
  weighted_f1?: number;
  macro_roc_auc?: number;
  per_class?: Record<string, PerClassMetrics>;
  confusion_matrix?: number[][];
  inference_latency_ms?: {
    mps_mean_ms?: number;
    mps_p50_ms?: number;
    mps_p95_ms?: number;
    cpu_mean_ms?: number;
    cpu_p50_ms?: number;
    cpu_p95_ms?: number;
  };
}

export interface OnnxParityData {
  onnx_path: string;
  onnx_size_mb: number;
  opset_version: number;
  samples_checked: number;
  max_abs_diff: number;
  mean_abs_diff: number;
  top1_agreement_count: number;
  top1_agreement_pct: number;
  threshold: number;
  passed: boolean;
}

export interface ModelComparisonData {
  project?: string;
  dataset?: {
    name: string;
    classes: string[];
    raw_total: number;
    duplicates_removed: number;
    unique_total: number;
    split_seed: number;
    split_counts: { train: number; val: number; test: number };
  };
  best_model_id?: string;
  models: ModelMetricEntry[];
}
