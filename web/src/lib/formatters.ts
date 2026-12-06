import type { IntakeLog } from '../types';

export const MATERIAL_COLORS: Record<string, string> = {
  cardboard: '#B45309',
  glass: '#0369A1',
  metal: '#475569',
  paper: '#6D28D9',
  plastic: '#0D9488',
  trash: '#991B1B',
  unknown: '#586B63',
};

export const STATUS_BADGE_STYLES: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
};

export function formatConfidence(confidence: number): string {
  if (!Number.isFinite(confidence)) return '0%';
  const pct = confidence <= 1 ? confidence * 100 : confidence;
  return `${Math.round(pct)}%`;
}

export function formatWeightKg(weightKg: number | null | undefined): string {
  if (weightKg === null || weightKg === undefined || !Number.isFinite(weightKg)) {
    return 'Not recorded';
  }
  return `${weightKg.toLocaleString('en-US', { maximumFractionDigits: 3 })} kg`;
}

export function formatJakartaDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function effectiveMaterial(log: Pick<IntakeLog, 'predicted_class' | 'operator_override_class'>): string {
  return log.operator_override_class?.trim() || log.predicted_class;
}

export function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildIntakeLogsCsv(logs: IntakeLog[]): string {
  const headers = [
    'id',
    'created_at_utc',
    'station',
    'predicted_class',
    'confidence',
    'operator_override_class',
    'effective_class',
    'weight_kg',
    'status',
    'model_used',
    'ai_advice_summary',
    'image_url',
  ];

  const rows = logs.map((log) =>
    [
      log.id,
      log.created_at,
      log.stations?.name ?? log.station_id ?? '',
      log.predicted_class,
      log.confidence.toFixed(4),
      log.operator_override_class ?? '',
      effectiveMaterial(log),
      log.weight_kg ?? '',
      log.status,
      log.model_used,
      log.ai_advice_summary ?? '',
      log.image_url ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\r\n');
}

export function formatIdr(
  amount:
    | number
    | string
    | {
        min_idr_per_kg?: number;
        max_idr_per_kg?: number;
        estimated_batch_idr?: number;
        market_grade?: string;
        note?: string;
      }
    | undefined
): string {
  if (amount === undefined || amount === null) return 'N/A';
  if (typeof amount === 'string') return amount;
  if (typeof amount === 'number') {
    return `IDR ${amount.toLocaleString('id-ID')}`;
  }
  if (typeof amount.estimated_batch_idr === 'number') {
    const grade = amount.market_grade ? ` (${amount.market_grade})` : '';
    return `IDR ${amount.estimated_batch_idr.toLocaleString('id-ID')}${grade}`;
  }
  if (
    typeof amount.min_idr_per_kg === 'number' &&
    typeof amount.max_idr_per_kg === 'number'
  ) {
    return `IDR ${amount.min_idr_per_kg.toLocaleString('id-ID')}–${amount.max_idr_per_kg.toLocaleString('id-ID')}/kg`;
  }
  return amount.note || 'See MRF pricing sheet';
}
