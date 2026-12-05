import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { supabase } from '../lib/supabase';

export default function Notifications() {
    const {
        notifications,
        markNotificationRead,
        setConnectionStatus,
        showToast,
    } = useApp();
    const [busyNotificationId, setBusyNotificationId] = useState('');

    const unread = notifications.filter(
        (notification) => !notification.read
    );

    const respondToConnection = async (notificationId: string, connectionId: string, action: 'accept' | 'reject') => {
        setBusyNotificationId(notificationId);
        try {
            const { error } = await supabase.rpc(
                action === 'accept' ? 'accept_connection_request' : 'reject_connection_request',
                { p_connection_id: connectionId }
            );
            if (error) throw error;
            await markNotificationRead(notificationId);
            const notification = notifications.find(item => item.id === notificationId);
            if (notification?.actorId) {
                await setConnectionStatus(notification.actorId, action === 'accept' ? 'connected' : 'none');
            }
            showToast(action === 'accept' ? 'Connection request accepted.' : 'Connection request rejected.', 'info');
        } catch (actionError) {
            showToast(actionError instanceof Error ? actionError.message : `Unable to ${action} connection request.`, 'error');
        } finally {
            setBusyNotificationId('');
        }
    };

    return (
        <div className="flex-1 min-h-screen bg-background">

            <div className="max-w-[900px] mx-auto px-margin-mobile md:px-margin-desktop py-xl">

                {/* Header */}
                <div className="flex items-center gap-md mb-xl">

                    <Link
                        to="/home"
                        className="w-10 h-10 rounded-full border border-outline-variant flex items-center justify-center hover:bg-surface-container-high"
                    >
                        <span className="material-symbols-outlined">
                            arrow_back
                        </span>
                    </Link>

                    <div>
                        <h1 className="font-headline-lg text-on-surface">
                            Notifications
                        </h1>

                        <p className="text-sm text-on-surface-variant">
                            Stay updated with what is happening around you.
                        </p>
                    </div>

                </div>


                {/* Unread count */}
                {unread.length > 0 && (
                    <div className="mb-md px-md py-sm rounded-xl border border-primary/30 bg-primary-container/10 text-sm text-on-surface">
                        <span className="font-semibold text-primary">
                            {unread.length}
                        </span>{' '}
                        unread notification{unread.length > 1 ? 's' : ''}
                    </div>
                )}


                {/* Notifications */}
                <div className="border border-outline-variant rounded-2xl overflow-hidden bg-surface">

                    {notifications.length === 0 ? (
                        <div className="py-20 text-center">

                            <span className="material-symbols-outlined text-5xl text-on-surface-variant">
                                notifications_none
                            </span>

                            <h2 className="font-headline-md text-on-surface mt-md">
                                You're all caught up
                            </h2>

                            <p className="text-sm text-on-surface-variant mt-xs">
                                New activity will appear here.
                            </p>

                        </div>
                    ) : (
                        notifications.map(notification => {
                            const connectionId = notification.entityId;
                            return (
                                <div
                                    key={notification.id}
                                    className={`p-md flex gap-md border-b border-outline-variant last:border-b-0 ${!notification.read
                                            ? 'bg-primary-container/10'
                                            : ''
                                        }`}
                                >

                                {/* Icon */}
                                <div className="w-11 h-11 rounded-full bg-primary-container/20 text-primary flex items-center justify-center shrink-0">

                                    <span className="material-symbols-outlined">
                                        notifications
                                    </span>

                                </div>


                                {/* Content */}
                                <div className="flex-1 min-w-0">

                                    <div className="flex justify-between gap-md">

                                        <h3 className="font-label-md text-on-surface">
                                            {notification.title}
                                        </h3>

                                        {!notification.read && (
                                            <span className="w-2 h-2 rounded-full bg-primary shrink-0 mt-2" />
                                        )}

                                    </div>

                                    <p className="text-sm text-on-surface-variant mt-xs">
                                        {notification.message}
                                    </p>

                                    <p className="text-[11px] text-on-surface-variant mt-sm">
                                        {notification.timestamp}
                                    </p>

                                    {notification.type === 'connection_request' && !notification.read && connectionId && (
                                        <div className="mt-md flex flex-wrap gap-sm">
                                            {notification.actorId && (
                                                <Link
                                                    to={`/messages?userId=${encodeURIComponent(notification.actorId)}`}
                                                    className="rounded-lg border border-outline-variant px-md py-sm text-sm text-on-surface hover:border-primary"
                                                >
                                                    Message
                                                </Link>
                                            )}
                                            <button
                                                type="button"
                                                disabled={busyNotificationId === notification.id}
                                                onClick={() => void respondToConnection(notification.id, connectionId, 'reject')}
                                                className="rounded-lg border border-outline-variant px-md py-sm text-sm text-on-surface hover:border-error hover:text-error disabled:opacity-50"
                                            >
                                                Reject
                                            </button>
                                            <button
                                                type="button"
                                                disabled={busyNotificationId === notification.id}
                                                onClick={() => void respondToConnection(notification.id, connectionId, 'accept')}
                                                className="rounded-lg bg-primary px-md py-sm text-sm text-on-primary disabled:opacity-50"
                                            >
                                                Accept
                                            </button>
                                        </div>
                                    )}

                                    {notification.type === 'post_commented' && notification.entityId && (
                                        <Link
                                            to={`/home#post-${encodeURIComponent(notification.entityId)}`}
                                            onClick={() => { if (!notification.read) void markNotificationRead(notification.id); }}
                                            className="inline-flex mt-md rounded-lg border border-outline-variant px-md py-sm text-sm text-on-surface hover:border-primary"
                                        >
                                            View post
                                        </Link>
                                    )}

                                    {notification.type === 'message_received' && notification.actorId && (
                                        <Link
                                            to={`/messages?userId=${encodeURIComponent(notification.actorId)}&conversationId=${encodeURIComponent(notification.entityId || '')}`}
                                            onClick={() => { if (!notification.read) void markNotificationRead(notification.id); }}
                                            className="inline-flex mt-md rounded-lg border border-outline-variant px-md py-sm text-sm text-on-surface hover:border-primary"
                                        >
                                            Reply
                                        </Link>
                                    )}

                                </div>

                                </div>
                            );
                        })
                    )}

                </div>

            </div>

        </div>
    );
}