import { supabase } from '../lib/supabase';
import type { CopilotMessage, CopilotResponse } from '../career/types';

interface ConversationRow {
  id: string;
}

interface MessageRow {
  id: string;
  role: string;
  content: string;
  structured_response: unknown;
  source: string | null;
  is_error: boolean | null;
  created_at: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readCopilotResponse(value: unknown): CopilotResponse | undefined {
  if (!isRecord(value) || typeof value.answer !== 'string') return undefined;
  if (value.priority !== 'high' && value.priority !== 'medium' && value.priority !== 'low') return undefined;
  return value as unknown as CopilotResponse;
}

function toCopilotMessage(row: MessageRow): CopilotMessage | null {
  if ((row.role !== 'user' && row.role !== 'assistant') || !row.content) return null;
  const response = row.role === 'assistant' ? readCopilotResponse(row.structured_response) : undefined;
  return {
    id: row.id,
    role: row.role,
    text: row.content,
    at: row.created_at,
    ...(response ? { response } : {}),
    ...(row.role === 'assistant' ? { source: row.source === 'ai' ? 'ai' : 'rules' } : {}),
    ...(row.is_error ? { failed: true } : {}),
  };
}

async function getOrCreateCopilotConversation(userId: string, title: string): Promise<string> {
  const { data: existing, error: readError } = await supabase
    .from('ai_conversations')
    .select('id')
    .eq('user_id', userId)
    .eq('feature', 'copilot')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) return (existing as ConversationRow).id;

  const { data: created, error: createError } = await supabase
    .from('ai_conversations')
    .insert({ user_id: userId, feature: 'copilot', title: title.slice(0, 200) || 'Career Copilot' })
    .select('id')
    .single();
  if (createError) throw createError;
  return (created as ConversationRow).id;
}

export async function loadCopilotConversation(userId: string): Promise<{
  conversationId: string | null;
  messages: CopilotMessage[];
}> {
  const { data: conversation, error: conversationError } = await supabase
    .from('ai_conversations')
    .select('id')
    .eq('user_id', userId)
    .eq('feature', 'copilot')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (conversationError) throw conversationError;
  if (!conversation) return { conversationId: null, messages: [] };

  const conversationId = (conversation as ConversationRow).id;
  const { data, error } = await supabase
    .from('ai_messages')
    .select('id, role, content, structured_response, source, is_error, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;

  const messages = ((data || []) as MessageRow[])
    .reverse()
    .map(toCopilotMessage)
    .filter((message): message is CopilotMessage => message !== null);
  return { conversationId, messages };
}

export async function saveCopilotMessage(
  userId: string,
  conversationId: string | null,
  message: CopilotMessage,
  updateExisting = false,
): Promise<string> {
  const activeConversationId = conversationId || await getOrCreateCopilotConversation(
    userId,
    message.role === 'user' ? message.text : 'Career Copilot',
  );
  const fields = {
    conversation_id: activeConversationId,
    role: message.role,
    content: message.text,
    structured_response: message.response ?? null,
    source: message.source ?? null,
    is_error: Boolean(message.failed),
    created_at: message.at,
  };

  if (updateExisting) {
    const { data, error } = await supabase
      .from('ai_messages')
      .update(fields)
      .eq('id', message.id)
      .eq('conversation_id', activeConversationId)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (data) return activeConversationId;
  }

  const { error } = await supabase.from('ai_messages').insert({
    ...(globalThis.crypto?.randomUUID && /^[0-9a-f-]{36}$/i.test(message.id) ? { id: message.id } : {}),
    ...fields,
  });
  if (error) throw error;
  return activeConversationId;
}

export async function archiveCopilotConversations(userId: string): Promise<void> {
  const { error } = await supabase
    .from('ai_conversations')
    .update({ is_active: false })
    .eq('user_id', userId)
    .eq('feature', 'copilot')
    .eq('is_active', true);
  if (error) throw error;
}