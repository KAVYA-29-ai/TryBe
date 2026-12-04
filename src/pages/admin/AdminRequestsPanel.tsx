import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useApp } from '../../context/AppContext';

type ConnectionRequest = {
  id: string;
  created_at: string;
  requester: {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  } | null;
};

export default function AdminRequestsPanel() {
  const { notifications, markNotificationRead, setConnectionStatus } = useApp();
  const [requests, setRequests] = useState<ConnectionRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyRequestId, setBusyRequestId] = useState('');
  const [error, setError] = useState('');

  const loadRequests = useCallback(async () => {
    setError('');
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error('Please sign in to view requests.');

    const { data, error: requestsError } = await supabase
      .from('connections')
      .select('id, created_at, requester:profiles!connections_requester_id_fkey(id, username, display_name, avatar_url)')
      .eq('recipient_id', user.id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (requestsError) throw requestsError;
    setRequests((data || []) as unknown as ConnectionRequest[]);
  }, []);

  useEffect(() => {
    let active = true;
    void loadRequests()
      .catch(loadError => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load requests.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadRequests]);

  const respond = async (request: ConnectionRequest, action: 'accept' | 'reject') => {
    setBusyRequestId(request.id);
    setError('');
    try {
      const { error: actionError } = await supabase.rpc(
        action === 'accept' ? 'accept_connection_request' : 'reject_connection_request',
        { p_connection_id: request.id }
      );
      if (actionError) throw actionError;
      if (request.requester) {
        await setConnectionStatus(request.requester.id, action === 'accept' ? 'connected' : 'none');
      }
      const notification = notifications.find(item => item.entityId === request.id);
      if (notification) await markNotificationRead(notification.id);
      setRequests(current => current.filter(item => item.id !== request.id));
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : `Unable to ${action} request.`);
    } finally {
      setBusyRequestId('');
    }
  };

  return (
    <section className="rounded-xl border border-outline-variant bg-surface overflow-hidden">
      <header className="p-lg border-b border-outline-variant">
        <h2 className="font-headline-md text-on-surface">Connection requests</h2>
        <p className="font-body-sm text-on-surface-variant mt-xs">
          Review incoming requests, connect, or message the person first.
        </p>
      </header>
      {error && <p role="alert" className="m-lg rounded-lg bg-error-container/30 p-md text-on-error-container">{error}</p>}
      {isLoading ? (
        <p className="p-lg text-on-surface-variant">Loading requests...</p>
      ) : requests.length === 0 ? (
        <div className="p-xl text-center text-on-surface-variant">
          <span className="material-symbols-outlined text-4xl">mark_email_read</span>
          <p className="mt-sm">You have no pending connection requests.</p>
        </div>
      ) : (
        <div className="divide-y divide-outline-variant">
          {requests.map(request => {
            const person = request.requester;
            if (!person) return null;
            const name = person.display_name || person.username;
            return (
              <article key={request.id} className="p-lg flex flex-col sm:flex-row sm:items-center gap-md">
                {person.avatar_url ? (
                  <img src={person.avatar_url} alt="" className="w-12 h-12 rounded-full object-cover" />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-primary-container text-on-primary-container flex items-center justify-center font-label-md">
                    {name.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <h3 className="font-label-lg text-on-surface">{name}</h3>
                  <p className="font-body-sm text-on-surface-variant">
                    @{person.username} · {new Date(request.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex flex-wrap gap-sm">
                  <Link
                    to={`/messages?userId=${encodeURIComponent(person.id)}`}
                    className="rounded-lg border border-outline-variant px-md py-sm text-on-surface hover:border-primary"
                  >
                    Message
                  </Link>
                  <button
                    type="button"
                    disabled={busyRequestId === request.id}
                    onClick={() => void respond(request, 'reject')}
                    className="rounded-lg border border-outline-variant px-md py-sm text-on-surface hover:border-error hover:text-error disabled:opacity-50"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={busyRequestId === request.id}
                    onClick={() => void respond(request, 'accept')}
                    className="rounded-lg bg-primary px-md py-sm text-on-primary disabled:opacity-50"
                  >
                    Accept
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
