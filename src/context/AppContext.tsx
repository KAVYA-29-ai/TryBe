import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react';
import type { Post, Comment, Project, ConnectionStatus, Notification } from '../data/types';
import type { CareerProfile } from '../career/types';
import { supabase } from '../lib/supabase';
import { notificationService } from '../services/notificationService';
import { postService } from '../services/postService';
import { projectService } from '../services/projectService';
import { eventService } from '../services/eventService';
import { careerService } from '../services/careerService';

// ----------------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------------

export interface UserProfile {
  id?: string;
  collegeId?: string;
  name: string;
  username: string;
  bio: string;
  location: string;
  avatar: string;
  college: string;
  joinedDate: string;
  skills: string[];
  interests: string[];
  /** Career-specific data (target role, skill ratings, preferences). See src/career. */
  career?: CareerProfile;
}

export interface ToastMessage {
  id: string;
  message: string;
  type?: 'success' | 'info' | 'error';
}

interface AppState {
  isAuthenticated: boolean;
  authReady: boolean;
  isCollegeAdmin: boolean;
  userProfile: UserProfile;
  joinedClubs: Set<string>;
  rsvpdEvents: Set<string>;
  interestedEvents: Set<string>;
  collegePosts: Record<string, Post[]>;
  clubPosts: Record<string, Post[]>;
  homePosts: Post[];
  projects: Project[];
  comments: Record<string, Comment[]>;
  likedPosts: Set<string>;
  connections: Record<string, ConnectionStatus>;
  notifications: Notification[];
  toast: ToastMessage | null;
}

const DEFAULT_PROFILE: UserProfile = {
  name: 'Student',
  username: 'student',
  bio: '',
  location: '',
  avatar: '/logo.png',
  college: '',
  joinedDate: '',
  skills: [],
  interests: [],
};

// No pre-seeded fake posts — real posts come from Supabase on login
const INITIAL_HOME_POSTS: Post[] = [];

// No pre-seeded fake comments — real comments come from Supabase
const INITIAL_COMMENTS: Record<string, Comment[]> = {};

// No pre-seeded fake notifications — real notifications come from Supabase
const INITIAL_NOTIFICATIONS: Notification[] = [];

type ProjectWithRelations = {
  id: string;
  title: string;
  description: string | null;
  owner_id: string;
  project_type: string | null;
  campus_type: string | null;
  team_size_required: number | null;
  team_size_current: number;
  deadline: string | null;
  tags: string[];
  created_at: string;
  owner?: { username: string; display_name: string; avatar_url: string | null } | { username: string; display_name: string; avatar_url: string | null }[] | null;
  technologies?: { name: string }[] | null;
  members?: { role: string }[] | null;
};

function mapProjectRecord(record: ProjectWithRelations, currentUserId?: string): Project {
  const owner = Array.isArray(record.owner) ? record.owner[0] : record.owner;
  const projectType = record.project_type;
  const campusType = record.campus_type;
  return {
    id: record.id,
    title: record.title,
    description: record.description || '',
    ownerId: owner?.username || record.owner_id,
    ownerName: owner?.display_name || 'Student',
    ownerAvatar: owner?.avatar_url || undefined,
    technologies: (record.technologies || []).map(technology => technology.name),
    skills: record.tags || [],
    projectType: projectType === 'personal' || projectType === 'startup' || projectType === 'research'
      ? projectType
      : 'academic',
    campusType: campusType === 'off_campus' || campusType === 'off-campus' ? 'off-campus' : 'in-campus',
    teamRequired: record.team_size_required || 1,
    teamCurrent: record.team_size_current || record.members?.length || 1,
    deadline: record.deadline || undefined,
    createdAt: record.created_at,
    isOwn: record.owner_id === currentUserId,
  };
}

type NotificationRecord = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  read_at: string | null;
  created_at: string;
  actor_id: string | null;
  entity_type: string | null;
  entity_id: string | null;
  actor?: { display_name: string; avatar_url: string | null } | null;
};

function mapNotification(record: NotificationRecord): Notification {
  const actor = Array.isArray(record.actor) ? record.actor[0] : record.actor;
  return {
    id: record.id,
    type: record.type,
    title: record.type === 'connection_request' && actor?.display_name
      ? `${actor.display_name} sent you a connection request`
      : record.title,
    message: record.body || '',
    timestamp: new Date(record.created_at).toLocaleString(),
    read: Boolean(record.read_at),
    avatar: actor?.avatar_url || undefined,
    actorId: record.actor_id || undefined,
    entityType: record.entity_type || undefined,
    entityId: record.entity_id || undefined,
  };
}

interface AppContextValue extends AppState {
  login: (email?: string, name?: string) => void;
  logout: () => void;
  showToast: (message: string, type?: 'success' | 'info' | 'error') => void;
  joinClub: (clubId: string) => void;
  leaveClub: (clubId: string) => void;
  rsvpEvent: (eventId: string) => Promise<void>;
  cancelRsvp: (eventId: string) => Promise<void>;
  markInterested: (eventId: string) => Promise<void>;
  removeInterested: (eventId: string) => Promise<void>;
  addCollegePost: (collegeId: string, post: Post) => Promise<boolean>;
  addClubPost: (clubId: string, post: Post) => Promise<boolean>;
  addHomePost: (post: Post) => Promise<boolean>;
  likePost: (postId: string) => Promise<void>;
  unlikePost: (postId: string) => Promise<void>;
  addComment: (postId: string, comment: Comment) => Promise<boolean>;
  addProject: (project: Project) => Promise<boolean>;
  setConnectionStatus: (personId: string, status: ConnectionStatus) => Promise<void>;
  getClubMemberCount: (clubId: string, baseCount: number) => number;
  updateUserProfile: (updates: Partial<UserProfile>, silent?: boolean) => Promise<boolean>;
  markNotificationRead: (id: string) => Promise<void>;
  clearNotifications: () => Promise<void>;
}

// ----------------------------------------------------------------------------
// Helpers: localStorage persistence & fallback
// ----------------------------------------------------------------------------

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`trybee_${key}`);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveToStorage<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`trybee_${key}`, JSON.stringify(value));
  } catch {
    // ignore quota errors silently
  }
}

// ----------------------------------------------------------------------------
// Context
// ----------------------------------------------------------------------------

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [isCollegeAdmin, setIsCollegeAdmin] = useState(false);

  const [joinedClubs, setJoinedClubs] = useState<Set<string>>(
    () => new Set<string>(loadFromStorage<string[]>('joinedClubs', []))
  );

  const [rsvpdEvents, setRsvpdEvents] = useState<Set<string>>(
    () => new Set<string>(loadFromStorage<string[]>('rsvpdEvents', []))
  );

  const [interestedEvents, setInterestedEvents] = useState<Set<string>>(
    () => new Set<string>(loadFromStorage<string[]>('interestedEvents', []))
  );

  const [collegePosts, setCollegePosts] = useState<Record<string, Post[]>>(
    () => loadFromStorage<Record<string, Post[]>>('collegePosts', {})
  );

  const [clubPosts, setClubPosts] = useState<Record<string, Post[]>>(
    () => loadFromStorage<Record<string, Post[]>>('clubPosts', {})
  );

  const [homePosts, setHomePosts] = useState<Post[]>(
    () => loadFromStorage<Post[]>('homePosts', [])
  );

  const [projects, setProjects] = useState<Project[]>([]);

  const [comments, setComments] = useState<Record<string, Comment[]>>(
    () => loadFromStorage<Record<string, Comment[]>>('comments', {})
  );

  const [likedPosts, setLikedPosts] = useState<Set<string>>(
    () => new Set<string>(loadFromStorage<string[]>('likedPosts', []))
  );

  const [connections, setConnections] = useState<Record<string, ConnectionStatus>>({});

  const [notifications, setNotifications] = useState<Notification[]>(
    () => loadFromStorage<Notification[]>('notifications', [])
  );
  const [userProfile, setUserProfile] = useState<UserProfile>(DEFAULT_PROFILE);

  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Toast Helper
  const showToast = useCallback((message: string, type: 'success' | 'info' | 'error' = 'success') => {
    const id = Date.now().toString();
    setToast({ id, message, type });
    setTimeout(() => {
      setToast(curr => curr?.id === id ? null : curr);
    }, 3000);
  }, []);

  // Sync to Supabase in Background + Sync to localStorage for Offline Cache
  useEffect(() => {
    saveToStorage('joinedClubs', Array.from(joinedClubs));
    saveToStorage('rsvpdEvents', Array.from(rsvpdEvents));
    saveToStorage('interestedEvents', Array.from(interestedEvents));
    saveToStorage('collegePosts', collegePosts);
    saveToStorage('clubPosts', clubPosts);
    saveToStorage('homePosts', homePosts);
    saveToStorage('projects', projects.filter(p => p.isOwn));
    saveToStorage('comments', comments);
    saveToStorage('likedPosts', Array.from(likedPosts));
    saveToStorage('userProfile', userProfile);
  }, [
    isAuthenticated,
    joinedClubs,
    rsvpdEvents,
    interestedEvents,
    collegePosts,
    clubPosts,
    homePosts,
    projects,
    comments,
    likedPosts,
    userProfile,
  ]);

  // Supabase Auth Listener & Live Data Hydration
  useEffect(() => {
    let active = true;

    const hydrateSession = async (session: Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']) => {
      if (!active) return;
      setIsAuthenticated(Boolean(session));

      if (!session?.user) {
        setUserProfile(DEFAULT_PROFILE);
        setJoinedClubs(new Set());
        setIsCollegeAdmin(false);
        setConnections({});
        setNotifications([]);
        setAuthReady(true);
        return;
      }

      try {
        const [
          profileResult,
          membershipResult,
          collegeMembershipResult,
          educationResult,
          eventAttendanceResult,
          connectionsResult,
          notificationsResult,
          postsResult,
          projectRows,
          careerProfileData,
        ] = await Promise.all([
          supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle(),
          supabase.from('club_members').select('club_id').eq('user_id', session.user.id),
          supabase
            .from('college_members')
            .select('college_id, role, college:colleges(id, name, location_city, location_state)')
            .eq('user_id', session.user.id),
          supabase
            .from('user_education')
            .select('college_id, college_name, is_primary, created_at, college:colleges(id, name, location_city, location_state)')
            .eq('user_id', session.user.id)
            .order('is_primary', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase.from('event_attendees').select('event_id, status').eq('user_id', session.user.id),
          supabase
            .from('connections')
            .select('requester_id, recipient_id, status')
            .or(`requester_id.eq.${session.user.id},recipient_id.eq.${session.user.id}`),
          supabase
            .from('notifications')
            .select('id, type, title, body, read_at, created_at, actor_id, entity_type, entity_id, actor:profiles!notifications_actor_id_fkey(display_name, avatar_url)')
            .eq('recipient_id', session.user.id)
            .order('created_at', { ascending: false })
            .limit(50),
          postService.getHomeFeed({ limit: 20 }),
          projectService.getProjects().catch(error => {
            console.error('Unable to load projects from Supabase:', error);
            return [];
          }),
          careerService.getCareerProfile().catch(error => {
            console.error('Unable to load career profile from Supabase:', error);
            return null;
          }),
        ]);

        if (!active) return;
        if (collegeMembershipResult.error) throw collegeMembershipResult.error;
        if (educationResult.error) throw educationResult.error;
        if (eventAttendanceResult.error) throw eventAttendanceResult.error;
        setIsCollegeAdmin(Boolean(collegeMembershipResult.data?.some(
          membership => membership.role === 'admin' || membership.role === 'moderator'
        )));

        if (profileResult.error) throw profileResult.error;
        if (membershipResult.error) throw membershipResult.error;
        if (connectionsResult.error) throw connectionsResult.error;
        if (notificationsResult.error) throw notificationsResult.error;
        const educationCollege = educationResult.data?.college;
        const firstEducationCollege = Array.isArray(educationCollege) ? educationCollege[0] : educationCollege;
        const glaAdminMembership = collegeMembershipResult.data?.find(membership => {
          if (membership.role !== 'admin') return false;
          const college = Array.isArray(membership.college) ? membership.college[0] : membership.college;
          return college?.name === 'GLA University';
        });
        const glaAdminCollegeValue = glaAdminMembership?.college;
        const glaAdminCollege = Array.isArray(glaAdminCollegeValue)
          ? glaAdminCollegeValue[0]
          : glaAdminCollegeValue;
        const adminCollege = collegeMembershipResult.data?.find(
          membership => membership.role === 'admin' || membership.role === 'moderator'
        )?.college;
        const firstAdminCollege = Array.isArray(adminCollege) ? adminCollege[0] : adminCollege;
        const activeCollege = glaAdminCollege || firstEducationCollege || firstAdminCollege;
        if (profileResult.data) {
          setUserProfile({
            ...DEFAULT_PROFILE,
            id: profileResult.data.id,
            collegeId: glaAdminCollege?.id || educationResult.data?.college_id || firstAdminCollege?.id || undefined,
            name: profileResult.data.display_name,
            username: profileResult.data.username,
            bio: profileResult.data.bio || DEFAULT_PROFILE.bio,
            avatar: profileResult.data.avatar_url || DEFAULT_PROFILE.avatar,
            skills: [...new Set([
              ...(profileResult.data.skills || []),
              ...(careerProfileData?.skills || []),
            ])],
            interests: profileResult.data.interests || [],
            career: careerProfileData?.career,
            college: activeCollege?.name || educationResult.data?.college_name || '',
            location: [
              profileResult.data.location_city,
              profileResult.data.location_state,
              profileResult.data.location_country,
            ].filter(Boolean).join(', ') || [
              activeCollege?.location_city,
              activeCollege?.location_state,
            ].filter(Boolean).join(', '),
            joinedDate: new Date(profileResult.data.created_at).toLocaleDateString(),
          });
        }

        setJoinedClubs(new Set((membershipResult.data || []).map(({ club_id }) => club_id)));
        setRsvpdEvents(new Set(
          (eventAttendanceResult.data || [])
            .filter(attendance => attendance.status === 'going')
            .map(attendance => attendance.event_id)
        ));
        setInterestedEvents(new Set(
          (eventAttendanceResult.data || [])
            .filter(attendance => attendance.status === 'interested')
            .map(attendance => attendance.event_id)
        ));
        const connectionStatuses: Record<string, ConnectionStatus> = {};
        for (const connection of connectionsResult.data || []) {
          const otherUserId = connection.requester_id === session.user.id
            ? connection.recipient_id
            : connection.requester_id;
          connectionStatuses[otherUserId] = connection.status === 'accepted'
            ? 'connected'
            : connection.status === 'pending'
              ? connection.requester_id === session.user.id ? 'pending' : 'incoming'
              : 'none';
        }
        setConnections(connectionStatuses);
        setNotifications(((notificationsResult.data || []) as unknown as NotificationRecord[]).map(mapNotification));

        setLikedPosts(new Set(postsResult.filter(post => post.liked).map(post => post.id)));
        setHomePosts(postsResult);
        setProjects((projectRows || []).map(row => mapProjectRecord(row as ProjectWithRelations, session.user.id)));
      } catch (err) {
        console.error('Unable to load account data from Supabase:', err);
      } finally {
        if (active) setAuthReady(true);
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      void hydrateSession(session);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      return hydrateSession(data.session);
    }).catch(err => {
      if (!active) return;
      console.error('Unable to initialize Supabase session:', err);
      setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !userProfile.id) return;
    const channel = notificationService.subscribeToNotifications(userProfile.id, () => {
      void Promise.all([
        notificationService.getNotifications(50),
        supabase
          .from('connections')
          .select('requester_id, recipient_id, status')
          .or(`requester_id.eq.${userProfile.id},recipient_id.eq.${userProfile.id}`),
      ]).then(([rows, connectionsResult]) => {
        if (connectionsResult.error) throw connectionsResult.error;
        setNotifications(((rows || []) as unknown as NotificationRecord[]).map(mapNotification));
        const nextConnections: Record<string, ConnectionStatus> = {};
        for (const connection of connectionsResult.data || []) {
          const otherUserId = connection.requester_id === userProfile.id
            ? connection.recipient_id
            : connection.requester_id;
          nextConnections[otherUserId] = connection.status === 'accepted'
            ? 'connected'
            : connection.status === 'pending'
              ? connection.requester_id === userProfile.id ? 'pending' : 'incoming'
              : 'none';
        }
        setConnections(nextConnections);
      }).catch(error => console.error('Unable to refresh notifications and connections:', error));
    });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isAuthenticated, userProfile.id]);

  // Auth Actions
  const login = useCallback(async (email?: string, name?: string) => {
    setIsAuthenticated(true);
    if (name || email) {
      const resolvedName = name || (email ? email.split('@')[0].charAt(0).toUpperCase() + email.split('@')[0].slice(1) : 'Student');
      const resolvedUsername = email ? email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g, '') : 'student';
      setUserProfile(prev => ({
        ...prev,
        name: resolvedName,
        username: resolvedUsername,
      }));
    }
    showToast(`Welcome back, ${name || userProfile.name || 'Student'}!`);
  }, [showToast, userProfile.name]);

  const logout = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to log out.', 'error');
      return;
    }

    setIsAuthenticated(false);
    setAuthReady(true);
    setIsCollegeAdmin(false);
    setUserProfile(DEFAULT_PROFILE);
    setJoinedClubs(new Set());
    setRsvpdEvents(new Set());
    setInterestedEvents(new Set());
    setLikedPosts(new Set());
    setConnections({});
    setNotifications([]);
    setHomePosts([]);
    setComments({});

    const keysToRemove = [
      'auth',
      'userProfile',
      'joinedClubs',
      'rsvpdEvents',
      'interestedEvents',
      'likedPosts',
      'connections',
      'notifications',
      'homePosts',
      'comments',
      'projects',
      'career_roadmap',
      'career_assessments',
      'career_opp_status',
      'career_sessions',
      'career_action_done',
      'career_thread',
      'direct_messages',
    ];

    for (const k of keysToRemove) {
      try {
        localStorage.removeItem(`trybee_${k}`);
      } catch {
        // ignore
      }
    }

    showToast('Logged out successfully.', 'info');
  }, [showToast]);

  // Club & Event Actions
  const joinClub = useCallback(async (clubId: string) => {
    const { error } = await supabase.rpc('join_club', { p_club_id: clubId });
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    setJoinedClubs(prev => new Set(prev).add(clubId));
    showToast('Joined club successfully!');
  }, [showToast]);

  const leaveClub = useCallback(async (clubId: string) => {
    const { error } = await supabase.rpc('leave_club', { p_club_id: clubId });
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    setJoinedClubs(prev => {
      const next = new Set(prev);
      next.delete(clubId);
      return next;
    });
    showToast('Left club.', 'info');
  }, [showToast]);

  const rsvpEvent = useCallback(async (eventId: string) => {
    try {
      await eventService.rsvpEvent(eventId, 'going');
      setRsvpdEvents(prev => new Set(prev).add(eventId));
      setInterestedEvents(prev => {
        const next = new Set(prev);
        next.delete(eventId);
        return next;
      });
      showToast('RSVP confirmed! Added to your schedule.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to RSVP to this event.', 'error');
    }
  }, [showToast]);

  const cancelRsvp = useCallback(async (eventId: string) => {
    try {
      await eventService.cancelRsvp(eventId);
      setRsvpdEvents(prev => {
        const next = new Set(prev);
        next.delete(eventId);
        return next;
      });
      setInterestedEvents(prev => {
        const next = new Set(prev);
        next.delete(eventId);
        return next;
      });
      showToast('RSVP cancelled.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to cancel this RSVP.', 'error');
    }
  }, [showToast]);

  const markInterested = useCallback(async (eventId: string) => {
    try {
      await eventService.rsvpEvent(eventId, 'interested');
      setInterestedEvents(prev => new Set(prev).add(eventId));
      setRsvpdEvents(prev => {
        const next = new Set(prev);
        next.delete(eventId);
        return next;
      });
      showToast('Saved to interested events!');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to save this event.', 'error');
    }
  }, [showToast]);

  const removeInterested = useCallback(async (eventId: string) => {
    try {
      await eventService.cancelRsvp(eventId);
      setInterestedEvents(prev => {
        const next = new Set(prev);
        next.delete(eventId);
        return next;
      });
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to remove this event.', 'error');
    }
  }, [showToast]);

  const addCollegePost = useCallback(async (collegeId: string, post: Post) => {
    try {
      const savedPost = await postService.createPost({
        content: post.content,
        visibility: 'college',
        collegeId,
      });
      const persistedPost = { ...post, id: savedPost.id, createdAt: savedPost.created_at };
      setCollegePosts(prev => ({
        ...prev,
        [collegeId]: [persistedPost, ...(prev[collegeId] ?? [])],
      }));
      showToast('Post published to college feed!');
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to publish this college post.', 'error');
      return false;
    }
  }, [showToast]);

  const addClubPost = useCallback(async (clubId: string, post: Post) => {
    try {
      const savedPost = await postService.createPost({
        content: post.content,
        visibility: 'club',
        clubId,
      });
      const persistedPost = { ...post, id: savedPost.id, createdAt: savedPost.created_at };
      setClubPosts(prev => ({
        ...prev,
        [clubId]: [persistedPost, ...(prev[clubId] ?? [])],
      }));
      showToast('Post published to club feed!');
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to publish this club post.', 'error');
      return false;
    }
  }, [showToast]);

  const addHomePost = useCallback(async (post: Post) => {
    try {
      const savedPost = await postService.createPost({
        content: post.content,
        visibility: 'public',
      });
      setHomePosts(prev => [{ ...post, id: savedPost.id, createdAt: savedPost.created_at }, ...prev]);
      showToast('Post created successfully!');
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to publish this post.', 'error');
      return false;
    }
  }, [showToast]);

  const likePost = useCallback(async (postId: string) => {
    try {
      const { data, error } = await supabase.rpc('toggle_post_reaction', {
        p_post_id: postId,
        p_reaction: 'like',
      });
      if (error) throw error;
      const action = (data as { action?: string } | null)?.action;
      if (action !== 'added') return;
      setLikedPosts(prev => new Set(prev).add(postId));
      setHomePosts(prev => prev.map(post =>
        post.id === postId ? { ...post, likes: post.likes + 1, liked: true } : post
      ));
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to like this post.', 'error');
    }
  }, [showToast]);

  const unlikePost = useCallback(async (postId: string) => {
    try {
      const { data, error } = await supabase.rpc('toggle_post_reaction', {
        p_post_id: postId,
        p_reaction: 'like',
      });
      if (error) throw error;
      const action = (data as { action?: string } | null)?.action;
      if (action !== 'removed') return;
      setLikedPosts(prev => {
        const next = new Set(prev);
        next.delete(postId);
        return next;
      });
      setHomePosts(prev => prev.map(post =>
        post.id === postId
          ? { ...post, likes: Math.max(0, post.likes - 1), liked: false }
          : post
      ));
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to remove this reaction.', 'error');
    }
  }, [showToast]);

  const addComment = useCallback(async (postId: string, comment: Comment) => {
    try {
      const { data: commentId, error } = await supabase.rpc('add_comment', {
        p_post_id: postId,
        p_content: comment.text,
      });
      if (error) throw error;
      setComments(prev => ({
        ...prev,
        [postId]: [...(prev[postId] ?? []), { ...comment, id: commentId }],
      }));
      setHomePosts(prev => prev.map(post =>
        post.id === postId ? { ...post, commentsCount: post.commentsCount + 1 } : post
      ));
      showToast('Comment added!');
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to add this comment.', 'error');
      return false;
    }
  }, [showToast]);

  const addProject = useCallback(async (project: Project) => {
    try {
      const savedProject = await projectService.createProject({
        title: project.title,
        description: project.description,
        technologies: project.technologies,
        skills: project.skills,
        teamSizeRequired: project.teamRequired,
        deadline: project.deadline,
        campusType: project.campusType,
        projectType: project.projectType,
      });
      const { data: projectRows, error: projectLoadError } = await supabase
        .from('projects')
        .select(`
          *,
          owner:profiles!projects_owner_id_fkey(username, display_name, avatar_url),
          technologies:project_technologies(name),
          members:project_members(role)
        `)
        .eq('id', savedProject.id)
        .single();
      if (projectLoadError) throw projectLoadError;
      setProjects(prev => [mapProjectRecord(projectRows as ProjectWithRelations, userProfile.id), ...prev]);
      showToast('Project posted successfully!');
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to publish this project.', 'error');
      return false;
    }
  }, [showToast, userProfile.id]);

  const setConnectionStatus = useCallback(async (personId: string, status: ConnectionStatus) => {
    if (status === 'connected' || status === 'incoming') {
      setConnections(prev => ({ ...prev, [personId]: status }));
      return;
    }

    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error('Please sign in to manage connections.');

      if (status === 'pending') {
        const { data, error } = await supabase.rpc('send_connection_request', { p_recipient_id: personId });
        if (error) throw error;
        const result = data as { status?: string } | null;
        const nextStatus: ConnectionStatus = result?.status === 'auto_accepted' || result?.status === 'already_connected'
          ? 'connected'
          : 'pending';
        setConnections(prev => ({ ...prev, [personId]: nextStatus }));
        showToast(nextStatus === 'connected' ? 'You are now connected!' : 'Connection request sent!');
        return;
      }

      if (status === 'none') {
        const [outgoing, incoming] = await Promise.all([
          supabase.from('connections').select('id, status').eq('requester_id', user.id).eq('recipient_id', personId).maybeSingle(),
          supabase.from('connections').select('id, status').eq('requester_id', personId).eq('recipient_id', user.id).maybeSingle(),
        ]);
        if (outgoing.error) throw outgoing.error;
        if (incoming.error) throw incoming.error;
        const connection = outgoing.data || incoming.data;
        if (connection && connection.status !== 'rejected') {
          const { error } = await supabase.from('connections').delete().eq('id', connection.id);
          if (error) throw error;
        }
        setConnections(prev => ({ ...prev, [personId]: 'none' }));
        showToast('Connection removed.', 'info');
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to update connection.', 'error');
    }
  }, [showToast]);

  const getClubMemberCount = useCallback(
    (_clubId: string, baseCount: number): number => baseCount,
    []
  );

  const updateUserProfile = useCallback(async (updates: Partial<UserProfile>, silent = false) => {
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user && updates.career !== undefined) {
        throw new Error('Sign in to save your career profile to the database.');
      }

      if (user) {
        const profileUpdates: {
          username?: string;
          display_name?: string;
          bio?: string;
          avatar_url?: string;
          skills?: string[];
          interests?: string[];
          location_city?: string | null;
          location_state?: string | null;
          location_country?: string | null;
        } = {};
        if (updates.username !== undefined) profileUpdates.username = updates.username.trim().toLowerCase();
        if (updates.name !== undefined) profileUpdates.display_name = updates.name;
        if (updates.bio !== undefined) profileUpdates.bio = updates.bio;
        if (updates.avatar !== undefined) profileUpdates.avatar_url = updates.avatar;
        if (updates.skills !== undefined && updates.career === undefined) profileUpdates.skills = updates.skills;
        if (updates.interests !== undefined) profileUpdates.interests = updates.interests;
        if (updates.location !== undefined) {
          const parts = updates.location.split(',').map(part => part.trim()).filter(Boolean);
          profileUpdates.location_city = parts[0] || null;
          profileUpdates.location_state = parts.length > 2 ? parts[1] : null;
          profileUpdates.location_country = parts.length > 2
            ? parts.slice(2).join(', ')
            : parts[1] || null;
        }

        if (Object.keys(profileUpdates).length > 0) {
          const { error } = await supabase
            .from('profiles')
            .update(profileUpdates)
            .eq('id', user.id)
            .select('id')
            .single();
          if (error) throw error;
        }
        if (updates.career !== undefined) {
          await careerService.saveCareerProfile(updates.career, updates.skills ?? userProfile.skills);
        }
      }

      setUserProfile(prev => ({ ...prev, ...updates }));
      if (!silent) showToast('Profile updated successfully!');
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to save profile changes.', 'error');
      return false;
    }
  }, [showToast, userProfile.skills]);

  const markNotificationRead = useCallback(async (id: string) => {
    const { error } = await supabase.rpc('mark_notifications_read', { p_notification_ids: [id] });
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  }, [showToast]);

  const clearNotifications = useCallback(async () => {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) {
      showToast(userError.message, 'error');
      return;
    }
    if (!user) return;
    const { error } = await supabase.from('notifications').delete().eq('recipient_id', user.id);
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    setNotifications([]);
  }, [showToast]);

  const value: AppContextValue = {
    isAuthenticated,
    authReady,
    isCollegeAdmin,
    login,
    logout,
    showToast,
    toast,
    joinedClubs,
    rsvpdEvents,
    interestedEvents,
    collegePosts,
    clubPosts,
    homePosts,
    projects,
    comments,
    likedPosts,
    connections,
    notifications,
    userProfile,
    joinClub,
    leaveClub,
    rsvpEvent,
    cancelRsvp,
    markInterested,
    removeInterested,
    addCollegePost,
    addClubPost,
    addHomePost,
    likePost,
    unlikePost,
    addComment,
    addProject,
    setConnectionStatus,
    getClubMemberCount,
    updateUserProfile,
    markNotificationRead,
    clearNotifications,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
