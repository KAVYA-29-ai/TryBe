ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS career_profile JSONB;

NOTIFY pgrst, 'reload schema';
