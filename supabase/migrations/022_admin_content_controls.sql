-- Limit editing and event creation to the admins responsible for that content.

DROP POLICY IF EXISTS "colleges_update" ON public.colleges;
CREATE POLICY "colleges_update" ON public.colleges
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.college_members AS member
      WHERE member.college_id = colleges.id
        AND member.user_id = auth.uid()
        AND member.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.college_members AS member
      WHERE member.college_id = colleges.id
        AND member.user_id = auth.uid()
        AND member.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "clubs_update" ON public.clubs;
CREATE POLICY "clubs_update" ON public.clubs
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.club_members AS member
      WHERE member.club_id = clubs.id
        AND member.user_id = auth.uid()
        AND member.role IN ('owner', 'president', 'admin')
    )
    OR (
      clubs.college_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.college_members AS member
        WHERE member.college_id = clubs.college_id
          AND member.user_id = auth.uid()
          AND member.role = 'admin'
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.club_members AS member
      WHERE member.club_id = clubs.id
        AND member.user_id = auth.uid()
        AND member.role IN ('owner', 'president', 'admin')
    )
    OR (
      clubs.college_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.college_members AS member
        WHERE member.college_id = clubs.college_id
          AND member.user_id = auth.uid()
          AND member.role = 'admin'
      )
    )
  );

CREATE OR REPLACE FUNCTION public.admin_update_club_member_role(
  p_club_id UUID,
  p_user_id UUID,
  p_role public.club_member_role
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  club_college_id UUID;
  actor_role public.club_member_role;
  current_role public.club_member_role;
  admin_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '42501';
  END IF;

  SELECT college_id INTO club_college_id
  FROM public.clubs
  WHERE id = p_club_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Club not found.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_club_id::TEXT, 0));

  SELECT role INTO actor_role
  FROM public.club_members
  WHERE club_id = p_club_id AND user_id = auth.uid()
  FOR UPDATE;

  IF COALESCE(actor_role NOT IN ('owner', 'president', 'admin'), true)
    AND NOT EXISTS (
      SELECT 1
      FROM public.college_members
      WHERE college_id = club_college_id
        AND user_id = auth.uid()
        AND role = 'admin'
    )
  THEN
    RAISE EXCEPTION 'Only club or college admins can manage club roles.' USING ERRCODE = '42501';
  END IF;

  IF p_role IS NULL OR p_role NOT IN ('member', 'moderator', 'admin') THEN
    RAISE EXCEPTION 'Only member, moderator, or admin roles can be assigned.';
  END IF;

  SELECT role INTO current_role
  FROM public.club_members
  WHERE club_id = p_club_id AND user_id = p_user_id
  FOR UPDATE;

  IF current_role IS NULL THEN
    RAISE EXCEPTION 'Club member not found.';
  END IF;

  IF current_role IN ('owner', 'president') THEN
    RAISE EXCEPTION 'Owner and president roles cannot be changed here.';
  END IF;

  IF current_role = 'admin' AND p_role <> 'admin' THEN
    SELECT count(*) INTO admin_count
    FROM public.club_members
    WHERE club_id = p_club_id AND role IN ('owner', 'president', 'admin');
    IF admin_count <= 1 THEN
      RAISE EXCEPTION 'The last club admin cannot be demoted.';
    END IF;
  END IF;

  UPDATE public.club_members
  SET role = p_role
  WHERE club_id = p_club_id AND user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_club_member_role(UUID, UUID, public.club_member_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_club_member_role(UUID, UUID, public.club_member_role) TO authenticated;

DROP POLICY IF EXISTS "club_members_insert" ON public.club_members;
CREATE POLICY "club_members_insert" ON public.club_members
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND role = 'member');

DROP POLICY IF EXISTS "club_members_update" ON public.club_members;
DROP POLICY IF EXISTS "club_members_delete" ON public.club_members;

DROP POLICY IF EXISTS "events_insert" ON public.events;
CREATE POLICY "events_insert" ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (
    organizer_id = auth.uid()
    AND (
      (
        club_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.clubs AS club
          WHERE club.id = events.club_id
            AND club.college_id = events.college_id
            AND (
              EXISTS (
                SELECT 1
                FROM public.club_members AS member
                WHERE member.club_id = club.id
                  AND member.user_id = auth.uid()
                  AND member.role IN ('owner', 'president', 'admin')
              )
              OR EXISTS (
                SELECT 1
                FROM public.college_members AS member
                WHERE member.college_id = club.college_id
                  AND member.user_id = auth.uid()
                  AND member.role = 'admin'
              )
            )
        )
      )
      OR (
        club_id IS NULL
        AND college_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.college_members AS member
          WHERE member.college_id = events.college_id
            AND member.user_id = auth.uid()
            AND member.role = 'admin'
        )
      )
    )
  );
