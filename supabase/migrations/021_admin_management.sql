-- Admin-only operations for creating colleges and clubs.

CREATE OR REPLACE FUNCTION public.admin_create_college(
  p_name TEXT,
  p_short_name TEXT DEFAULT NULL,
  p_location_city TEXT DEFAULT NULL,
  p_location_state TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  gla_college_id UUID;
  new_college_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO gla_college_id
  FROM public.colleges
  WHERE name = 'GLA University';

  IF gla_college_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.college_members
    WHERE college_id = gla_college_id
      AND user_id = auth.uid()
      AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Only GLA college admins can create colleges.' USING ERRCODE = '42501';
  END IF;

  IF p_name IS NULL OR char_length(trim(p_name)) < 2 OR char_length(trim(p_name)) > 150 THEN
    RAISE EXCEPTION 'College name must be between 2 and 150 characters.';
  END IF;

  INSERT INTO public.colleges (
    name,
    short_name,
    location_city,
    location_state,
    description
  )
  VALUES (
    trim(p_name),
    nullif(trim(p_short_name), ''),
    nullif(trim(p_location_city), ''),
    nullif(trim(p_location_state), ''),
    nullif(trim(p_description), '')
  )
  RETURNING id INTO new_college_id;

  INSERT INTO public.college_members (college_id, user_id, role)
  VALUES (new_college_id, auth.uid(), 'admin');

  RETURN new_college_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_create_club(
  p_college_id UUID,
  p_name TEXT,
  p_category TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_join_policy public.club_join_policy DEFAULT 'open'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  new_club_id UUID;
  slug_base TEXT;
  new_slug TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_college_admin(p_college_id) THEN
    RAISE EXCEPTION 'Only admins of this college can create clubs.' USING ERRCODE = '42501';
  END IF;

  IF p_name IS NULL OR char_length(trim(p_name)) < 2 OR char_length(trim(p_name)) > 100 THEN
    RAISE EXCEPTION 'Club name must be between 2 and 100 characters.';
  END IF;

  IF p_description IS NOT NULL AND char_length(p_description) > 2000 THEN
    RAISE EXCEPTION 'Club description must be 2000 characters or fewer.';
  END IF;

  slug_base := trim(both '-' from regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '-', 'g'));
  IF slug_base = '' THEN
    slug_base := 'club';
  END IF;

  new_slug := slug_base;
  WHILE EXISTS (SELECT 1 FROM public.clubs WHERE slug = new_slug) LOOP
    new_slug := slug_base || '-' || substr(gen_random_uuid()::TEXT, 1, 8);
  END LOOP;

  INSERT INTO public.clubs (
    name,
    slug,
    short_description,
    description,
    category,
    college_id,
    join_policy
  )
  VALUES (
    trim(p_name),
    new_slug,
    left(nullif(trim(p_description), ''), 200),
    nullif(trim(p_description), ''),
    nullif(trim(p_category), ''),
    p_college_id,
    p_join_policy
  )
  RETURNING id INTO new_club_id;

  INSERT INTO public.club_members (club_id, user_id, role)
  VALUES (new_club_id, auth.uid(), 'admin');

  RETURN new_club_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_college(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_college(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_create_club(UUID, TEXT, TEXT, TEXT, public.club_join_policy) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_club(UUID, TEXT, TEXT, TEXT, public.club_join_policy) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_college_member_role(
  p_college_id UUID,
  p_user_id UUID,
  p_role TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  actor_role TEXT;
  current_role TEXT;
  admin_count INTEGER;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_college_admin(p_college_id) THEN
    RAISE EXCEPTION 'Only admins of this college can manage members.' USING ERRCODE = '42501';
  END IF;

  IF p_role IS NULL OR p_role NOT IN ('student', 'alumni', 'faculty', 'admin', 'moderator') THEN
    RAISE EXCEPTION 'Invalid college member role.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_college_id::TEXT, 0));
  IF NOT public.is_college_admin(p_college_id) THEN
    RAISE EXCEPTION 'Only admins of this college can manage members.' USING ERRCODE = '42501';
  END IF;
  SELECT role INTO actor_role
  FROM public.college_members
  WHERE college_id = p_college_id AND user_id = auth.uid()
  FOR UPDATE;

  SELECT role INTO current_role
  FROM public.college_members
  WHERE college_id = p_college_id AND user_id = p_user_id
  FOR UPDATE;

  IF current_role IS NULL THEN
    RAISE EXCEPTION 'College member not found.';
  END IF;

  IF (p_role = 'admin' OR current_role = 'admin') AND actor_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only a college admin can assign or remove admin privileges.' USING ERRCODE = '42501';
  END IF;

  IF current_role IN ('admin', 'moderator') AND p_role NOT IN ('admin', 'moderator') THEN
    SELECT count(*) INTO admin_count
    FROM public.college_members
    WHERE college_id = p_college_id AND role IN ('admin', 'moderator');
    IF admin_count <= 1 THEN
      RAISE EXCEPTION 'The last college admin cannot be demoted.';
    END IF;
  END IF;

  UPDATE public.college_members
  SET role = p_role
  WHERE college_id = p_college_id AND user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_college_member(
  p_college_id UUID,
  p_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  actor_role TEXT;
  current_role TEXT;
  admin_count INTEGER;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_college_admin(p_college_id) THEN
    RAISE EXCEPTION 'Only admins of this college can manage members.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_college_id::TEXT, 0));
  IF NOT public.is_college_admin(p_college_id) THEN
    RAISE EXCEPTION 'Only admins of this college can manage members.' USING ERRCODE = '42501';
  END IF;
  SELECT role INTO actor_role
  FROM public.college_members
  WHERE college_id = p_college_id AND user_id = auth.uid()
  FOR UPDATE;

  SELECT role INTO current_role
  FROM public.college_members
  WHERE college_id = p_college_id AND user_id = p_user_id
  FOR UPDATE;

  IF current_role IS NULL THEN
    RAISE EXCEPTION 'College member not found.';
  END IF;

  IF current_role = 'admin' AND actor_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only a college admin can remove another admin.' USING ERRCODE = '42501';
  END IF;

  IF current_role IN ('admin', 'moderator') THEN
    SELECT count(*) INTO admin_count
    FROM public.college_members
    WHERE college_id = p_college_id AND role IN ('admin', 'moderator');
    IF admin_count <= 1 THEN
      RAISE EXCEPTION 'The last college admin cannot be removed.';
    END IF;
  END IF;

  DELETE FROM public.college_members
  WHERE college_id = p_college_id AND user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_college_member_role(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_college_member_role(UUID, UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_remove_college_member(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_remove_college_member(UUID, UUID) TO authenticated;

DROP POLICY IF EXISTS "college_members_insert" ON public.college_members;
CREATE POLICY "college_members_insert" ON public.college_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND role IN ('student', 'alumni', 'faculty'))
    OR (role <> 'admin' AND public.is_college_admin(college_id))
    OR (
      role = 'admin'
      AND EXISTS (
        SELECT 1
        FROM public.college_members AS actor
        WHERE actor.college_id = college_members.college_id
          AND actor.user_id = auth.uid()
          AND actor.role = 'admin'
      )
    )
  );

DROP POLICY IF EXISTS "college_members_delete" ON public.college_members;
CREATE POLICY "college_members_delete" ON public.college_members
  FOR DELETE TO authenticated
  USING (
    (user_id = auth.uid() AND role IN ('student', 'alumni', 'faculty'))
    OR (
      role NOT IN ('admin', 'moderator')
      AND public.is_college_admin(college_id)
    )
  );

DROP POLICY IF EXISTS "clubs_insert" ON public.clubs;
CREATE POLICY "clubs_insert" ON public.clubs
  FOR INSERT TO authenticated
  WITH CHECK (college_id IS NOT NULL AND public.is_college_admin(college_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'notifications'
    )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;
