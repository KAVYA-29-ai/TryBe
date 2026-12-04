import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useApp } from '../context/AppContext';
import type { Club, College } from '../data/types';
import { clubService, mapClubRow } from '../services/clubService';
import { collegeService } from '../services/collegeService';
import { Modal } from '../components/Modal';
import { EventsTab } from '../components/college/EventsTab';

// CollegeExplore handles /college/:collegeId
// — Primary college shows: Feed, Clubs, Events, About, Discussions
// — Other colleges show:   About, Clubs, Events  (no Feed, no Discussions, no Create Post)

type PrimaryTab = 'Feed' | 'Clubs' | 'Events' | 'About' | 'Discussions';
type OtherTab = 'About' | 'Clubs' | 'Events';

export default function CollegeExplore() {
  const { collegeId } = useParams<{ collegeId: string }>();
  const navigate = useNavigate();
  const { userProfile } = useApp();
  const [college, setCollege] = useState<College | null>(null);
  const [canEditCollege, setCanEditCollege] = useState(false);
  const [isLoadingCollege, setIsLoadingCollege] = useState(true);
  const [collegeError, setCollegeError] = useState('');

  useEffect(() => {
    let active = true;
    setIsLoadingCollege(true);
    setCollege(null);
    setCollegeError('');
    setCanEditCollege(false);
    if (!collegeId) {
      setCollegeError('College not found.');
      setIsLoadingCollege(false);
      return;
    }

    Promise.all([
      collegeService.getCollegeById(collegeId, userProfile.collegeId),
      collegeService.getMyRole(collegeId),
    ]).then(([loadedCollege, role]) => {
      if (!active) return;
      setCollege(loadedCollege);
      setCanEditCollege(role === 'admin');
    }).catch(error => {
      if (active) setCollegeError(error instanceof Error ? error.message : 'Unable to load this college.');
    }).finally(() => {
      if (active) setIsLoadingCollege(false);
    });

    return () => {
      active = false;
    };
  }, [collegeId, userProfile.collegeId]);

  if (isLoadingCollege) {
    return <div className="flex-1 py-xl text-center text-on-surface-variant">Loading college...</div>;
  }

  if (!college) {
    return (
      <div className="flex-1 flex items-center justify-center flex-col gap-md text-on-surface-variant p-xl">
        <span className="material-symbols-outlined text-5xl">domain_disabled</span>
        <h2 className="font-headline-md text-on-surface">College not found</h2>
        <p className="font-body-md">{collegeError || `The college "${collegeId}" does not exist.`}</p>
        <button
          onClick={() => navigate('/college')}
          className="mt-md px-lg py-sm bg-primary text-on-primary rounded-lg font-label-md hover:opacity-90 transition-colors"
        >
          Back to My College
        </button>
      </div>
    );
  }

  const isPrimary = college.isPrimary;

  // If it's the primary college, redirect to /college (the full dashboard)
  // We allow the page to render for direct URL access but note it's the primary
  if (isPrimary) {
    return <PrimaryCollegeDashboard college={college} canEditCollege={canEditCollege} onCollegeUpdated={setCollege} />;
  }

  return <OtherCollegePage college={college} canEditCollege={canEditCollege} onCollegeUpdated={setCollege} />;
}

// ── Primary College (same college as user's) ───────────────────────

function PrimaryCollegeDashboard({ college, canEditCollege, onCollegeUpdated }: { college: College; canEditCollege: boolean; onCollegeUpdated: (college: College) => void }) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<PrimaryTab>('About');
  const tabs: PrimaryTab[] = ['Feed', 'Clubs', 'Events', 'About', 'Discussions'];

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-background">
      <CollegeHeader
        college={college}
        canEditCollege={canEditCollege}
        onCollegeUpdated={onCollegeUpdated}
        isPrimary
        onBack={() => navigate('/college')}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as PrimaryTab)}
      />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[1200px] mx-auto w-full px-margin-mobile md:px-margin-desktop py-xl">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {activeTab === 'About' && <CollegeAboutSection college={college} />}
              {activeTab === 'Clubs' && <CollegeClubsSection collegeId={college.id} />}
              {activeTab === 'Events' && <CollegeEventsSection collegeId={college.id} />}
              {(activeTab === 'Feed' || activeTab === 'Discussions') && (
                <div className="text-center py-16 text-on-surface-variant">
                  <span className="material-symbols-outlined text-4xl mb-4 block">
                    {activeTab === 'Feed' ? 'dynamic_feed' : 'forum'}
                  </span>
                  <p className="font-body-md">
                    {activeTab === 'Feed'
                      ? 'Visit your My College page to access the full feed.'
                      : 'Visit your My College page to join discussions.'}
                  </p>
                  <button
                    onClick={() => navigate('/college')}
                    className="mt-4 px-lg py-sm bg-primary text-on-primary rounded-lg font-label-md hover:opacity-90 transition-colors"
                  >
                    Go to My College
                  </button>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

// ── Other College ──────────────────────────────────────────────

function OtherCollegePage({ college, canEditCollege, onCollegeUpdated }: { college: College; canEditCollege: boolean; onCollegeUpdated: (college: College) => void }) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<OtherTab>('About');
  const tabs: OtherTab[] = ['About', 'Clubs', 'Events'];

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-background">
      <CollegeHeader
        college={college}
        canEditCollege={canEditCollege}
        onCollegeUpdated={onCollegeUpdated}
        isPrimary={false}
        onBack={() => navigate('/college')}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as OtherTab)}
      />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[1200px] mx-auto w-full px-margin-mobile md:px-margin-desktop py-xl">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {activeTab === 'About' && <CollegeAboutSection college={college} />}
              {activeTab === 'Clubs' && <CollegeClubsSection collegeId={college.id} />}
              {activeTab === 'Events' && <CollegeEventsSection collegeId={college.id} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

// ── Shared header ──────────────────────────────────────────────

interface CollegeHeaderProps {
  college: College;
  canEditCollege: boolean;
  onCollegeUpdated: (college: College) => void;
  isPrimary: boolean;
  onBack: () => void;
  tabs: string[];
  activeTab: string;
  onTabChange: (tab: string) => void;
}

function CollegeHeader({ college, isPrimary, canEditCollege, onCollegeUpdated, onBack, tabs, activeTab, onTabChange }: CollegeHeaderProps) {
  const [isEditing, setIsEditing] = useState(false);
  return (
    <div className="w-full bg-surface-container border-b border-outline-variant relative overflow-hidden shrink-0">
      <div className="absolute inset-0 opacity-20 bg-gradient-to-r from-primary-container to-transparent pointer-events-none" />
      <div className="max-w-[1200px] mx-auto px-margin-mobile md:px-margin-desktop py-xl relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-lg">
        <div className="flex items-center gap-lg">
          <button
            onClick={onBack}
            className="w-10 h-10 rounded-lg border border-outline-variant bg-surface flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high transition-colors shrink-0"
            aria-label="Back"
          >
            <span className="material-symbols-outlined">arrow_back</span>
          </button>
          <div className="w-16 h-16 rounded-xl bg-surface border border-outline flex items-center justify-center p-sm shadow-lg">
            <span className="material-symbols-outlined text-3xl text-primary">{college.icon}</span>
          </div>
          <div className="flex flex-col gap-xs">
            <div className="flex items-center gap-sm">
              <h1 className="font-headline-lg text-on-surface">{college.name}</h1>
              {isPrimary && (
                <span className="px-sm py-base bg-secondary-container text-on-secondary-container rounded-full font-label-sm text-label-sm flex items-center gap-base border border-on-secondary-fixed-variant">
                  <span className="material-symbols-outlined text-[14px]" style={{ fontVariationSettings: '"FILL" 1' }}>
                    verified
                  </span>
                  Primary
                </span>
              )}
            </div>
            <p className="font-body-md text-on-surface-variant">
              {college.location} • {college.students} Students
            </p>
          </div>
        </div>
        {canEditCollege && (
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="rounded-lg border border-outline-variant bg-surface px-md py-sm font-label-md text-on-surface hover:border-primary hover:text-primary flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">edit</span>
            Edit college
          </button>
        )}
      </div>

      <div className="max-w-[1200px] mx-auto px-margin-mobile md:px-margin-desktop">
        <div className="flex items-center gap-lg overflow-x-auto hide-scrollbar">
          {tabs.map((tab) => (
            <button
              key={tab}
              onClick={() => onTabChange(tab)}
              className={`pb-sm font-label-md text-label-md relative transition-colors whitespace-nowrap ${
                activeTab === tab
                  ? 'text-primary border-b-2 border-primary'
                  : 'text-on-surface-variant hover:text-on-surface border-b-2 border-transparent'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>
      <CollegeEditor
        college={college}
        isOpen={isEditing}
        onClose={() => setIsEditing(false)}
        onSaved={onCollegeUpdated}
      />
    </div>
  );
}

function CollegeEditor({
  college,
  isOpen,
  onClose,
  onSaved,
}: {
  college: College;
  isOpen: boolean;
  onClose: () => void;
  onSaved: (college: College) => void;
}) {
  const [name, setName] = useState(college.name);
  const [description, setDescription] = useState(college.about);
  const [city, setCity] = useState(college.city);
  const [state, setState] = useState(college.state);
  const [website, setWebsite] = useState(college.website || '');
  const [establishedYear, setEstablishedYear] = useState(college.establishedYear?.toString() || '');
  const [imageUrl, setImageUrl] = useState(college.image === '/logo.png' ? '' : college.image);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setName(college.name);
    setDescription(college.about);
    setCity(college.city);
    setState(college.state);
    setWebsite(college.website || '');
    setEstablishedYear(college.establishedYear?.toString() || '');
    setImageUrl(college.image === '/logo.png' ? '' : college.image);
    setError('');
  }, [college, isOpen]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const year = establishedYear ? Number(establishedYear) : null;
    if (year !== null && (!Number.isInteger(year) || year < 1000 || year > new Date().getFullYear() + 10)) {
      setError('Enter a valid establishment year.');
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      const updated = await collegeService.updateCollege(college.id, {
        name: name.trim(),
        description: description.trim() || null,
        location_city: city.trim() || null,
        location_state: state.trim() || null,
        website: website.trim() || null,
        established_year: year,
        image_url: imageUrl.trim() || null,
        cover_image_url: imageUrl.trim() || null,
      }, college.isPrimary ? college.id : undefined);
      onSaved(updated);
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to update college details.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Edit ${college.name}`} subtitle="Update the public details shown to students." size="lg" icon="edit">
      <form onSubmit={save} className="w-full flex flex-col gap-md">
        {error && <p role="alert" className="rounded-lg bg-error-container/30 p-md text-error">{error}</p>}
        <label className="font-label-sm text-on-surface">
          College name
          <input className="mt-xs w-full rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface" value={name} onChange={event => setName(event.target.value)} required minLength={2} maxLength={150} />
        </label>
        <label className="font-label-sm text-on-surface">
          Description
          <textarea className="mt-xs w-full min-h-24 rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface" value={description} onChange={event => setDescription(event.target.value)} maxLength={5000} />
        </label>
        <div className="grid gap-md sm:grid-cols-2">
          <label className="font-label-sm text-on-surface">City<input className="mt-xs w-full rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface" value={city} onChange={event => setCity(event.target.value)} maxLength={100} /></label>
          <label className="font-label-sm text-on-surface">State<input className="mt-xs w-full rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface" value={state} onChange={event => setState(event.target.value)} maxLength={100} /></label>
          <label className="font-label-sm text-on-surface">Website<input className="mt-xs w-full rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface" type="url" value={website} onChange={event => setWebsite(event.target.value)} /></label>
          <label className="font-label-sm text-on-surface">Established year<input className="mt-xs w-full rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface" type="number" min={1000} max={new Date().getFullYear() + 10} value={establishedYear} onChange={event => setEstablishedYear(event.target.value)} /></label>
        </div>
        <label className="font-label-sm text-on-surface">
          Cover image URL
          <input className="mt-xs w-full rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface" type="url" value={imageUrl} onChange={event => setImageUrl(event.target.value)} />
        </label>
        <button type="submit" disabled={isSaving} className="self-start rounded-lg bg-primary px-lg py-sm font-label-md text-on-primary disabled:opacity-60">
          {isSaving ? 'Saving...' : 'Save college'}
        </button>
      </form>
    </Modal>
  );
}

// ── About section ──────────────────────────────────────────────

function CollegeAboutSection({ college }: { college: College }) {
  return (
    <div className="flex flex-col gap-lg max-w-[700px]">
      <div className="bg-surface rounded-xl border border-outline-variant p-lg flex flex-col gap-md">
        <h2 className="font-headline-md text-headline-md text-on-surface">About {college.name}</h2>
        <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed">{college.about}</p>
        <div className="flex flex-wrap gap-md mt-sm">
          <div className="flex flex-col items-center px-lg py-sm bg-surface-container-low rounded-lg border border-outline-variant">
            <span className="font-headline-md text-primary">{college.students}</span>
            <span className="font-label-sm text-on-surface-variant">Students</span>
          </div>
          <div className="flex flex-col items-center px-lg py-sm bg-surface-container-low rounded-lg border border-outline-variant">
            <span className="font-headline-md text-primary">{college.activeClubs}</span>
            <span className="font-label-sm text-on-surface-variant">Active Clubs</span>
          </div>
        </div>
      </div>

      {college.facilities.length > 0 && (
        <div className="bg-surface rounded-xl border border-outline-variant p-lg">
          <h3 className="font-headline-sm text-on-surface mb-md">Campus Facilities</h3>
          <div className="flex flex-wrap gap-sm">
            {college.facilities.map(f => (
              <span
                key={f}
                className="px-md py-xs bg-surface-container-high text-on-surface font-label-sm rounded-lg border border-outline-variant"
              >
                {f}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Clubs section ──────────────────────────────────────────────

function CollegeClubsSection({ collegeId }: { collegeId: string }) {
  const { joinedClubs, joinClub, leaveClub, getClubMemberCount, showToast } = useApp();
  const [clubs, setClubs] = useState<Club[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    let active = true;
    clubService.getClubs({ collegeId })
      .then(rows => {
        if (active) setClubs(rows.map(mapClubRow));
      })
      .catch(error => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Unable to load clubs.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [collegeId]);

  const filtered = clubs.filter(c =>
    normalize(c.title + c.description + c.category).includes(normalize(search))
  );

  function normalize(s: string) {
    return s.trim().toLowerCase();
  }

  const toggleClub = async (clubId: string, isJoined: boolean) => {
    await (isJoined ? leaveClub(clubId) : joinClub(clubId));
    try {
      const rows = await clubService.getClubs({ collegeId });
      setClubs(rows.map(mapClubRow));
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to refresh clubs.', 'error');
    }
  };

  if (isLoading) {
    return <div className="text-center py-16 text-on-surface-variant">Loading clubs...</div>;
  }

  if (loadError) {
    return <div className="text-center py-16 text-error">{loadError}</div>;
  }

  if (clubs.length === 0) {
    return (
      <div className="text-center py-16 text-on-surface-variant">
        <span className="material-symbols-outlined text-4xl mb-4 block">group_off</span>
        <p className="font-body-md">No clubs found for this college yet.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-lg">
      <div className="relative max-w-[400px]">
        <span className="material-symbols-outlined absolute left-md top-1/2 -translate-y-1/2 text-on-surface-variant">
          search
        </span>
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search clubs..."
          className="w-full bg-surface-container-low border border-outline-variant rounded-lg py-sm pl-12 pr-md font-body-sm text-on-surface focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-10 text-on-surface-variant">
          <p className="font-body-md">No clubs match &ldquo;{search}&rdquo;</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
          {filtered.map(club => {
            const joined = joinedClubs.has(club.id);
            const count = getClubMemberCount(club.id, club.members);
            return (
              <div
                key={club.id}
                className="bg-surface rounded-xl border border-outline-variant p-md flex flex-col gap-md hover:border-primary-container transition-colors group"
              >
                <div className="flex items-start justify-between">
                  <div className="w-12 h-12 rounded-lg bg-surface-container-high border border-outline-variant flex items-center justify-center">
                    <span className="material-symbols-outlined text-primary">{club.icon}</span>
                  </div>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    {count.toLocaleString()} Members
                  </span>
                </div>
                <div className="flex flex-col gap-xs flex-1">
                  <h3 className="font-label-md text-label-md text-on-surface group-hover:text-primary transition-colors">
                    {club.title}
                  </h3>
                  <p className="font-body-sm text-body-sm text-on-surface-variant line-clamp-2">
                    {club.description}
                  </p>
                </div>
                <button
                  onClick={() => void toggleClub(club.id, joined)}
                  className={`w-full py-base rounded-lg font-label-sm text-label-sm transition-all ${
                    joined
                      ? 'bg-surface-container-high border border-outline-variant text-on-surface hover:bg-error-container hover:text-on-error-container'
                      : 'bg-surface-variant text-on-surface border border-outline-variant hover:bg-primary hover:text-on-primary hover:border-primary'
                  }`}
                >
                  {joined ? 'Joined ✓' : 'Join Club'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Events section ─────────────────────────────────────────────

function CollegeEventsSection({ collegeId }: { collegeId: string }) {
  return <EventsTab collegeId={collegeId} />;
}
