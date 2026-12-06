-- SortLoop Ecosystem v2.0 — Core Schema, RLS, Storage & Seed Data
-- Target: Supabase PostgreSQL (ap-southeast-1)

create extension if not exists pgcrypto;

-- 1. Stations (Yogyakarta & UII Campus MRF / Collection Points)
create table if not exists public.stations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  district text not null,
  address text not null,
  station_type text not null check (
    station_type in ('campus_drop', 'mrf_hub', 'community_bank', 'transfer_station')
  ),
  capacity_kg_day numeric(10, 2) not null default 500.00 check (capacity_kg_day > 0),
  latitude double precision,
  longitude double precision,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. User Profiles (linked to auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  role text not null default 'collector' check (role in ('collector', 'operator', 'admin')),
  avatar_url text,
  station_id uuid references public.stations(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Waste Intake Logs (Mobile -> Supabase -> Web Verification Queue)
create table if not exists public.intake_logs (
  id uuid primary key default gen_random_uuid(),
  image_url text,
  image_path text,
  predicted_class text not null check (
    predicted_class in ('cardboard', 'glass', 'metal', 'paper', 'plastic', 'trash')
  ),
  confidence numeric(5, 4) not null check (confidence >= 0 and confidence <= 1),
  class_probabilities jsonb,
  model_used text not null default 'MobileNetV3-Large-ONNX',
  operator_override_class text check (
    operator_override_class is null
    or operator_override_class in ('cardboard', 'glass', 'metal', 'paper', 'plastic', 'trash')
  ),
  weight_kg numeric(8, 3) not null check (weight_kg > 0 and weight_kg <= 10000),
  station_id uuid not null references public.stations(id) on delete restrict,
  collector_id uuid not null references auth.users(id) on delete cascade,
  verified_by uuid references auth.users(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  notes text,
  ai_advice_summary text,
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

create index if not exists idx_intake_logs_station_created
  on public.intake_logs (station_id, created_at desc);
create index if not exists idx_intake_logs_collector_created
  on public.intake_logs (collector_id, created_at desc);
create index if not exists idx_intake_logs_status_created
  on public.intake_logs (status, created_at desc);

-- 4. AI Advisories Audit & Cache Log (xKiro Edge Functions)
create table if not exists public.ai_advisories (
  id uuid primary key default gen_random_uuid(),
  intake_log_id uuid references public.intake_logs(id) on delete cascade,
  station_id uuid references public.stations(id) on delete set null,
  requested_by uuid references auth.users(id) on delete set null,
  advisory_type text not null check (advisory_type in ('material_advice', 'shift_summary')),
  material_class text check (
    material_class is null
    or material_class in ('cardboard', 'glass', 'metal', 'paper', 'plastic', 'trash')
  ),
  model_name text,
  request_payload jsonb not null default '{}'::jsonb,
  response_payload jsonb not null default '{}'::jsonb,
  summary_text text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_advisories_type_created
  on public.ai_advisories (advisory_type, created_at desc);

-- Helper: updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- Helper: auto-create profile on auth.users signup (Email or Google OAuth)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text;
begin
  requested_role := coalesce(new.raw_app_meta_data ->> 'role', 'collector');
  if requested_role not in ('collector', 'operator', 'admin') then
    requested_role := 'collector';
  end if;

  insert into public.profiles (id, email, full_name, avatar_url, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, 'user'), '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url',
    requested_role
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(excluded.full_name, public.profiles.full_name),
        avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- Enable Strict Row-Level Security (RLS) on ALL tables
alter table public.stations enable row level security;
alter table public.profiles enable row level security;
alter table public.intake_logs enable row level security;
alter table public.ai_advisories enable row level security;

-- Stations policies: public read for active drop-point directory, no client writes
drop policy if exists "stations_select_all" on public.stations;
create policy "stations_select_all"
  on public.stations for select
  to anon, authenticated
  using (is_active = true);

-- Profiles policies: authenticated users read profiles, update only their own non-role fields
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id and role = 'collector');

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select p.role from public.profiles p where p.id = auth.uid())
  );

-- Intake Logs policies: authenticated MRF ecosystem members can view, collectors insert own, operators/authenticated verify
drop policy if exists "intake_logs_select_authenticated" on public.intake_logs;
create policy "intake_logs_select_authenticated"
  on public.intake_logs for select
  to authenticated
  using (true);

drop policy if exists "intake_logs_insert_own" on public.intake_logs;
create policy "intake_logs_insert_own"
  on public.intake_logs for insert
  to authenticated
  with check (auth.uid() = collector_id);

drop policy if exists "intake_logs_update_authenticated" on public.intake_logs;
create policy "intake_logs_update_authenticated"
  on public.intake_logs for update
  to authenticated
  using (true)
  with check (status in ('pending', 'verified', 'rejected'));

drop policy if exists "intake_logs_delete_own_pending" on public.intake_logs;
create policy "intake_logs_delete_own_pending"
  on public.intake_logs for delete
  to authenticated
  using (auth.uid() = collector_id and status = 'pending');

-- AI Advisories policies: authenticated read & insert own requested_by
drop policy if exists "ai_advisories_select_authenticated" on public.ai_advisories;
create policy "ai_advisories_select_authenticated"
  on public.ai_advisories for select
  to authenticated
  using (true);

drop policy if exists "ai_advisories_insert_authenticated" on public.ai_advisories;
create policy "ai_advisories_insert_authenticated"
  on public.ai_advisories for insert
  to authenticated
  with check (requested_by is null or requested_by = auth.uid());

-- Enable Supabase Realtime on intake_logs
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'intake_logs'
  ) then
    alter publication supabase_realtime add table public.intake_logs;
  end if;
end $$;

-- Seed 4 Yogyakarta / UII Campus MRF & Collection Stations
insert into public.stations (code, name, district, address, station_type, capacity_kg_day, latitude, longitude)
values
  (
    'UII-MRF-01',
    'UII Integrated Campus MRF (Jakal KM 14.5)',
    'Sleman — Ngaglik',
    'Jl. Kaliurang KM 14.5, Besi, Sukoharjo, Ngaglik, Sleman, DIY 55584',
    'mrf_hub',
    1200.00,
    -7.6879,
    110.4150
  ),
  (
    'UII-FTI-02',
    'FTI Informatics Smart Drop-Point',
    'Sleman — UII Terpadu',
    'Gedung KH. Mas Mansur, Kampus Terpadu UII, Jl. Kaliurang KM 14.5, Sleman',
    'campus_drop',
    350.00,
    -7.6884,
    110.4142
  ),
  (
    'SLM-BS-03',
    'Bank Sampah Sleman Sejahtera',
    'Sleman — Depok',
    'Jl. Ringroad Utara No. 88, Condongcatur, Depok, Sleman, DIY 55283',
    'community_bank',
    650.00,
    -7.7568,
    110.4092
  ),
  (
    'YK-PIY-04',
    'TPS3R Piyungan Circular Transfer Hub',
    'Bantul — Piyungan',
    'Jl. Wonosari KM 14, Sitimulyo, Piyungan, Bantul, DIY 55792',
    'transfer_station',
    2500.00,
    -7.8685,
    110.4647
  )
on conflict (code) do update
  set name = excluded.name,
      district = excluded.district,
      address = excluded.address,
      station_type = excluded.station_type,
      capacity_kg_day = excluded.capacity_kg_day,
      latitude = excluded.latitude,
      longitude = excluded.longitude;

-- Storage Bucket: waste-images (public read for dashboard previews, authenticated upload)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'waste-images',
  'waste-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "waste_images_public_read" on storage.objects;
create policy "waste_images_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'waste-images');

drop policy if exists "waste_images_authenticated_insert" on storage.objects;
create policy "waste_images_authenticated_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'waste-images');

drop policy if exists "waste_images_owner_update" on storage.objects;
create policy "waste_images_owner_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'waste-images' and owner = auth.uid())
  with check (bucket_id = 'waste-images' and owner = auth.uid());

drop policy if exists "waste_images_owner_delete" on storage.objects;
create policy "waste_images_owner_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'waste-images' and owner = auth.uid());
