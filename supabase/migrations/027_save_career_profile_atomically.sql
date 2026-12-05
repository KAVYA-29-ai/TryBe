CREATE OR REPLACE FUNCTION public.save_career_profile(
  p_experience_level TEXT,
  p_weekly_learning_hours NUMERIC,
  p_preferred_work_mode TEXT,
  p_learning_preferences JSONB,
  p_career_interests JSONB,
  p_skills TEXT[],
  p_target_roles TEXT[],
  p_target_industries TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  UPDATE public.profiles
  SET skills = COALESCE(p_skills, ARRAY[]::TEXT[])
  WHERE id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found for authenticated user';
  END IF;

  INSERT INTO public.career_profiles (
    user_id,
    experience_level,
    weekly_learning_hours,
    preferred_work_mode,
    learning_preferences,
    career_interests
  )
  VALUES (
    v_user_id,
    p_experience_level::public.experience_level,
    p_weekly_learning_hours,
    NULLIF(p_preferred_work_mode, 'any'),
    COALESCE(p_learning_preferences, '{}'::JSONB),
    COALESCE(p_career_interests, '[]'::JSONB)
  )
  ON CONFLICT (user_id) DO UPDATE SET
    experience_level = EXCLUDED.experience_level,
    weekly_learning_hours = EXCLUDED.weekly_learning_hours,
    preferred_work_mode = EXCLUDED.preferred_work_mode,
    learning_preferences = EXCLUDED.learning_preferences,
    career_interests = EXCLUDED.career_interests;

  DELETE FROM public.career_target_roles WHERE user_id = v_user_id;
  WITH unique_roles AS (
    SELECT DISTINCT ON (lower(btrim(input.role_name)))
      btrim(input.role_name) AS role_name,
      input.item_order
    FROM unnest(COALESCE(p_target_roles, ARRAY[]::TEXT[])) WITH ORDINALITY AS input(role_name, item_order)
    WHERE btrim(input.role_name) <> ''
    ORDER BY lower(btrim(input.role_name)), input.item_order
  )
  INSERT INTO public.career_target_roles (user_id, role_name, priority)
  SELECT v_user_id, role_name, (item_order - 1)::INTEGER
  FROM unique_roles
  ORDER BY item_order;

  DELETE FROM public.career_target_industries WHERE user_id = v_user_id;
  WITH unique_industries AS (
    SELECT DISTINCT ON (lower(btrim(input.industry)))
      btrim(input.industry) AS industry
    FROM unnest(COALESCE(p_target_industries, ARRAY[]::TEXT[])) AS input(industry)
    WHERE btrim(input.industry) <> ''
    ORDER BY lower(btrim(input.industry))
  )
  INSERT INTO public.career_target_industries (user_id, industry)
  SELECT v_user_id, industry
  FROM unique_industries;
END;
$$;

REVOKE ALL ON FUNCTION public.save_career_profile(TEXT, NUMERIC, TEXT, JSONB, JSONB, TEXT[], TEXT[], TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_career_profile(TEXT, NUMERIC, TEXT, JSONB, JSONB, TEXT[], TEXT[], TEXT[]) TO authenticated;

NOTIFY pgrst, 'reload schema';