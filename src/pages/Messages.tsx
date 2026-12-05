import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { supabase } from '../lib/supabase';
import { chatService, type ConversationRow, type MessageRow } from '../services/chatService';

type ChatUser = {
  id: string;
  name: string;
  username: string;
  role: string;
  image: string | null;
};

type ConversationWithMembers = ConversationRow & {
  all_members: {
    user_id: string;
    profile: {
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
    } | null;
  }[];
};

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function Avatar({ user, size = 'w-12 h-12' }: { user: ChatUser; size?: string }) {
  if (user.image) {
    return <img src={user.image} alt={user.name} className={`${size} rounded-full object-cover border border-outline-variant`} />;
  }
  return (
    <div className={`${size} rounded-full bg-primary-container text-on-primary-container border border-outline-variant flex items-center justify-center font-label-md`}>
      {user.name.trim().charAt(0).toUpperCase()}
    </div>
  );
}

export default function Messages() {
  const { userProfile } = useApp();
  const [searchParams] = useSearchParams();
  const requestedUserId = searchParams.get('userId') || '';
  const requestedConversationId = searchParams.get('conversationId') || '';
  const [chatUsers, setChatUsers] = useState<ChatUser[]>([]);
  const [connectedUserIds, setConnectedUserIds] = useState<Set<string>>(() => new Set());
  const [conversations, setConversations] = useState<Record<string, ConversationRow>>({});
  const [selectedId, setSelectedId] = useState('');
  const [conversationId, setConversationId] = useState('');
  const [currentMessages, setCurrentMessages] = useState<MessageRow[]>([]);
  const [search, setSearch] = useState('');
  const [messageText, setMessageText] = useState('');
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (requestedUserId) setSelectedId(requestedUserId);
  }, [requestedUserId]);

  useEffect(() => {
    let active = true;

    const loadPeople = async () => {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) throw new Error('Please log in to view messages.');

        const [profilesResult, connectionsResult] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, display_name, username, bio, avatar_url')
            .neq('id', user.id)
            .order('display_name')
            .limit(100),
          supabase
            .from('connections')
            .select('requester_id, recipient_id')
            .eq('status', 'accepted')
            .or(`requester_id.eq.${user.id},recipient_id.eq.${user.id}`),
        ]);
        if (profilesResult.error) throw profilesResult.error;
        if (connectionsResult.error) {
          console.warn('Unable to load accepted connections for Messages:', connectionsResult.error);
        }

        const connectedIds = new Set((connectionsResult.data || []).map(connection =>
          connection.requester_id === user.id ? connection.recipient_id : connection.requester_id
        ));
        const profileIdsToLoad = new Set(connectedIds);
        if (requestedUserId && requestedUserId !== user.id) profileIdsToLoad.add(requestedUserId);
        const connectedProfilesResult = profileIdsToLoad.size > 0
          ? await supabase
            .from('profiles')
            .select('id, display_name, username, bio, avatar_url')
            .in('id', [...profileIdsToLoad])
          : { data: [], error: null };
        if (connectedProfilesResult.error) {
          console.warn('Unable to load connected chat profiles:', connectedProfilesResult.error);
        }

        let conversationsResult: ConversationWithMembers[] = [];
        try {
          conversationsResult = (await chatService.getConversations() || []) as ConversationWithMembers[];
        } catch (conversationError) {
          console.warn('Unable to load existing conversations:', conversationError);
        }

        const profilesById = new Map(
          [...(profilesResult.data || []), ...(connectedProfilesResult.data || [])]
            .map(profile => [profile.id, profile] as const)
        );

        const conversationMap: Record<string, ConversationRow> = {};
        for (const conversation of conversationsResult) {
          if (conversation.type !== 'direct') continue;
          const otherMember = conversation.all_members?.find(member => member.user_id !== user.id);
          if (otherMember) conversationMap[otherMember.user_id] = conversation;
        }

        if (!active) return;
        setConversations(conversationMap);
        setConnectedUserIds(connectedIds);
        setChatUsers([...profilesById.values()].map(profile => ({
          id: profile.id,
          name: profile.display_name || profile.username,
          username: profile.username,
          role: profile.bio || 'Student',
          image: profile.avatar_url,
        })));
        setError('');
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load people.');
      } finally {
        if (active) setIsLoadingUsers(false);
      }
    };

    void loadPeople();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof chatService.subscribeToConversation> | undefined;
    setConversationId('');
    setCurrentMessages([]);
    setError('');

    if (!selectedId) {
      setIsLoadingMessages(false);
      return () => {
        active = false;
      };
    }

    setIsLoadingMessages(true);
    const loadMessages = async () => {
      try {
        let conversation = conversations[selectedId];
        if (!conversation && requestedConversationId) {
          const { data, error: conversationError } = await supabase
            .from('conversations')
            .select('*, all_members:conversation_members(user_id)')
            .eq('id', requestedConversationId)
            .maybeSingle();
          if (conversationError) throw conversationError;

          const candidate = data as ConversationWithMembers | null;
          const { data: { user }, error: userError } = await supabase.auth.getUser();
          if (userError) throw userError;
          if (
            user && candidate?.type === 'direct' &&
            candidate.all_members?.some(member => member.user_id === user.id) &&
            candidate.all_members?.some(member => member.user_id === selectedId)
          ) {
            conversation = candidate;
          }
        }
        if (!conversation) {
          const { data: { user }, error: userError } = await supabase.auth.getUser();
          if (userError) throw userError;
          if (!user) throw new Error('Please log in to view messages.');

          try {
            const available = (await chatService.getConversations()) as ConversationWithMembers[];
            conversation = available.find(item =>
              item.type === 'direct' &&
              item.all_members?.some(member => member.user_id === selectedId) &&
              item.all_members?.some(member => member.user_id === user.id)
            );
          } catch (conversationError) {
            console.warn('Unable to load this conversation history:', conversationError);
          }
          if (conversation && active) {
            setConversations(previous => ({ ...previous, [selectedId]: conversation }));
          }
        }

        if (!conversation) return;
        setConversationId(conversation.id);
        channel = chatService.subscribeToConversation(conversation.id, message => {
          if (!active) return;
          setCurrentMessages(previous =>
            previous.some(existing => existing.id === message.id)
              ? previous
              : [...previous, message]
          );
        });
        const messages = await chatService.getMessages(conversation.id);
        if (active) setCurrentMessages(messages);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load messages.');
      } finally {
        if (active) setIsLoadingMessages(false);
      }
    };

    void loadMessages();
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [selectedId, conversations, requestedConversationId]);

  const people = useMemo(() => {
    const query = search.trim().toLowerCase();
    return chatUsers
      .filter(person => !query || `${person.name} ${person.username} ${person.role}`.toLowerCase().includes(query))
      .sort((a, b) =>
        Number(connectedUserIds.has(b.id)) - Number(connectedUserIds.has(a.id)) ||
        Number(Boolean(conversations[b.id])) - Number(Boolean(conversations[a.id]))
      );
  }, [chatUsers, search, conversations, connectedUserIds]);

  const selectedPerson = chatUsers.find(person => person.id === selectedId);

  const sendMessage = async () => {
    const text = messageText.trim();
    if (!text || !selectedPerson || isSending) return;

    setIsSending(true);
    setError('');
    try {
      let activeConversationId = conversationId;
      if (!activeConversationId) {
        activeConversationId = await chatService.getOrCreateDirectConversation(selectedPerson.id);
        setConversationId(activeConversationId);
        setConversations(previous => ({
          ...previous,
          [selectedPerson.id]: {
            id: activeConversationId,
            type: 'direct',
            title: null,
            image_url: null,
            created_by: userProfile.id || '',
            last_message_at: new Date().toISOString(),
            last_message_preview: text,
            is_archived: false,
            metadata: {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        }));
      }
      await chatService.sendMessage(activeConversationId, text);
      const messages = await chatService.getMessages(activeConversationId);
      setCurrentMessages(messages);
      setConversations(previous => ({
        ...previous,
        [selectedPerson.id]: {
          ...previous[selectedPerson.id],
          last_message_preview: text,
          last_message_at: new Date().toISOString(),
        },
      }));
      setMessageText('');
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Unable to send message.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="flex-1 min-h-screen bg-background text-on-background">
      <div className="border-b border-outline-variant bg-surface/70 backdrop-blur-xl">
        <div className="max-w-[1200px] mx-auto px-margin-mobile md:px-margin-desktop py-lg">
          <div className="flex items-center gap-md">
            <Link to="/home" className="w-10 h-10 rounded-full border border-outline-variant flex items-center justify-center hover:bg-surface-container-high transition-colors">
              <span className="material-symbols-outlined">arrow_back</span>
            </Link>
            <div>
              <h1 className="font-headline-lg text-on-surface">Messages</h1>
              <p className="font-body-sm text-on-surface-variant">Connect and chat with people from your campus.</p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-[1200px] mx-auto px-margin-mobile md:px-margin-desktop py-lg">
        <div className="grid grid-cols-1 md:grid-cols-[320px_1fr] h-[calc(100vh-150px)] min-h-[520px] border border-outline-variant rounded-2xl overflow-hidden bg-surface">
          <aside className="border-r border-outline-variant flex flex-col">
            <div className="p-md border-b border-outline-variant">
              <div className="relative">
                <span className="material-symbols-outlined absolute left-md top-1/2 -translate-y-1/2 text-on-surface-variant text-[20px]">search</span>
                <input
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                  placeholder="Search people..."
                  className="w-full bg-surface-container-low border border-outline-variant rounded-xl pl-12 pr-md py-sm text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {isLoadingUsers ? (
                <p className="p-lg text-center text-on-surface-variant">Loading people...</p>
              ) : people.length === 0 ? (
                <div className="p-lg text-center text-on-surface-variant">
                  <span className="material-symbols-outlined text-4xl mb-sm block opacity-40">group</span>
                  <p className="text-sm">{error || 'No other users have registered yet.'}</p>
                </div>
              ) : people.map(person => (
                <button
                  key={person.id}
                  onClick={() => setSelectedId(person.id)}
                  className={`w-full text-left p-md flex items-center gap-sm border-b border-outline-variant/50 transition-colors ${
                    selectedId === person.id ? 'bg-primary-container/15' : 'hover:bg-surface-container-high/60'
                  }`}
                >
                  <Avatar user={person} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-sm">
                      <h3 className="font-label-md text-on-surface truncate">{person.name}</h3>
                    </div>
                    <p className="text-[12px] text-on-surface-variant truncate mt-xs">
                      {connectedUserIds.has(person.id) ? 'Connected · ' : ''}{conversations[person.id]?.last_message_preview || person.role}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </aside>

          <section className="hidden md:flex flex-col min-w-0">
            {selectedPerson ? (
              <>
                <div className="p-md border-b border-outline-variant flex items-center gap-md">
                  <Avatar user={selectedPerson} size="w-11 h-11" />
                  <div className="flex-1">
                    <h2 className="font-label-lg text-on-surface">{selectedPerson.name}</h2>
                    <p className="text-xs text-on-surface-variant">{selectedPerson.role}</p>
                  </div>
                  <Link to={`/profile`} className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-surface-container-high">
                    <span className="material-symbols-outlined">person</span>
                  </Link>
                </div>

                <div className="flex-1 overflow-y-auto p-lg space-y-md">
                  {error && <p className="text-center text-error text-sm">{error}</p>}
                  {isLoadingMessages ? (
                    <p className="text-center text-on-surface-variant">Loading messages...</p>
                  ) : currentMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center">
                      <div className="w-16 h-16 rounded-full bg-primary-container/20 flex items-center justify-center mb-md">
                        <span className="material-symbols-outlined text-primary text-3xl">chat</span>
                      </div>
                      <h3 className="font-headline-md text-on-surface">Start a conversation</h3>
                      <p className="text-sm text-on-surface-variant mt-xs">Say hello to {selectedPerson.name}.</p>
                    </div>
                  ) : currentMessages.map(message => (
                    <div key={message.id} className={`flex ${message.sender_id === userProfile.id ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[70%] rounded-2xl px-md py-sm ${
                        message.sender_id === userProfile.id
                          ? 'bg-primary text-on-primary rounded-br-sm'
                          : 'bg-surface-container-high text-on-surface rounded-bl-sm'
                      }`}>
                        <p className="text-sm leading-relaxed">{message.content}</p>
                        <p className={`text-[10px] mt-xs ${
                          message.sender_id === userProfile.id ? 'text-on-primary/70' : 'text-on-surface-variant'
                        }`}>{formatTime(message.created_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-md border-t border-outline-variant">
                  <div className="flex items-center gap-sm bg-surface-container-low border border-outline-variant rounded-2xl p-xs">
                    <input
                      value={messageText}
                      onChange={event => setMessageText(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault();
                          void sendMessage();
                        }
                      }}
                      placeholder={`Message ${selectedPerson.name}...`}
                      className="flex-1 bg-transparent px-md py-sm outline-none text-on-surface"
                    />
                    <button
                      onClick={() => void sendMessage()}
                      disabled={!messageText.trim() || isSending}
                      className="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center disabled:opacity-40 transition-opacity"
                    >
                      <span className="material-symbols-outlined">send</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-on-surface-variant">
                Select a person to start messaging.
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
