import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useApp } from '../context/AppContext';
import AdminMembersPanel from './admin/AdminMembersPanel';
import AdminRequestsPanel from './admin/AdminRequestsPanel';

type AdminCollege = {
  id: string;
  name: string;
  location_city: string | null;
  location_state: string | null;
};

type AdminClub = {
  id: string;
  name: string;
  category: string | null;
  member_count: number;
  join_policy: string;
};

type AdminTab = 'Overview' | 'Connections' | 'Members' | 'Manage';
const adminTabs: AdminTab[] = ['Overview', 'Connections', 'Members', 'Manage'];

const fieldClassName =
  'w-full rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none';

function getAdminActionError(error: unknown, fallback: string) {
  if (error && typeof error === 'object') {
    const details = error as { code?: unknown; message?: unknown };
    if (
      details.code === 'PGRST202' ||
      (typeof details.message === 'string' && details.message.includes('Could not find the function'))
    ) {
      return 'Supabase admin setup is missing. Run supabase/migrations/021_admin_management.sql in the Supabase SQL Editor, then retry.';
    }
    if (typeof details.message === 'string') return details.message;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function AdminDashboard() {
  const { showToast } = useApp();
  const [activeTab, setActiveTab] = useState<AdminTab>('Overview');
  const [colleges, setColleges] = useState<AdminCollege[]>([]);
  const [canCreateCollege, setCanCreateCollege] = useState(false);
  const [selectedCollegeId, setSelectedCollegeId] = useState('');
  const [clubs, setClubs] = useState<AdminClub[]>([]);
  const [memberCount, setMemberCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingCollege, setIsSavingCollege] = useState(false);
  const [isSavingClub, setIsSavingClub] = useState(false);
  const [error, setError] = useState('');
  const [collegeName, setCollegeName] = useState('');
  const [collegeShortName, setCollegeShortName] = useState('');
  const [collegeCity, setCollegeCity] = useState('');
  const [collegeState, setCollegeState] = useState('');
  const [collegeDescription, setCollegeDescription] = useState('');
  const [clubName, setClubName] = useState('');
  const [clubCategory, setClubCategory] = useState('');
  const [clubDescription, setClubDescription] = useState('');
  const [clubJoinPolicy, setClubJoinPolicy] = useState<'open' | 'approval' | 'invite'>('open');

  useEffect(() => {
    let active = true;

    const loadAdminColleges = async () => {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) throw new Error('Your session has expired. Please sign in again.');

        const [collegesResult, membershipsResult] = await Promise.all([
          supabase.from('colleges').select('id, name, location_city, location_state').order('name'),
          supabase.from('college_members').select('college_id, role').eq('user_id', user.id),
        ]);
        if (collegesResult.error) throw collegesResult.error;
        if (membershipsResult.error) throw membershipsResult.error;

        const adminCollegeIds = new Set(
          (membershipsResult.data || [])
            .filter(membership => membership.role === 'admin' || membership.role === 'moderator')
            .map(membership => membership.college_id)
        );
        const adminColleges = (collegesResult.data || []).filter(college => adminCollegeIds.has(college.id));
        if (adminColleges.length === 0) throw new Error('No college admin memberships were found for this account.');

        if (!active) return;
        const glaCollege = collegesResult.data?.find(college => college.name === 'GLA University');
        setCanCreateCollege(Boolean(
          glaCollege && membershipsResult.data?.some(
            membership => membership.college_id === glaCollege.id && membership.role === 'admin'
          )
        ));
        setColleges(adminColleges);
        setSelectedCollegeId(current =>
          adminColleges.some(college => college.id === current)
            ? current
            : adminColleges.find(college => college.name === 'GLA University')?.id || adminColleges[0].id
        );
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load admin colleges.');
      }
    };

    void loadAdminColleges().finally(() => {
      if (active) setIsLoading(false);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedCollegeId) return;
    let active = true;
    setIsLoading(true);
    setError('');

    const loadCollegeData = async () => {
      try {
        const [clubsResult, membersResult] = await Promise.all([
          supabase
            .from('clubs')
            .select('id, name, category, member_count, join_policy')
            .eq('college_id', selectedCollegeId)
            .eq('is_active', true)
            .order('name'),
          supabase
            .from('college_members')
            .select('id', { count: 'exact', head: true })
            .eq('college_id', selectedCollegeId),
        ]);
        if (clubsResult.error) throw clubsResult.error;
        if (membersResult.error) throw membersResult.error;

        if (!active) return;
        setClubs((clubsResult.data || []) as AdminClub[]);
        setMemberCount(membersResult.count || 0);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load college data.');
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void loadCollegeData();
    return () => {
      active = false;
    };
  }, [selectedCollegeId]);

  const handleCreateCollege = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setIsSavingCollege(true);

    try {
      const { data: collegeId, error: createError } = await supabase.rpc('admin_create_college', {
        p_name: collegeName.trim(),
        p_short_name: collegeShortName.trim() || null,
        p_location_city: collegeCity.trim() || null,
        p_location_state: collegeState.trim() || null,
        p_description: collegeDescription.trim() || null,
      });
      if (createError) throw createError;

      const { data: college, error: collegeError } = await supabase
        .from('colleges')
        .select('id, name, location_city, location_state')
        .eq('id', collegeId)
        .single();
      if (collegeError) throw collegeError;

      setColleges(current => [...current, college].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedCollegeId(college.id);
      setCollegeName('');
      setCollegeShortName('');
      setCollegeCity('');
      setCollegeState('');
      setCollegeDescription('');
      showToast(`${college.name} was added. You are its college admin.`);
    } catch (createError) {
      const message = getAdminActionError(createError, 'Unable to create the college.');
      setError(message);
      showToast(message, 'error');
    } finally {
      setIsSavingCollege(false);
    }
  };

  const handleCreateClub = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setIsSavingClub(true);

    try {
      const { error: createError } = await supabase.rpc('admin_create_club', {
        p_college_id: selectedCollegeId,
        p_name: clubName.trim(),
        p_category: clubCategory.trim() || null,
        p_description: clubDescription.trim() || null,
        p_join_policy: clubJoinPolicy,
      });
      if (createError) throw createError;

      const { data, error: clubsError } = await supabase
        .from('clubs')
        .select('id, name, category, member_count, join_policy')
        .eq('college_id', selectedCollegeId)
        .eq('is_active', true)
        .order('name');
      if (clubsError) throw clubsError;

      setClubs((data || []) as AdminClub[]);
      setClubName('');
      setClubCategory('');
      setClubDescription('');
      setClubJoinPolicy('open');
      showToast(`${clubName.trim()} was added to ${colleges.find(college => college.id === selectedCollegeId)?.name}.`);
    } catch (createError) {
      const message = getAdminActionError(createError, 'Unable to create the club.');
      setError(message);
      showToast(message, 'error');
    } finally {
      setIsSavingClub(false);
    }
  };

  const selectedCollege = colleges.find(college => college.id === selectedCollegeId);
  const clubMemberCount = clubs.reduce((total, club) => total + club.member_count, 0);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-[1200px] mx-auto px-margin-mobile md:px-margin-desktop py-xl">
        <header className="relative isolate mb-xl overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/10 via-surface-container-high to-surface p-xl shadow-sm">
          <div className="absolute -right-10 -top-16 -z-10 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
          <div className="flex flex-col gap-lg sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="inline-flex items-center gap-xs rounded-full border border-primary/20 bg-surface/70 px-sm py-xs font-label-sm uppercase tracking-widest text-primary">
                <span className="material-symbols-outlined text-base">admin_panel_settings</span>
                College administration
              </span>
              <h1 className="mt-md font-headline-xl text-on-background">Admin dashboard</h1>
              <p className="mt-sm max-w-2xl font-body-md text-on-surface-variant">
                Manage your campus community, review member roles, and grow clubs with clear administrative controls.
              </p>
            </div>
            {selectedCollege && (
              <div className="min-w-52 rounded-xl border border-outline-variant bg-surface/80 p-md backdrop-blur">
                <p className="font-label-sm uppercase tracking-wider text-on-surface-variant">Managing campus</p>
                <p className="mt-xs font-headline-sm text-on-surface">{selectedCollege.name}</p>
                <p className="mt-xs font-body-sm text-on-surface-variant">
                  {[selectedCollege.location_city, selectedCollege.location_state].filter(Boolean).join(', ') || 'Location not set'}
                </p>
              </div>
            )}
          </div>
        </header>

        {error && (
          <div className="mb-lg rounded-lg border border-error/40 bg-error-container/30 p-md text-on-error-container">
            {error}
          </div>
        )}

        {isLoading && colleges.length === 0 ? (
          <p className="py-xl text-center text-on-surface-variant">Loading admin data...</p>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-md mb-lg">
              <div className="flex flex-wrap gap-xs rounded-xl border border-outline-variant bg-surface-container-low p-xs" aria-label="Admin dashboard sections">
                {adminTabs.map(tab => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    aria-pressed={activeTab === tab}
                    className={`rounded-lg px-md py-sm font-label-md transition-colors ${
                      activeTab === tab
                        ? 'bg-surface text-primary shadow-sm'
                        : 'text-on-surface-variant hover:bg-surface/70 hover:text-on-surface'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <label className="font-label-md text-on-surface">
                Managing
                <select
                  className={`${fieldClassName} mt-xs min-w-56`}
                  value={selectedCollegeId}
                  onChange={event => setSelectedCollegeId(event.target.value)}
                  aria-label="Select a college to manage"
                >
                  {colleges.map(college => <option key={college.id} value={college.id}>{college.name}</option>)}
                </select>
              </label>
            </div>

            {activeTab === 'Manage' && (
            <section className={`grid grid-cols-1 ${canCreateCollege ? 'xl:grid-cols-2' : ''} gap-lg mb-xl`}>
              {canCreateCollege && (
                <form onSubmit={handleCreateCollege} className="rounded-xl border border-outline-variant bg-surface p-lg space-y-md">
                <div>
                  <h2 className="font-headline-md text-on-surface">Add a college</h2>
                  <p className="font-body-sm text-on-surface-variant mt-xs">
                    The new college will be added to the student directory, and you will be its admin.
                  </p>
                </div>
                <label className="block font-label-md text-on-surface">
                  College name *
                  <input
                    className={`${fieldClassName} mt-xs`}
                    value={collegeName}
                    onChange={event => setCollegeName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={150}
                    placeholder="e.g. Example University"
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
                  <label className="block font-label-md text-on-surface">
                    Short name
                    <input className={`${fieldClassName} mt-xs`} value={collegeShortName} onChange={event => setCollegeShortName(event.target.value)} maxLength={30} />
                  </label>
                  <label className="block font-label-md text-on-surface">
                    City
                    <input className={`${fieldClassName} mt-xs`} value={collegeCity} onChange={event => setCollegeCity(event.target.value)} maxLength={100} />
                  </label>
                  <label className="block font-label-md text-on-surface">
                    State
                    <input className={`${fieldClassName} mt-xs`} value={collegeState} onChange={event => setCollegeState(event.target.value)} maxLength={100} />
                  </label>
                </div>
                <label className="block font-label-md text-on-surface">
                  Description
                  <textarea
                    className={`${fieldClassName} mt-xs min-h-20 resize-y`}
                    value={collegeDescription}
                    onChange={event => setCollegeDescription(event.target.value)}
                    maxLength={1000}
                  />
                </label>
                <button
                  type="submit"
                  disabled={isSavingCollege}
                  className="rounded-lg bg-primary px-lg py-sm font-label-md text-on-primary disabled:opacity-60"
                >
                  {isSavingCollege ? 'Adding college...' : 'Add college'}
                </button>
                </form>
              )}

              <form onSubmit={handleCreateClub} className="rounded-xl border border-outline-variant bg-surface p-lg space-y-md">
                <div>
                  <h2 className="font-headline-md text-on-surface">Add a club</h2>
                  <p className="font-body-sm text-on-surface-variant mt-xs">
                    New clubs are visible to students and you will be assigned as their club admin.
                  </p>
                </div>
                <label className="block font-label-md text-on-surface">
                  Club name *
                  <input
                    className={`${fieldClassName} mt-xs`}
                    value={clubName}
                    onChange={event => setClubName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={100}
                    placeholder="e.g. Photography Club"
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
                  <label className="block font-label-md text-on-surface">
                    Category
                    <input className={`${fieldClassName} mt-xs`} value={clubCategory} onChange={event => setClubCategory(event.target.value)} maxLength={80} placeholder="Technology, arts..." />
                  </label>
                  <label className="block font-label-md text-on-surface">
                    Joining policy
                    <select
                      className={`${fieldClassName} mt-xs`}
                      value={clubJoinPolicy}
                      onChange={event => {
                        const policy = event.target.value;
                        if (policy === 'open' || policy === 'approval' || policy === 'invite') {
                          setClubJoinPolicy(policy);
                        }
                      }}
                    >
                      <option value="open">Open to join</option>
                      <option value="approval">Requires approval</option>
                      <option value="invite">Invite only</option>
                    </select>
                  </label>
                </div>
                <label className="block font-label-md text-on-surface">
                  Description
                  <textarea
                    className={`${fieldClassName} mt-xs min-h-20 resize-y`}
                    value={clubDescription}
                    onChange={event => setClubDescription(event.target.value)}
                    maxLength={2000}
                  />
                </label>
                <button
                  type="submit"
                  disabled={isSavingClub || !selectedCollegeId}
                  className="rounded-lg bg-primary px-lg py-sm font-label-md text-on-primary disabled:opacity-60"
                >
                  {isSavingClub ? 'Adding club...' : 'Add club'}
                </button>
              </form>
            </section>
            )}

            {activeTab === 'Connections' && <AdminRequestsPanel />}

            {activeTab === 'Members' && selectedCollege && (
              <AdminMembersPanel collegeId={selectedCollege.id} />
            )}

            {activeTab === 'Overview' && selectedCollege && (
              <>
                <header className="mb-lg">
                  <p className="font-label-sm uppercase tracking-widest text-primary mb-xs">{selectedCollege.name}</p>
                  <h2 className="font-headline-lg text-on-background">Campus overview</h2>
                </header>
                <section className="grid grid-cols-1 sm:grid-cols-3 gap-md mb-xl">
                  {[
                    { label: 'College members', value: memberCount },
                    { label: 'Active clubs', value: clubs.length },
                    { label: 'Club memberships', value: clubMemberCount },
                  ].map(stat => (
                    <article key={stat.label} className="rounded-xl border border-outline-variant bg-surface p-lg">
                      <p className="font-body-sm text-on-surface-variant">{stat.label}</p>
                      <p className="font-headline-xl text-primary mt-sm">{stat.value.toLocaleString()}</p>
                    </article>
                  ))}
                </section>

                <section className="rounded-xl border border-outline-variant bg-surface overflow-hidden">
                  <div className="p-lg border-b border-outline-variant">
                    <h2 className="font-headline-md text-on-surface">{selectedCollege.name} clubs</h2>
                    <p className="font-body-sm text-on-surface-variant mt-xs">
                      Club membership counts are read from Supabase.
                    </p>
                  </div>
                  {isLoading ? (
                    <p className="p-lg text-on-surface-variant">Refreshing club data...</p>
                  ) : clubs.length === 0 ? (
                    <p className="p-lg text-on-surface-variant">No active clubs are registered for this college yet.</p>
                  ) : (
                    <div className="divide-y divide-outline-variant">
                      {clubs.map(club => (
                        <div key={club.id} className="p-lg flex flex-col sm:flex-row sm:items-center gap-md">
                          <div className="flex-1 min-w-0">
                            <h3 className="font-label-lg text-on-surface">{club.name}</h3>
                            <p className="font-body-sm text-on-surface-variant">
                              {club.category || 'General'} · {club.join_policy} membership
                            </p>
                          </div>
                          <span className="font-label-md text-on-surface-variant">
                            {club.member_count.toLocaleString()} members
                          </span>
                          <Link
                            to={`/clubs/${club.id}`}
                            className="px-md py-sm rounded-lg border border-outline-variant text-on-surface hover:border-primary hover:text-primary transition-colors text-center"
                          >
                            Open club
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
