// Public client-side configuration.
// NOTE: Only public Supabase URL and public Anon key belong here (never service_role or server API keys).
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://karpnwyajjlmkegtotdk.supabase.co';

export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImthcnBud3lhampsbWtlZ3RvdGRrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NzY5NzQsImV4cCI6MjExMjE1Mjk3NH0.0ReJZ7xki2lDURhMZzs1EeXZho0R3cj3y1i6zm_q8dc';

export const DEMO_REVIEWER_EMAIL =
  import.meta.env.VITE_DEMO_EMAIL || 'reviewer@sortloop.app';

export const DEMO_REVIEWER_PASSWORD =
  import.meta.env.VITE_DEMO_PASSWORD || 'SortLoop@2026!';

export const isSupabaseConfigured = (): boolean =>
  Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
