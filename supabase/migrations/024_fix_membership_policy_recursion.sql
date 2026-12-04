-- Avoid querying college_members from its own INSERT policy and keep event
-- authorization checks independent of member-table RLS policy expansion.

CREATE OR REPLACE FUNCTION public.is_exact_college_admin(p_college_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.college_members
    WHERE college_id = p_college_id
      AND user_id = auth.uid()
      AND role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION public.is_exact_college_admin(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_exact_college_admin(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_create_event(
  p_college_id UUID,
  p_club_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
DECLARE
  event_club_college_id UUID;
BEGIN
  IF auth.uid() IS NULL OR p_college_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_club_id IS NULL THEN
    RETURN public.is_exact_college_admin(p_college_id);
  END IF;

  SELECT college_id
  INTO event_club_college_id
  FROM public.clubs
  WHERE id = p_club_id;

  IF event_club_college_id IS DISTINCT FROM p_college_id THEN
    RETURN false;
  END IF;

  RETURN public.is_club_admin(p_club_id)
    OR public.is_exact_college_admin(p_college_id);
END;
$$;

REVOKE ALL ON FUNCTION public.can_create_event(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_create_event(UUID, UUID) TO authenticated;

DROP POLICY IF EXISTS "college_members_insert" ON public.college_members;
CREATE POLICY "college_members_insert" ON public.college_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND role IN ('student', 'alumni', 'faculty'))
    OR (role <> 'admin' AND public.is_college_admin(college_id))
    OR (role = 'admin' AND public.is_exact_college_admin(college_id))
  );

DROP POLICY IF EXISTS "events_insert" ON public.events;
CREATE POLICY "events_insert" ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (
    organizer_id = auth.uid()
    AND public.can_create_event(college_id, club_id)
  );
