-- Break the projects <-> project_members RLS policy cycle.

CREATE OR REPLACE FUNCTION public.is_project_owner(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET row_security = off
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects
    WHERE id = p_project_id
      AND owner_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_project_owner(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_project_owner(UUID) TO authenticated;

DROP POLICY IF EXISTS "project_members_modify" ON public.project_members;

DROP POLICY IF EXISTS "project_members_insert" ON public.project_members;
CREATE POLICY "project_members_insert" ON public.project_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.is_project_owner(project_id) AND role IN ('owner', 'lead', 'member', 'contributor'))
    OR (user_id = auth.uid() AND role = 'member')
  );

DROP POLICY IF EXISTS "project_members_update" ON public.project_members;
CREATE POLICY "project_members_update" ON public.project_members
  FOR UPDATE TO authenticated
  USING (public.is_project_owner(project_id))
  WITH CHECK (public.is_project_owner(project_id));

DROP POLICY IF EXISTS "project_members_delete" ON public.project_members;
CREATE POLICY "project_members_delete" ON public.project_members
  FOR DELETE TO authenticated
  USING (public.is_project_owner(project_id) OR user_id = auth.uid());
