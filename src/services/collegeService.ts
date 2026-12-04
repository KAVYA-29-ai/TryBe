import { supabase } from '../lib/supabase';
import type { Database } from '../types/database';
import type { College } from '../data/types';

type CollegeRow = Database['public']['Tables']['colleges']['Row'] & {
  clubs?: { id: string }[] | null;
};

export function mapCollegeRow(row: CollegeRow, primaryCollegeId?: string): College {
  const metadata = row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
    ? row.metadata as Record<string, unknown>
    : {};
  const city = row.location_city || '';
  const state = row.location_state || '';

  return {
    id: row.id,
    name: row.name,
    location: [city, state].filter(Boolean).join(', '),
    city,
    state,
    icon: typeof metadata.icon === 'string' ? metadata.icon : 'account_balance',
    image: row.cover_image_url || row.image_url || '/logo.png',
    students: row.student_count.toLocaleString(),
    activeClubs: row.clubs?.length || 0,
    isPrimary: row.id === primaryCollegeId,
    about: row.description || '',
    website: row.website || undefined,
    establishedYear: row.established_year || undefined,
    facilities: Array.isArray(metadata.facilities)
      ? metadata.facilities.filter((facility): facility is string => typeof facility === 'string')
      : [],
  };
}

export const collegeService = {
  async getMyRole(collegeId: string) {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('college_members')
      .select('role')
      .eq('college_id', collegeId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    return data?.role ?? null;
  },

  async updateCollege(id: string, updates: {
    name: string;
    description: string | null;
    location_city: string | null;
    location_state: string | null;
    website: string | null;
    established_year: number | null;
    image_url: string | null;
    cover_image_url: string | null;
  }, primaryCollegeId?: string) {
    const { data, error } = await supabase
      .from('colleges')
      .update(updates)
      .eq('id', id)
      .select('*, clubs(id)')
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      throw new Error('College update affected no rows. Confirm you are an admin of this college and have applied migration 022_admin_content_controls.sql in Supabase.');
    }
    return mapCollegeRow(data as CollegeRow, primaryCollegeId);
  },

  async getColleges(primaryCollegeId?: string) {
    const { data, error } = await supabase
      .from('colleges')
      .select('*, clubs(id)')
      .order('name');

    if (error) throw error;
    return ((data || []) as CollegeRow[]).map(row => mapCollegeRow(row, primaryCollegeId));
  },

  async getCollegeById(id: string, primaryCollegeId?: string) {
    const { data, error } = await supabase
      .from('colleges')
      .select('*, clubs(id)')
      .eq('id', id)
      .single();

    if (error) throw error;
    return mapCollegeRow(data as CollegeRow, primaryCollegeId);
  },

  async getMyCollege(primaryCollegeId?: string) {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error('Not authenticated');

    const [educationResult, membershipsResult] = await Promise.all([
      supabase
        .from('user_education')
        .select('college_id, college:colleges(id, name, short_name, university, location_city, location_state, location_country, description, website, image_url, cover_image_url, established_year, student_count, is_verified, metadata, created_at, updated_at, clubs(id))')
        .eq('user_id', user.id)
        .order('is_primary', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
      .from('college_members')
      .select('role, joined_at, college:colleges(id, name, short_name, university, location_city, location_state, location_country, description, website, image_url, cover_image_url, established_year, student_count, is_verified, metadata, created_at, updated_at, clubs(id))')
      .eq('user_id', user.id)
      .order('joined_at', { ascending: true })
    ]);
    if (educationResult.error) throw educationResult.error;
    if (membershipsResult.error) throw membershipsResult.error;

    const memberships = membershipsResult.data || [];
    const collegeFrom = (value: typeof memberships[number]['college']) =>
      Array.isArray(value) ? value[0] : value;
    const glaAdminMembership = memberships.find(membership =>
      membership.role === 'admin' && collegeFrom(membership.college)?.name === 'GLA University'
    );
    const glaAdminCollege = glaAdminMembership ? collegeFrom(glaAdminMembership.college) : null;
    if (glaAdminCollege) return mapCollegeRow(glaAdminCollege as CollegeRow, primaryCollegeId);

    const educationCollege = educationResult.data?.college;
    const collegeRow = Array.isArray(educationCollege) ? educationCollege[0] : educationCollege;
    if (collegeRow) return mapCollegeRow(collegeRow as CollegeRow, primaryCollegeId);

    const firstMembershipCollege = memberships[0] ? collegeFrom(memberships[0].college) : null;
    return firstMembershipCollege
      ? mapCollegeRow(firstMembershipCollege as CollegeRow, primaryCollegeId)
      : null;
  },
};
