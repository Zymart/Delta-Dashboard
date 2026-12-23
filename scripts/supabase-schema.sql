-- Run this once in Supabase -> SQL Editor
CREATE TABLE IF NOT EXISTS public.relife_kv (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Lock table strictly to service_role (backend server only; zero public/anon access)
ALTER TABLE public.relife_kv ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.relife_kv FROM anon, authenticated;
