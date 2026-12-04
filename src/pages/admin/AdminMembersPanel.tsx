import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useApp } from '../../context/AppContext';

type CollegeRole = 'student' | 'alumni' | 'faculty' | 'admin' | 'moderator';

type CollegeMember = {
  user_id: string;
  role: CollegeRole;
  joined_at: string;
  profile: {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  } | null;
};

const roles: CollegeRole[] = ['student', 'alumni', 'faculty', 'moderator', 'admin'];

export default function AdminMembersPanel({ collegeId }: { collegeId: string }) {
  const { showToast } = useApp();
  const [members, setMembers] = useState<CollegeMember[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [busyUserId, setBusyUserId] = useState('');
  const [currentUserId, setCurrentUserId] = useState('');
  const [currentRole, setCurrentRole] = useState<CollegeRole | null>(null);
  const [error, setError] = useState('');

  const loadMembers = useCallback(async () => {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error('Your session has expired. Please sign in again.');

    const [membersResult, currentMembershipResult] = await Promise.all([
      supabase
        .from('college_members')
        .select('user_id, role, joined_at, profile:profiles!college_members_user_id_fkey(id, username, display_name, avatar_url)')
        .eq('college_id', collegeId)
        .order('joined_at', { ascending: false }),
      supabase
        .from('college_members')
        .select('role')
        .eq('college_id', collegeId)
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);
    if (membersResult.error) throw membersResult.error;
    if (currentMembershipResult.error) throw currentMembershipResult.error;

    const role = roles.find(option => option === currentMembershipResult.data?.role) || null;
    return {
      members: (membersResult.data || []) as unknown as CollegeMember[],
      currentUserId: user.id,
      currentRole: role,
    };
  }, [collegeId]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setError('');
    setMembers([]);
    setCurrentUserId('');
    setCurrentRole(null);
    void loadMembers()
      .then(result => {
        if (!active) return;
        setMembers(result.members);
        setCurrentUserId(result.currentUserId);
        setCurrentRole(result.currentRole);
      })
      .catch(loadError => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load members.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadMembers]);

  const visibleMembers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return members.filter(member => {
      const profile = member.profile;
      return !query || `${profile?.display_name || ''} ${profile?.username || ''} ${member.role}`.toLowerCase().includes(query);
    });
  }, [members, search]);

  const canAssignAdmin = currentRole === 'admin';

  const updateRole = async (member: CollegeMember, role: CollegeRole) => {
    if (member.role === role) return;
    if ((role === 'admin' || member.role === 'admin') && !canAssignAdmin) {
      setError('Only a college admin can assign or remove admin privileges.');
      return;
    }

    const name = member.profile?.display_name || member.profile?.username || 'this member';
    const confirmation = role === 'admin'
      ? `Make ${name} an admin of this college? Admins can manage members and college content.`
      : member.role === 'admin'
        ? `Remove admin privileges from ${name}?`
        : null;
    if (confirmation && !window.confirm(confirmation)) return;

    setBusyUserId(member.user_id);
    setError('');
    try {
      const { error: updateError } = await supabase.rpc('admin_update_college_member_role', {
        p_college_id: collegeId,
        p_user_id: member.user_id,
        p_role: role,
      });
      if (updateError) throw updateError;
      setMembers(current => current.map(item => item.user_id === member.user_id ? { ...item, role } : item));
      if (member.user_id === currentUserId) setCurrentRole(role);
      showToast(`${name}'s role is now ${role}.`);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Unable to update member role.');
    } finally {
      setBusyUserId('');
    }
  };

  const removeMember = async (member: CollegeMember) => {
    const name = member.profile?.display_name || member.profile?.username || 'this member';
    if (member.role === 'admin' && !canAssignAdmin) {
      setError('Only a college admin can remove another admin.');
      return;
    }
    if (!window.confirm(`Remove ${name} from this college?`)) return;

    setBusyUserId(member.user_id);
    setError('');
    try {
      const { error: removeError } = await supabase.rpc('admin_remove_college_member', {
        p_college_id: collegeId,
        p_user_id: member.user_id,
      });
      if (removeError) throw removeError;
      setMembers(current => current.filter(item => item.user_id !== member.user_id));
      if (member.user_id === currentUserId) setCurrentRole(null);
      showToast(`${name} was removed from this college.`);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Unable to remove member.');
    } finally {
      setBusyUserId('');
    }
  };

  return (
    <section className="rounded-xl border border-outline-variant bg-surface overflow-hidden">
      <header className="p-lg border-b border-outline-variant flex flex-col sm:flex-row sm:items-center gap-md">
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-sm">
            <h2 className="font-headline-md text-on-surface">College members</h2>
            <span className="rounded-full bg-primary-container px-sm py-xs font-label-sm text-on-primary-container">
              {members.length.toLocaleString()}
            </span>
          </div>
          <p className="font-body-sm text-on-surface-variant mt-xs">
            {canAssignAdmin
              ? 'Assign roles and choose trusted members to administer this campus.'
              : 'Manage member roles. Admin privileges can only be assigned by a college admin.'}
          </p>
        </div>
        <input
          value={search}
          onChange={event => setSearch(event.target.value)}
          placeholder="Search members..."
          className="rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface"
        />
      </header>
      {error && <p role="alert" className="m-lg rounded-lg bg-error-container/30 p-md text-on-error-container">{error}</p>}
      {!isLoading && currentRole === null && (
        <p role="alert" className="m-lg rounded-lg border border-error/40 bg-error-container/30 p-md text-on-error-container">
          You do not have a membership in this college, so member controls are unavailable.
        </p>
      )}
      {isLoading ? (
        <p className="p-lg text-on-surface-variant">Loading members...</p>
      ) : visibleMembers.length === 0 ? (
        <p className="p-lg text-on-surface-variant">{search ? 'No members match your search.' : 'No members have joined this college yet.'}</p>
      ) : (
        <div className="divide-y divide-outline-variant">
          {visibleMembers.map(member => {
            const profile = member.profile;
            const name = profile?.display_name || profile?.username || 'Unknown member';
            return (
              <article key={member.user_id} className="p-md flex flex-col lg:flex-row lg:items-center gap-md transition-colors hover:bg-surface-container-low/70">
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} alt="" className="w-11 h-11 rounded-full object-cover" />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-primary-container text-on-primary-container flex items-center justify-center font-label-md">
                    {name.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <h3 className="font-label-md text-on-surface truncate">{name}</h3>
                  <p className="font-body-sm text-on-surface-variant">
                    @{profile?.username || 'unknown'} · Joined {new Date(member.joined_at).toLocaleDateString()}
                  </p>
                </div>
                <Link
                  to={`/messages?userId=${encodeURIComponent(member.user_id)}`}
                  className="rounded-lg border border-outline-variant px-md py-sm text-center text-on-surface transition-colors hover:border-primary hover:text-primary"
                >
                  Message
                </Link>
                {canAssignAdmin || member.role !== 'admin' ? (
                  <select
                    aria-label={`Role for ${name}`}
                    value={member.role}
                    disabled={busyUserId === member.user_id || currentRole === null}
                    onChange={event => {
                      const role = roles.find(option => option === event.target.value);
                      if (role) void updateRole(member, role);
                    }}
                    className="rounded-lg border border-outline-variant bg-surface px-md py-sm capitalize text-on-surface disabled:opacity-50"
                  >
                    {(canAssignAdmin ? roles : roles.filter(role => role !== 'admin')).map(role => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </select>
                ) : (
                  <span className="rounded-full border border-primary/20 bg-primary/10 px-md py-sm font-label-sm capitalize text-primary">
                    Admin
                  </span>
                )}
                {(canAssignAdmin || member.role !== 'admin') && (
                  <button
                    type="button"
                    disabled={busyUserId === member.user_id || currentRole === null}
                    onClick={() => void removeMember(member)}
                    className="rounded-lg border border-outline-variant px-md py-sm text-error transition-colors hover:border-error disabled:opacity-50"
                  >
                    Remove
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
