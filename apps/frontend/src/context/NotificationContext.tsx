import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationsApi } from '../services/api';
import { playNotificationChime } from '../components/AppointmentReminderBanner';
import type { User, UserNotification } from '../types';

export type BrowserPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

interface NotificationContextValue {
  notifications: UserNotification[];
  unreadCount: number;
  loading: boolean;
  drawerOpen: boolean;
  setDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  permission: BrowserPermissionState;
  promptDismissed: boolean;
  requestBrowserPermission: () => Promise<BrowserPermissionState>;
  dismissPrompt: () => void;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  refresh: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

const DISMISS_KEY = 'pulsecare_notif_prompt_dismissed';

function getBrowserPermission(): BrowserPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as BrowserPermissionState;
}

export const NotificationProvider: React.FC<{
  currentUser: User | null;
  children: React.ReactNode;
}> = ({ currentUser, children }) => {
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [permission, setPermission] = useState<BrowserPermissionState>(getBrowserPermission);
  const [promptDismissed, setPromptDismissed] = useState<boolean>(
    () => localStorage.getItem(DISMISS_KEY) === 'true'
  );
  const [activeToast, setActiveToast] = useState<UserNotification | null>(null);

  // Track notification IDs already observed so we don't fire native OS alerts on initial load
  const initializedRef = useRef<boolean>(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const fireNativeNotification = useCallback(
    (n: UserNotification) => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;

      try {
        const nativeNotif = new Notification(n.title, {
          body: n.message,
          icon: '/favicon.ico',
          tag: n.id,
          requireInteraction: n.type === 'CALL_INVITATION',
        });

        nativeNotif.onclick = () => {
          try {
            window.focus();
          } catch {
            // ignore
          }
          if (n.actionUrl) {
            navigate(n.actionUrl);
          }
          nativeNotif.close();
        };
      } catch (err) {
        console.warn('Could not display native notification:', err);
      }
    },
    [navigate]
  );

  const fetchNotifications = useCallback(async () => {
    if (!currentUser) {
      setNotifications([]);
      setUnreadCount(0);
      initializedRef.current = false;
      seenIdsRef.current.clear();
      return;
    }

    try {
      const feed = await notificationsApi.list();
      const items = feed?.notifications || [];
      setNotifications(items);
      setUnreadCount(feed?.unreadCount ?? items.filter(i => !i.read).length);

      if (!initializedRef.current) {
        // Seed existing notifications without triggering native alerts on initial mount
        items.forEach(item => seenIdsRef.current.add(item.id));
        initializedRef.current = true;
      } else {
        const newlyArrivedUnread = items.filter(
          item => !item.read && !seenIdsRef.current.has(item.id)
        );
        items.forEach(item => seenIdsRef.current.add(item.id));

        if (newlyArrivedUnread.length > 0) {
          const latest = newlyArrivedUnread[0];
          setActiveToast(latest);
          window.setTimeout(() => {
            setActiveToast(prev => (prev?.id === latest.id ? null : prev));
          }, 7000);

          const isTabBackgrounded =
            typeof document !== 'undefined' &&
            (document.hidden || document.visibilityState === 'hidden');

          let chimePlayed = false;
          for (const n of newlyArrivedUnread) {
            const isUrgent = n.type === 'CALL_INVITATION' || n.type === 'EARLY_CONSULTATION_INVITATION';
            if (isTabBackgrounded || isUrgent) {
              fireNativeNotification(n);
            }
            if (!chimePlayed) {
              playNotificationChime();
              chimePlayed = true;
            }
          }
        }
      }
    } catch {
      // Silent retry on next poll interval
    }
  }, [currentUser, fireNativeNotification]);

  useEffect(() => {
    if (!currentUser) {
      setNotifications([]);
      setUnreadCount(0);
      initializedRef.current = false;
      seenIdsRef.current.clear();
      return;
    }

    setLoading(true);
    fetchNotifications().finally(() => setLoading(false));

    const pollInterval = setInterval(fetchNotifications, 8000);

    const handleVisibilityOrFocus = () => {
      setPermission(getBrowserPermission());
      if (document.visibilityState === 'visible') {
        fetchNotifications();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [currentUser, fetchNotifications]);

  const requestBrowserPermission = useCallback(async (): Promise<BrowserPermissionState> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported');
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      const normalized = result as BrowserPermissionState;
      setPermission(normalized);
      if (normalized !== 'default') {
        localStorage.setItem(DISMISS_KEY, 'true');
        setPromptDismissed(true);
      }
      return normalized;
    } catch {
      return getBrowserPermission();
    }
  }, []);

  const dismissPrompt = useCallback(() => {
    localStorage.setItem(DISMISS_KEY, 'true');
    setPromptDismissed(true);
  }, []);

  const markAsRead = useCallback(async (id: string) => {
    setNotifications(prev =>
      prev.map(n => (n.id === id ? { ...n, read: true } : n))
    );
    setUnreadCount(prev => Math.max(0, prev - 1));
    try {
      await notificationsApi.markRead(id);
    } catch {
      await fetchNotifications();
    }
  }, [fetchNotifications]);

  const markAllAsRead = useCallback(async () => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    setUnreadCount(0);
    try {
      await notificationsApi.markAllRead();
    } catch {
      await fetchNotifications();
    }
  }, [fetchNotifications]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        drawerOpen,
        setDrawerOpen,
        permission,
        promptDismissed,
        requestBrowserPermission,
        dismissPrompt,
        markAsRead,
        markAllAsRead,
        refresh: fetchNotifications,
      }}
    >
      {children}
      {activeToast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 10000,
            maxWidth: '360px',
            backgroundColor: '#ffffff',
            color: '#0b3f3a',
            borderRadius: '14px',
            padding: '14px 16px 14px 14px',
            boxShadow: '0 16px 40px rgba(11, 63, 58, 0.18), 0 2px 6px rgba(15, 23, 42, 0.05)',
            border: '1px solid rgba(15, 23, 42, 0.08)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
            animation: 'pulsecareToastIn 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <style>{`
            @keyframes pulsecareToastIn {
              from { transform: translateY(12px); opacity: 0; }
              to { transform: translateY(0); opacity: 1; }
            }
          `}</style>
          <span
            aria-hidden="true"
            style={{
              width: '3px',
              alignSelf: 'stretch',
              borderRadius: '2px',
              backgroundColor: '#0f766e',
              flexShrink: 0,
            }}
          />
          <div
            onClick={() => {
              const target = activeToast.actionUrl;
              markAsRead(activeToast.id);
              setActiveToast(null);
              if (target) {
                navigate(target);
              } else {
                setDrawerOpen(true);
              }
            }}
            style={{ flex: 1, cursor: 'pointer', minWidth: 0 }}
          >
            <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#0b3f3a', marginBottom: '3px' }}>
              {activeToast.title}
            </div>
            <div style={{ fontSize: '12.5px', color: '#52736d', lineHeight: 1.45 }}>
              {activeToast.message}
            </div>
          </div>
          <button
            onClick={() => setActiveToast(null)}
            aria-label="Dismiss notification"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#8aa39d',
              cursor: 'pointer',
              fontSize: '15px',
              lineHeight: 1,
              padding: '2px 4px',
              borderRadius: '4px',
              flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>
      )}
    </NotificationContext.Provider>
  );
};

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return ctx;
}
