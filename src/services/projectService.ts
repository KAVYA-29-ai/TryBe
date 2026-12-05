import { supabase } from '../lib/supabase';
import type { Database } from '../types/database';

export type ProjectRow = Database['public']['Tables']['projects']['Row'];

export const projectService = {
  /**
   * Fetch active collaborative projects with members and tech stack
   */
  async getProjects(filter?: { campusType?: 'in-campus' | 'off-campus'; status?: string; search?: string }) {
    let query = supabase
      .from('projects')
      .select(`
        *,
        owner:profiles!projects_owner_id_fkey(id, username, display_name, avatar_url),
        technologies:project_technologies(name),
        members:project_members(
          role,
          profile:profiles(id, username, display_name, avatar_url)
        )
      `)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (filter?.campusType) {
      query = query.eq('campus_type', filter.campusType === 'off-campus' ? 'off_campus' : 'on_campus');
    }
    if (filter?.status) {
      query = query.eq('status', filter.status);
    }
    if (filter?.search) {
      query = query.ilike('title', `%${filter.search}%`);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  /**
   * Create a new project with technologies
   */
  async createProject(params: {
    title: string;
    description?: string;
    technologies: string[];
    skills?: string[];
    teamSizeRequired: number;
    deadline?: string;
    campusType?: 'in-campus' | 'off-campus';
    projectType?: string;
  }) {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const title = params.title.trim();
    const description = params.description?.trim() || null;
    const technologies = [...new Map(
      params.technologies
        .map((technology) => technology.trim())
        .filter(Boolean)
        .map((technology) => [technology.toLowerCase(), technology] as const),
    ).values()];

    if (!title || title.length > 200) {
      throw new Error('Project title must be between 1 and 200 characters');
    }
    if (description && description.length > 5000) {
      throw new Error('Project description must be 5000 characters or fewer');
    }
    if (!Number.isInteger(params.teamSizeRequired) || (params.teamSizeRequired ?? 0) < 1) {
      throw new Error('Team size must be a positive whole number');
    }
    if (technologies.length === 0 || technologies.some((technology) => technology.length > 100)) {
      throw new Error('Add at least one technology, with each name 100 characters or fewer');
    }
    if (params.projectType && !['academic', 'personal', 'startup', 'research'].includes(params.projectType)) {
      throw new Error('Unsupported project type');
    }

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .insert({
        owner_id: user.user.id,
        title,
        description,
        team_size_required: params.teamSizeRequired,
        deadline: params.deadline || null,
        campus_type: params.campusType === 'off-campus'
          ? 'off_campus'
          : params.campusType === 'in-campus'
            ? 'on_campus'
            : null,
        project_type: params.projectType || null,
        tags: params.skills || [],
      })
      .select()
      .single();

    if (projectError) throw projectError;

    // Add owner to project_members
    const { error: memberError } = await supabase.from('project_members').insert({
      project_id: project.id,
      user_id: user.user.id,
      role: 'owner',
    });
    const removeIncompleteProject = async (cause: Error) => {
      const { data: removedProject, error: removalError } = await supabase
        .from('projects')
        .delete()
        .eq('id', project.id)
        .select('id')
        .maybeSingle();

      if (removalError || !removedProject) {
        const detail = removalError?.message ?? 'the project could not be found for cleanup';
        throw new Error(`${cause.message}. Cleanup also failed: ${detail}`);
      }
      throw cause;
    };

    if (memberError) await removeIncompleteProject(memberError);

    // Add tech tags
    const techInserts = technologies.map((technology) => ({
      project_id: project.id,
      name: technology,
    }));
    const { error: technologyError } = await supabase.from('project_technologies').insert(techInserts);
    if (technologyError) await removeIncompleteProject(technologyError);

    return project;
  },

  /**
   * Join a project team
   */
  async joinProject(projectId: string, role = 'member') {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('project_members')
      .insert({
        project_id: projectId,
        user_id: user.user.id,
        role,
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  },
};
