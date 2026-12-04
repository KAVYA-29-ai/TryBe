import { supabase } from '../lib/supabase';
import type { ClubJoinPolicy, ClubMemberRole, Database } from '../types/database';
import type { Club } from '../data/types';

export type ClubRow = Database['public']['Tables']['clubs']['Row'];

type ClubWithCollege = ClubRow & {
  college?: { id: string; name: string } | null;
};

export function mapClubRow(row: ClubWithCollege): Club {
  const metadata =
    row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? row.metadata
      : {};

  return {
    id: row.id,
    title: row.name,
    description: row.description || row.short_description || '',
    category: row.category || 'General',
    collegeId: row.college_id || row.college?.id || '',
    college: row.college?.name || '',
    members: row.member_count,
    icon: typeof metadata.icon === 'string' ? metadata.icon : 'groups',
    tags: Array.isArray(metadata.tags)
      ? metadata.tags.filter((tag): tag is string => typeof tag === 'string')
      : [],
    about: row.description || row.short_description || '',
    joinPolicy: row.join_policy,
  };
}

export const clubService = {
  async getMyRole(clubId: string) {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('club_members')
      .select('role')
      .eq('club_id', clubId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    return data?.role ?? null;
  },

  async getMembers(clubId: string) {
    const { data, error } = await supabase
      .from('club_members')
      .select('user_id, role, joined_at, profile:profiles!club_members_user_id_fkey(id, username, display_name, avatar_url)')
      .eq('club_id', clubId)
      .order('joined_at', { ascending: true });
    if (error) throw error;
    return data;
  },

  async updateClubRole(clubId: string, userId: string, role: ClubMemberRole) {
    const { error } = await supabase.rpc('admin_update_club_member_role', {
      p_club_id: clubId,
      p_user_id: userId,
      p_role: role,
    });
    if (error) throw error;
  },

  async updateClub(id: string, updates: {
    name: string;
    short_description: string | null;
    description: string | null;
    category: string | null;
    join_policy: ClubJoinPolicy;
  }) {
    const { data, error } = await supabase
      .from('clubs')
      .update(updates)
      .eq('id', id)
      .select('*, college:colleges(id, name)')
      .single();
    if (error) throw error;
    return data as ClubWithCollege;
  },

  /**
   * Fetch all active clubs with optional college or category filter
   */
  async getClubs(filter?: { collegeId?: string; collegeName?: string; category?: string; search?: string }) {
    let query = supabase
      .from('clubs')
      .select(`
        *,
        college:colleges(id, name, short_name, location_city)
      `)
      .eq('is_active', true)
      .order('member_count', { ascending: false });

    if (filter?.collegeId) {
      query = query.eq('college_id', filter.collegeId);
    }
    if (filter?.collegeName) {
      query = query.eq('college.name', filter.collegeName);
    }
    if (filter?.category) {
      query = query.eq('category', filter.category);
    }
    if (filter?.search) {
      query = query.ilike('name', `%${filter.search}%`);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  async getClubById(id: string) {
    const { data, error } = await supabase
      .from('clubs')
      .select('*, college:colleges(id, name)')
      .eq('id', id)
      .single();

    if (error) throw error;
    return data as ClubWithCollege;
  },

  /**
   * Get single club with member roster and college info
   */
  async getClubBySlug(slug: string) {
    const { data, error } = await supabase
      .from('clubs')
      .select(`
        *,
        college:colleges(*),
        members:club_members(
          role,
          joined_at,
          profile:profiles(id, username, display_name, avatar_url)
        )
      `)
      .eq('slug', slug)
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Join club atomically via RPC
   */
  async joinClub(clubId: string) {
    const { data, error } = await supabase.rpc('join_club', {
      p_club_id: clubId,
    });
    if (error) throw error;
    return data;
  },

  /**
   * Leave club atomically via RPC
   */
  async leaveClub(clubId: string) {
    const { data, error } = await supabase.rpc('leave_club', {
      p_club_id: clubId,
    });
    if (error) throw error;
    return data;
  },

  /**
   * Get clubs joined by current authenticated user
   */
  async getMyClubs() {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('club_members')
      .select(`
        role,
        joined_at,
        club:clubs(*)
      `)
      .eq('user_id', user.user.id);

    if (error) throw error;
    return data;
  },

  async getMyClubIds() {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('club_members')
      .select('club_id')
      .eq('user_id', user.user.id);

    if (error) throw error;
    return (data || []).map((membership) => membership.club_id);
  },
};
