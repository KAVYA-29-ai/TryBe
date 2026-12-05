import { supabase } from '../lib/supabase';
import type { CareerProfile } from '../career/types';
import { DEFAULT_CAREER_PROFILE } from '../career/data/defaults';
import { resolveStoredRoles, roleNameForStorage } from '../career/data/roles';
import { resolveCareer } from '../career/engine/snapshot';
import type { Database } from '../types/database';

export type CareerProfileRow = Database['public']['Tables']['career_profiles']['Row'];
export type RoadmapRow = Database['public']['Tables']['career_roadmaps']['Row'];
export type RoadmapTaskRow = Database['public']['Tables']['roadmap_tasks']['Row'];
export type OpportunityRow = Database['public']['Tables']['opportunities']['Row'];

const experienceLevelToDatabase = {
  Beginner: 'beginner',
  Intermediate: 'intermediate',
  Advanced: 'advanced',
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function linkedSkillNames(rows: unknown): string[] {
  if (!Array.isArray(rows)) return [];
  const names: string[] = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const linked = Array.isArray(row.skill) ? row.skill : [row.skill];
    for (const skill of linked) {
      if (isRecord(skill) && typeof skill.name === 'string' && skill.name.trim()) {
        names.push(skill.name.trim());
      }
    }
  }
  return [...new Set(names)];
}

export const careerService = {
  /**
   * Get user career profile and related skills
   */
  async getCareerProfile() {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const [profileRes, skillsRes, targetRolesRes, targetIndustriesRes] = await Promise.all([
      supabase
        .from('career_profiles')
        .select('*')
        .eq('user_id', user.user.id)
        .maybeSingle(),
      supabase
        .from('user_skills')
        .select('skill:skills(name)')
        .eq('user_id', user.user.id),
      supabase
        .from('career_target_roles')
        .select('*')
        .eq('user_id', user.user.id)
        .order('priority', { ascending: true }),
      supabase
        .from('career_target_industries')
        .select('*')
        .eq('user_id', user.user.id)
        .order('created_at', { ascending: true }),
    ]);

    if (profileRes.error) throw profileRes.error;
    if (targetRolesRes.error) console.warn('Unable to load normalized career target roles:', targetRolesRes.error);
    if (targetIndustriesRes.error) console.warn('Unable to load normalized career target industries:', targetIndustriesRes.error);
    if (skillsRes.error) console.warn('Unable to load canonical career skills:', skillsRes.error);

    const preferences = profileRes.data?.learning_preferences;
    const storedCareerSkills = isRecord(preferences) && Array.isArray(preferences.careerSkills)
      ? preferences.careerSkills.filter((skill): skill is string => typeof skill === 'string' && skill.trim().length > 0)
      : [];
    const storedProfile = isRecord(preferences) && isRecord(preferences.trybeCareerProfile)
      ? preferences.trybeCareerProfile as Partial<CareerProfile>
      : undefined;
    const hasCareerData = Boolean(
      profileRes.data || targetRolesRes.data?.length || targetIndustriesRes.data?.length
    );
    const career = hasCareerData
      ? resolveCareer({
          ...storedProfile,
          targetRoles: resolveStoredRoles(
            (targetRolesRes.data || []).map(({ role_name }) => role_name),
            storedProfile?.targetRoles,
          ),
          targetIndustries: targetIndustriesRes.data?.length
            ? targetIndustriesRes.data.map(industry => industry.industry)
            : storedProfile?.targetIndustries,
          careerInterests: Array.isArray(profileRes.data?.career_interests)
            ? profileRes.data.career_interests.filter((interest): interest is string => typeof interest === 'string')
            : storedProfile?.careerInterests,
          experienceLevel: profileRes.data?.experience_level
            ? profileRes.data.experience_level.charAt(0).toUpperCase() +
              profileRes.data.experience_level.slice(1) as CareerProfile['experienceLevel']
            : storedProfile?.experienceLevel,
          weeklyLearningHours: profileRes.data?.weekly_learning_hours ?? storedProfile?.weeklyLearningHours,
          opportunityPreferences: {
            workMode: (profileRes.data?.preferred_work_mode || 'any') as CareerProfile['opportunityPreferences']['workMode'],
          },
        }, DEFAULT_CAREER_PROFILE)
      : undefined;

    return {
      profile: profileRes.data,
      skills: [...new Set([...linkedSkillNames(skillsRes.data), ...storedCareerSkills])],
      targetRoles: targetRolesRes.data || [],
      career,
    };
  },

  async saveCareerProfile(career: CareerProfile, skills: string[] = []) {
    const { error } = await supabase.rpc('save_career_profile', {
      p_experience_level: experienceLevelToDatabase[career.experienceLevel],
      p_weekly_learning_hours: career.weeklyLearningHours,
      p_preferred_work_mode: career.opportunityPreferences.workMode,
      p_learning_preferences: {
        style: career.learningPreferences.style,
        pace: career.learningPreferences.pace,
        careerSkills: skills,
        trybeCareerProfile: career,
      },
      p_career_interests: career.careerInterests,
      p_skills: skills,
      p_target_roles: career.targetRoles.map(roleNameForStorage),
      p_target_industries: career.targetIndustries,
    });
    if (error) throw error;
  },

  /**
   * Get active career roadmap with phases and tasks
   */
  async getActiveRoadmap() {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data: roadmap, error: roadmapError } = await supabase
      .from('career_roadmaps')
      .select(`
        *,
        phases:roadmap_phases(
          id,
          title,
          sort_order,
          status,
          tasks:roadmap_tasks(
            id,
            title,
            description,
            status,
            sort_order,
            estimated_hours,
            tier,
            due_date,
            skill:skills(id, name)
          )
        )
      `)
      .eq('user_id', user.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (roadmapError) throw roadmapError;
    return roadmap;
  },

  /**
   * Complete roadmap task atomically and recalculate progress percentage
   */
  async completeTask(taskId: string) {
    const { data, error } = await supabase.rpc('complete_roadmap_task', {
      p_task_id: taskId,
    });
    if (error) throw error;
    return data;
  },

  /**
   * Fetch opportunities with filters
   */
  async getOpportunities(filter?: {
    type?: Database['public']['Tables']['opportunities']['Row']['opportunity_type'];
    isRemote?: boolean;
    search?: string;
  }) {
    let query = supabase
      .from('opportunities')
      .select(`
        *,
        skills:opportunity_skills(
          is_required,
          teaches,
          skill:skills(id, name)
        ),
        user_status:user_opportunity_status(status)
      `)
      .eq('is_active', true)
      .order('is_featured', { ascending: false })
      .order('posted_at', { ascending: false });

    if (filter?.type) {
      query = query.eq('opportunity_type', filter.type);
    }
    if (filter?.isRemote !== undefined) {
      query = query.eq('is_remote', filter.isRemote);
    }
    if (filter?.search) {
      query = query.ilike('title', `%${filter.search}%`);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  /**
   * Update opportunity user status (saved, applied, dismissed)
   */
  async setOpportunityStatus(
    opportunityId: string,
    status: Database['public']['Tables']['user_opportunity_status']['Row']['status'] | null
  ) {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    if (status === null) {
      const { error } = await supabase
        .from('user_opportunity_status')
        .delete()
        .eq('user_id', user.user.id)
        .eq('opportunity_id', opportunityId);
      if (error) throw error;
      return null;
    }

    const { data, error } = await supabase
      .from('user_opportunity_status')
      .upsert(
        {
          user_id: user.user.id,
          opportunity_id: opportunityId,
          status,
          applied_at: status === 'applied' ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,opportunity_id' }
      )
      .select()
      .single();

    if (error) throw error;
    return data;
  },
};
