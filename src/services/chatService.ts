import { supabase } from '../lib/supabase';
import type { Database } from '../types/database';

export type MessageRow = Database['public']['Tables']['messages']['Row'];
export type ConversationRow = Database['public']['Tables']['conversations']['Row'];

export interface MessageWithSender extends MessageRow {
  sender: {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  };
  message_attachments: {
    id: string;
    file_name: string;
    file_url: string;
    media_type: string | null;
  }[];
}

export const chatService = {
  /**
   * Get active conversations for the authenticated user
   */
  async getConversations() {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data: memberships, error: membershipError } = await supabase
      .from('conversation_members')
      .select('conversation_id, user_id, last_read_at, left_at')
      .eq('user_id', user.user.id)
      .is('left_at', null);
    if (membershipError) throw membershipError;

    const conversationIds = [...new Set((memberships || []).map(member => member.conversation_id))];
    if (conversationIds.length === 0) return [];

    const [conversationResult, memberResult] = await Promise.all([
      supabase
        .from('conversations')
        .select('*')
        .in('id', conversationIds)
        .order('last_message_at', { ascending: false }),
      supabase
        .from('conversation_members')
        .select('conversation_id, user_id, last_read_at, left_at')
        .in('conversation_id', conversationIds)
        .is('left_at', null),
    ]);
    if (conversationResult.error) throw conversationResult.error;
    if (memberResult.error) throw memberResult.error;

    const allMembers = memberResult.data || [];
    const memberIds = [...new Set(allMembers.map(member => member.user_id))];
    const { data: profiles, error: profileError } = memberIds.length > 0
      ? await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url')
        .in('id', memberIds)
      : { data: [], error: null };
    if (profileError) throw profileError;

    const profilesById = new Map((profiles || []).map(profile => [profile.id, profile] as const));
    return (conversationResult.data || []).map(conversation => {
      const members = allMembers.filter(member => member.conversation_id === conversation.id);
      return {
        ...conversation,
        conversation_members: memberships.filter(member => member.conversation_id === conversation.id),
        all_members: members.map(member => ({
          user_id: member.user_id,
          profile: profilesById.get(member.user_id) || null,
        })),
      };
    });
  },

  /**
   * Get or create a direct conversation with another user
   */
  async getOrCreateDirectConversation(otherUserId: string) {
    const { data, error } = await supabase.rpc('get_or_create_direct_conversation', {
      p_other_user_id: otherUserId,
    });
    if (error) throw error;
    return data as string;
  },

  /**
   * Fetch messages for a conversation with cursor pagination
   */
  async getMessages(conversationId: string, limit = 30, cursorCreatedAt?: string) {
    let query = supabase
      .from('messages')
      .select(`
        *,
        sender:profiles!messages_sender_id_fkey(id, username, display_name, avatar_url),
        message_attachments(id, file_name, file_url, media_type)
      `)
      .eq('conversation_id', conversationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (cursorCreatedAt) {
      query = query.lt('created_at', cursorCreatedAt);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data || []).reverse() as unknown as MessageWithSender[];
  },

  /**
   * Send a message atomically via RPC
   */
  async sendMessage(conversationId: string, content: string, replyToMessageId?: string) {
    const { data, error } = await supabase.rpc('send_message', {
      p_conversation_id: conversationId,
      p_content: content,
      p_reply_to: replyToMessageId || null,
    });
    if (error) throw error;
    return data as string;
  },

  /**
   * Subscribe to real-time incoming messages for a conversation
   */
  subscribeToConversation(
    conversationId: string,
    onNewMessage: (message: MessageRow) => void
  ) {
    return supabase
      .channel(`chat:${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          onNewMessage(payload.new as MessageRow);
        }
      )
      .subscribe();
  },
};
