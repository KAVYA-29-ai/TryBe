import { supabase } from '../lib/supabase';
import type { Database, EventAttendanceStatus } from '../types/database';
import type { Event } from '../data/types';

export type EventRow = Database['public']['Tables']['events']['Row'];

type EventWithRelations = EventRow & {
  organizer?: { display_name: string; avatar_url: string | null } | { display_name: string; avatar_url: string | null }[] | null;
  club?: { id: string; name: string } | { id: string; name: string }[] | null;
  college?: { id: string; name: string } | { id: string; name: string }[] | null;
};

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] || null : value || null;
}

export function mapEventRow(row: EventWithRelations): Event {
  const organizer = firstRelation(row.organizer);
  const club = firstRelation(row.club);
  const college = firstRelation(row.college);
  const start = new Date(row.start_at);

  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    category: row.category || undefined,
    date: start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
    time: start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
    location: row.location || (row.is_virtual ? 'Online' : ''),
    collegeId: row.college_id || college?.id || '',
    clubId: row.club_id || club?.id || undefined,
    image: row.image_url || undefined,
    isFeatured: row.is_featured,
    hostName: organizer?.display_name || club?.name || college?.name || 'Community',
    hostAvatar: organizer?.avatar_url || undefined,
  };
}

export const eventService = {
  async createEvent(params: {
    title: string;
    description: string;
    category: string | null;
    location: string | null;
    isVirtual: boolean;
    startAt: string;
    endAt: string;
    capacity: number | null;
    collegeId: string;
    clubId?: string;
    image?: File | null;
  }) {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error('Not authenticated');

    let imagePath: string | null = null;
    let imageUrl: string | null = null;
    if (params.image) {
      const allowedTypes: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
      };
      const extension = allowedTypes[params.image.type];
      if (!extension) throw new Error('Choose a JPG, PNG, or WebP image.');
      if (params.image.size > 10 * 1024 * 1024) throw new Error('Event images must be 10 MB or smaller.');

      imagePath = `${user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from('event-media')
        .upload(imagePath, params.image, {
          cacheControl: '3600',
          contentType: params.image.type,
          upsert: false,
        });
      if (uploadError) throw uploadError;
      imageUrl = supabase.storage.from('event-media').getPublicUrl(imagePath).data.publicUrl;
    }

    const { data, error } = await supabase
      .from('events')
      .insert({
        title: params.title.trim(),
        description: params.description.trim() || null,
        organizer_id: user.id,
        category: params.category?.trim() || null,
        image_url: imageUrl,
        location: params.location?.trim() || null,
        is_virtual: params.isVirtual,
        start_at: params.startAt,
        end_at: params.endAt,
        capacity: params.capacity,
        college_id: params.collegeId,
        club_id: params.clubId || null,
      })
      .select()
      .single();
    if (error) {
      if (imagePath) {
        const { error: cleanupError } = await supabase.storage.from('event-media').remove([imagePath]);
        if (cleanupError) {
          throw new Error(`${error.message} Image cleanup failed: ${cleanupError.message}`);
        }
      }
      throw error;
    }
    return data;
  },

  /**
   * Fetch upcoming events with filters
   */
  async getUpcomingEvents(filter?: { collegeId?: string; clubId?: string; category?: string }) {
    let query = supabase
      .from('events')
      .select(`
        *,
        organizer:profiles!events_organizer_id_fkey(id, username, display_name, avatar_url),
        club:clubs(id, name, slug, image_url),
        college:colleges(id, name, short_name)
      `)
      .eq('is_cancelled', false)
      .gte('start_at', new Date().toISOString())
      .order('start_at', { ascending: true });

    if (filter?.collegeId) {
      query = query.eq('college_id', filter.collegeId);
    }
    if (filter?.clubId) {
      query = query.eq('club_id', filter.clubId);
    }
    if (filter?.category) {
      query = query.eq('category', filter.category);
    }

    const { data, error } = await query;
    if (error) throw error;
    return ((data || []) as EventWithRelations[]).map(mapEventRow);
  },

  /**
   * RSVP to event atomically via RPC (with capacity & waitlist check)
   */
  async rsvpEvent(eventId: string, status: EventAttendanceStatus = 'going') {
    const { data, error } = await supabase.rpc('rsvp_event', {
      p_event_id: eventId,
      p_status: status,
    });
    if (error) throw error;
    return data;
  },

  /**
   * Cancel RSVP atomically via RPC
   */
  async cancelRsvp(eventId: string) {
    const { data, error } = await supabase.rpc('cancel_rsvp', {
      p_event_id: eventId,
    });
    if (error) throw error;
    return data;
  },

  /**
   * Get events current user has RSVPed to
   */
  async getMyEvents() {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('event_attendees')
      .select(`
        status,
        created_at,
        event:events(*)
      `)
      .eq('user_id', user.id);

    if (error) throw error;
    return data;
  },
};
