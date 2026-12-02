import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Code2,
  CreditCard,
  Languages,
  Menu,
  MessageSquare,
  Moon,
  PenSquare,
  Plus,
  Rocket,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  User,
  UserPlus,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { AIToolsWorkspace } from './components/AIToolsWorkspace';
import { AppBuilder } from './components/AppBuilder';
import { AuthModal } from './components/AuthModal';
import { BillingCheckout } from './components/BillingCheckout';
import { ChatWorkspace } from './components/ChatWorkspace';
import { DeployStorePanel } from './components/DeployStorePanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsModal } from './components/SettingsModal';
import { VideoStudio } from './components/VideoStudio';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './firebase';
import {
  ADMIN_EMAIL,
  FREE_CHAT_QUOTA_PER_12H,
  FREE_CHAT_WINDOW_MS,
  formatChatResetCountdown,
  type AppSettings,
  type ChatLanguage,
  type ChatPersona,
  type ChatThread,
  type DevicePermissions,
  type GeneratedAppProject,
  type ThemeMode,
  type UserAccountProfile,
  type WorkspaceModule,
} from './types/studio';

const NAV_ITEMS: Array<{
  id: WorkspaceModule;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chat', label: 'Chat Multi-Modèles', shortLabel: 'Chat IA', icon: MessageSquare },
  { id: 'video', label: 'Studio Vidéo', shortLabel: 'Vidéo', icon: Video },
  { id: 'apps', label: 'Sites Web & Apps', shortLabel: 'Sites & Apps', icon: Code2 },
  { id: 'tools', label: 'Recherche Google & Outils IA', shortLabel: 'Recherche', icon: Languages },
  { id: 'deploy', label: 'Déploiement & Play Store', shortLabel: 'Déploiement', icon: Rocket },
  { id: 'billing', label: 'Abonnements & Paiement', shortLabel: 'Paiements', icon: CreditCard },
];

function createEmptyThread(
  persona: ChatPersona = 'chatgpt',
  language: ChatLanguage = 'auto'
): ChatThread {
  return {
    id: crypto.randomUUID(),
    title: 'Nouvelle conversation',
    persona,
    language,
    messages: [],
    updatedAt: Date.now(),
  };
}

function loadStoredThreads(
  defaultPersona: ChatPersona,
  defaultLanguage: ChatLanguage
): ChatThread[] {
  try {
    const raw = localStorage.getItem('kintana_threads_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as ChatThread[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .filter((t) => t && typeof t.id === 'string' && Array.isArray(t.messages))
          .slice(0, 30);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [createEmptyThread(defaultPersona, defaultLanguage)];
}

function formatThreadDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
}

const DEFAULT_SETTINGS: AppSettings = {
  defaultPersona: 'chatgpt',
  responseSpeed: 'fast',
  defaultLanguage: 'auto',
  webSearchMode: 'auto',
  autoSpeakReplies: false,
};

function resolvePlanId(planName: string): UserAccountProfile['planId'] {
  const lower = planName.toLowerCase();
  if (lower.includes('découverte') || lower.includes('decouverte')) return 'discovery';
  if (lower.includes('essentiel')) return 'starter';
  if (lower.includes('créateur') || lower.includes('createur') || lower.includes('pro')) return 'pro';
  if (lower.includes('studio')) return 'studio';
  return 'free';
}

export default function App() {
  const [activeModule, setActiveModule] = useState<WorkspaceModule>('chat');
  const [billingTab, setBillingTab] = useState<'upgrade' | 'revenues'>('upgrade');
  const [handoffPrompt, setHandoffPrompt] = useState<string | undefined>(undefined);
  const [handoffProjectType, setHandoffProjectType] = useState<'website' | 'app' | undefined>(
    undefined
  );
  const [latestGeneratedApp, setLatestGeneratedApp] = useState<GeneratedAppProject | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('kintana_theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        return saved;
      }
    } catch {
      // Ignore storage read errors
    }
    return 'dark';
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );
  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemPrefersDark);

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserAccountProfile | null>(null);
  const [devicePermissions, setDevicePermissions] = useState<DevicePermissions>(() => {
    try {
      const saved = localStorage.getItem('kintana_device_permissions');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<DevicePermissions>;
        return {
          phoneAccessAccepted: Boolean(parsed.phoneAccessAccepted),
          mvolaConsentAccepted: Boolean(parsed.mvolaConsentAccepted),
          microphoneAccepted: Boolean(parsed.microphoneAccepted),
          consentUpdatedAt: parsed.consentUpdatedAt,
        };
      }
    } catch {
      // Ignore storage read errors
    }
    return {
      phoneAccessAccepted: false,
      mvolaConsentAccepted: false,
      microphoneAccepted: false,
    };
  });

  const handleUpdateDevicePermissions = (next: DevicePermissions) => {
    setDevicePermissions(next);
    try {
      localStorage.setItem('kintana_device_permissions', JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  };

  const [appSettings, setAppSettings] = useState<AppSettings>(() => {
    try {
      const saved = localStorage.getItem('kintana_settings');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<AppSettings>;
        const webSearchMode =
          parsed.webSearchMode === 'auto' ||
          parsed.webSearchMode === 'always' ||
          parsed.webSearchMode === 'off'
            ? parsed.webSearchMode
            : parsed.webSearchByDefault === false
            ? 'off'
            : 'auto';
        return { ...DEFAULT_SETTINGS, ...parsed, webSearchMode };
      }
    } catch {
      // Ignore storage read errors
    }
    return DEFAULT_SETTINGS;
  });

  const [planName, setPlanName] = useState('Gratuit');
  const [credits, setCredits] = useState(25);
  const [freeDiscussionsUsed, setFreeDiscussionsUsed] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('kintana_free_discussions');
      const savedWin = localStorage.getItem('kintana_free_window_started_at');
      const parsed = saved ? parseInt(saved, 10) : 0;
      const win = savedWin ? parseInt(savedWin, 10) : 0;
      if (!Number.isFinite(win) || win <= 0 || Date.now() - win >= FREE_CHAT_WINDOW_MS) {
        return 0;
      }
      return Number.isFinite(parsed) && parsed >= 0 ? Math.min(1000, parsed) : 0;
    } catch {
      return 0;
    }
  });
  const [freeWindowStartedAtMs, setFreeWindowStartedAtMs] = useState<number>(() => {
    try {
      const savedWin = localStorage.getItem('kintana_free_window_started_at');
      const win = savedWin ? parseInt(savedWin, 10) : 0;
      if (!Number.isFinite(win) || win <= 0 || Date.now() - win >= FREE_CHAT_WINDOW_MS) {
        return 0;
      }
      return win;
    } catch {
      return 0;
    }
  });
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [sidebarThreadSearch, setSidebarThreadSearch] = useState('');

  const [threads, setThreads] = useState<ChatThread[]>(() =>
    loadStoredThreads(appSettings.defaultPersona, appSettings.defaultLanguage)
  );
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0].id);

  const profileUnsubRef = useRef<(() => void) | null>(null);
  const threadSyncTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const firebaseUserRef = useRef<FirebaseUser | null>(null);
  const userProfileRef = useRef<UserAccountProfile | null>(null);

  useEffect(() => {
    firebaseUserRef.current = firebaseUser;
    userProfileRef.current = userProfile;
  }, [firebaseUser, userProfile]);

  const currentPlanId = resolvePlanId(planName);
  const isAdmin = Boolean(
    firebaseUser?.emailVerified && firebaseUser?.email?.toLowerCase() === ADMIN_EMAIL
  );

  // Persist threads locally on every change
  useEffect(() => {
    try {
      const trimmed = threads.slice(0, 30).map((t) => ({
        ...t,
        messages: t.messages.slice(-60),
      }));
      localStorage.setItem('kintana_threads_v1', JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }, [threads]);

  useEffect(() => {
    void testFirestoreConnection();

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
        profileUnsubRef.current = null;
      }

      setFirebaseUser(user);
      if (!user) {
        setUserProfile(null);
        return;
      }

      let privEmail = user.email ?? undefined;
      let privPhone: string | undefined;
      let privPhoneAccepted: boolean | undefined;
      let privMvolaAccepted: boolean | undefined;
      try {
        const privSnap = await getDoc(doc(db, 'users', user.uid, 'private', 'account'));
        if (privSnap.exists()) {
          const p = privSnap.data() as {
            email?: string;
            phone?: string;
            phoneAccessAccepted?: boolean;
            mvolaConsentAccepted?: boolean;
          };
          privEmail = p.email ?? privEmail;
          privPhone = p.phone;
          if (typeof p.phoneAccessAccepted === 'boolean') {
            privPhoneAccepted = p.phoneAccessAccepted;
          }
          if (typeof p.mvolaConsentAccepted === 'boolean') {
            privMvolaAccepted = p.mvolaConsentAccepted;
          }
        }
      } catch {
        // Private doc optional
      }

      if (privPhoneAccepted !== undefined || privMvolaAccepted !== undefined) {
        setDevicePermissions((prev) => {
          const merged: DevicePermissions = {
            ...prev,
            phoneAccessAccepted: privPhoneAccepted ?? prev.phoneAccessAccepted,
            mvolaConsentAccepted: privMvolaAccepted ?? prev.mvolaConsentAccepted,
            microphoneAccepted: (privPhoneAccepted ?? false) || prev.microphoneAccepted,
          };
          try {
            localStorage.setItem('kintana_device_permissions', JSON.stringify(merged));
          } catch {
            // Ignore
          }
          return merged;
        });
      }

      const userRef = doc(db, 'users', user.uid);
      profileUnsubRef.current = onSnapshot(
        userRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Omit<UserAccountProfile, 'email' | 'phone'>;
            const serverWindowStartedAtMs =
              typeof data.freeWindowStartedAtMs === 'number' &&
              Number.isFinite(data.freeWindowStartedAtMs) &&
              data.freeWindowStartedAtMs > 0
                ? Math.round(data.freeWindowStartedAtMs)
                : 0;
            const serverWindowExpired =
              serverWindowStartedAtMs > 0 &&
              Date.now() - serverWindowStartedAtMs >= FREE_CHAT_WINDOW_MS;
            const serverDiscussions =
              !serverWindowExpired &&
              serverWindowStartedAtMs > 0 &&
              typeof data.freeDiscussionsUsed === 'number' &&
              Number.isFinite(data.freeDiscussionsUsed)
                ? Math.max(0, Math.min(1000, Math.round(data.freeDiscussionsUsed)))
                : 0;
            const effectiveWindowStart = serverWindowExpired ? 0 : serverWindowStartedAtMs;
            const loaded: UserAccountProfile = {
              ...data,
              freeDiscussionsUsed: serverDiscussions,
              freeWindowStartedAtMs: effectiveWindowStart,
              email: privEmail,
              phone: privPhone,
              phoneAccessAccepted: privPhoneAccepted,
              mvolaConsentAccepted: privMvolaAccepted,
            };
            setUserProfile(loaded);
            setPlanName(loaded.planName);
            setCredits(loaded.credits);
            setFreeWindowStartedAtMs((prevWin) => {
              const now = Date.now();
              const prevValid = prevWin > 0 && now - prevWin < FREE_CHAT_WINDOW_MS ? prevWin : 0;
              const mergedWin =
                effectiveWindowStart > 0 && prevValid > 0
                  ? Math.min(effectiveWindowStart, prevValid)
                  : effectiveWindowStart || prevValid;
              try {
                localStorage.setItem('kintana_free_window_started_at', String(mergedWin));
              } catch {
                // Ignore
              }
              return mergedWin;
            });
            setFreeDiscussionsUsed((prev) => {
              const merged = Math.max(serverWindowExpired ? 0 : prev, serverDiscussions);
              try {
                localStorage.setItem('kintana_free_discussions', String(merged));
              } catch {
                // Ignore storage write errors
              }
              return merged;
            });
            if (serverWindowExpired) {
              void updateDoc(userRef, {
                freeDiscussionsUsed: 0,
                freeWindowStartedAtMs: 0,
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }
          } else {
            setUserProfile(null);
            setAuthModalOpen(true);
          }
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
          } catch {
            // Handled safely without crashing guest session
          }
        }
      );

      // Load previous conversations from Firestore
      try {
        const convQuery = query(
          collection(db, 'users', user.uid, 'conversations'),
          where('ownerUid', '==', user.uid)
        );
        const convSnap = await getDocs(convQuery);
        if (!convSnap.empty) {
          const remoteThreads: ChatThread[] = convSnap.docs
            .map((d): ChatThread => {
              const raw = d.data() as {
                id?: string;
                title?: string;
                persona?: ChatPersona;
                language?: ChatLanguage;
                messages?: ChatThread['messages'];
                updatedAtMs?: number;
              };
              const resolvedPersona: ChatPersona =
                raw.persona === 'claude' || raw.persona === 'grok' ? raw.persona : 'chatgpt';
              return {
                id: raw.id || d.id,
                title: raw.title || 'Conversation',
                persona: resolvedPersona,
                language: (raw.language as ChatLanguage) || 'auto',
                messages: Array.isArray(raw.messages) ? raw.messages : [],
                updatedAt: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : Date.now(),
              };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);

          if (remoteThreads.length > 0) {
            setThreads((prev) => {
              const remoteIds = new Set(remoteThreads.map((t) => t.id));
              const localOnly = prev.filter((t) => !remoteIds.has(t.id) && t.messages.length > 0);
              const merged = [...remoteThreads, ...localOnly]
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .slice(0, 30);
              return merged.length > 0 ? merged : prev;
            });
          }
        }
      } catch {
        // Optional offline fallback to localStorage threads
      }
    });

    return () => {
      unsubscribe();
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('kintana_theme', themeMode);
    } catch {
      // Ignore storage write errors
    }
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark, themeMode]);

  // Automatic 12-hour cycle reset watcher
  useEffect(() => {
    const checkCycleReset = () => {
      if (freeWindowStartedAtMs > 0 && Date.now() - freeWindowStartedAtMs >= FREE_CHAT_WINDOW_MS) {
        setFreeDiscussionsUsed(0);
        setFreeWindowStartedAtMs(0);
        try {
          localStorage.setItem('kintana_free_discussions', '0');
          localStorage.setItem('kintana_free_window_started_at', '0');
        } catch {
          // Ignore storage errors
        }
        if (firebaseUserRef.current && userProfileRef.current) {
          void updateDoc(doc(db, 'users', firebaseUserRef.current.uid), {
            freeDiscussionsUsed: 0,
            freeWindowStartedAtMs: 0,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
    };
    checkCycleReset();
    const timer = setInterval(checkCycleReset, 30000);
    return () => clearInterval(timer);
  }, [freeWindowStartedAtMs]);

  const syncFreeDiscussionsToFirestore = async (
    nextFreeDiscussionsUsed: number = freeDiscussionsUsed,
    nextWindowStartedAtMs: number = freeWindowStartedAtMs
  ) => {
    if (!firebaseUser || !userProfile) return;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        freeDiscussionsUsed: Math.min(1000, Math.max(0, Math.round(nextFreeDiscussionsUsed))),
        freeWindowStartedAtMs: Math.max(0, Math.round(nextWindowStartedAtMs)),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Avoid breaking chat/billing UX if offline
    }
  };

  const scheduleThreadFirestoreSync = (thread: ChatThread) => {
    const activeUser = firebaseUserRef.current;
    const activeProfile = userProfileRef.current;
    if (!activeUser || !activeProfile || thread.messages.length === 0) return;
    const safeId = thread.id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return;

    const existingTimer = threadSyncTimersRef.current[safeId];
    if (existingTimer) clearTimeout(existingTimer);

    threadSyncTimersRef.current[safeId] = setTimeout(async () => {
      try {
        const cleanMessages = thread.messages.slice(-80).map((m) => ({
          id: m.id,
          role: m.role,
          text: (m.text || '').slice(0, 12000),
          ...(m.persona ? { persona: m.persona } : {}),
          createdAt: m.createdAt,
          ...(m.attachmentName ? { attachmentName: m.attachmentName } : {}),
          ...(m.webGrounded !== undefined ? { webGrounded: m.webGrounded } : {}),
        }));

        const convRef = doc(db, 'users', activeUser.uid, 'conversations', safeId);
        const snap = await getDoc(convRef);
        if (snap.exists()) {
          await updateDoc(convRef, {
            title: (thread.title || 'Conversation').slice(0, 140),
            persona: thread.persona,
            language: thread.language,
            messages: cleanMessages,
            updatedAtMs: Math.round(thread.updatedAt),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(convRef, {
            id: safeId,
            ownerUid: activeUser.uid,
            title: (thread.title || 'Conversation').slice(0, 140),
            persona: thread.persona,
            language: thread.language,
            messages: cleanMessages,
            updatedAtMs: Math.round(thread.updatedAt),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Ignore background sync failure if offline
      }
    }, 900);
  };

  const handleUpdateSettings = (next: AppSettings) => {
    setAppSettings(next);
    try {
      localStorage.setItem('kintana_settings', JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThreadId && t.messages.length === 0
          ? { ...t, persona: next.defaultPersona, language: next.defaultLanguage }
          : t
      )
    );
  };

  const handleNavigate = (
    module: WorkspaceModule,
    targetBillingTab?: 'upgrade' | 'revenues',
    handoff?: { prompt?: string; projectType?: 'website' | 'app' }
  ) => {
    if (targetBillingTab) {
      setBillingTab(targetBillingTab === 'revenues' && !isAdmin ? 'upgrade' : targetBillingTab);
    }
    if (handoff?.prompt) {
      setHandoffPrompt(handoff.prompt);
    }
    if (handoff?.projectType) {
      setHandoffProjectType(handoff.projectType);
    }
    setActiveModule(module);
    setMobileMenuOpen(false);
  };

  const handleConsumeCredit = (): boolean => {
    if (credits <= 0) return false;
    setCredits((prev) => Math.max(0, prev - 1));
    if (firebaseUser && userProfile) {
      void updateDoc(doc(db, 'users', firebaseUser.uid), {
        credits: increment(-1),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Offline/sync error handled safely
      });
    }
    return true;
  };

  const handleConsumeChatTurn = (): boolean => {
    if (currentPlanId !== 'free') {
      return true;
    }
    const now = Date.now();
    const expired =
      freeWindowStartedAtMs > 0 && now - freeWindowStartedAtMs >= FREE_CHAT_WINDOW_MS;
    const baseUsed = expired || freeWindowStartedAtMs <= 0 ? 0 : freeDiscussionsUsed;
    const baseStart = expired || freeWindowStartedAtMs <= 0 ? now : freeWindowStartedAtMs;

    if (baseUsed >= FREE_CHAT_QUOTA_PER_12H) {
      return false;
    }

    const nextUsed = baseUsed + 1;
    setFreeDiscussionsUsed(nextUsed);
    setFreeWindowStartedAtMs(baseStart);
    try {
      localStorage.setItem('kintana_free_discussions', String(nextUsed));
      localStorage.setItem('kintana_free_window_started_at', String(baseStart));
    } catch {
      // Ignore storage write errors
    }
    if (userProfile) {
      setUserProfile((prev) =>
        prev
          ? { ...prev, freeDiscussionsUsed: nextUsed, freeWindowStartedAtMs: baseStart }
          : prev
      );
    }
    void syncFreeDiscussionsToFirestore(nextUsed, baseStart);
    return true;
  };

  const handleNewThread = (persona?: ChatPersona) => {
    const fresh = createEmptyThread(
      persona ?? appSettings.defaultPersona,
      appSettings.defaultLanguage
    );
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setActiveModule('chat');
    setMobileMenuOpen(false);
  };

  const handleRenameThread = (id: string, newTitle: string) => {
    const cleanTitle = newTitle.trim().slice(0, 120);
    if (!cleanTitle) return;
    const now = Date.now();
    setThreads((prev) =>
      prev.map((t) => (t.id === id ? { ...t, title: cleanTitle, updatedAt: now } : t))
    );
    if (firebaseUser && userProfile) {
      const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
      if (safeId) {
        void updateDoc(doc(db, 'users', firebaseUser.uid, 'conversations', safeId), {
          title: cleanTitle,
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  };

  const handleDeleteThread = (id: string) => {
    if (firebaseUser && userProfile) {
      const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
      if (safeId) {
        void deleteDoc(doc(db, 'users', firebaseUser.uid, 'conversations', safeId)).catch(() => {});
      }
    }
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptyThread(appSettings.defaultPersona, appSettings.defaultLanguage);
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (id === activeThreadId) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleUpdateThread = (updated: ChatThread) => {
    setThreads((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    scheduleThreadFirestoreSync(updated);
  };

  const handleSubscriptionActivated = (newPlanName: string, addedCredits: number) => {
    const nextCredits = credits + addedCredits;
    const nextPlanId = resolvePlanId(newPlanName);
    setPlanName(newPlanName);
    setCredits(nextCredits);
    if (userProfile) {
      setUserProfile({
        ...userProfile,
        planId: nextPlanId,
        planName: newPlanName,
        credits: nextCredits,
      });
    }
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeModule) ?? NAV_ITEMS[0];

  const filteredSidebarThreads = threads.filter((t) =>
    !sidebarThreadSearch.trim()
      ? true
      : t.title.toLowerCase().includes(sidebarThreadSearch.trim().toLowerCase())
  );

  const SidebarBody = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-[#0B101B]">
      {/* Brand Zone */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800/90">
        <button
          type="button"
          onClick={() => setActiveModule('chat')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white"
        >
          Kintana AI
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Fermer le menu"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Middle Region: Modules + Upgrade + Conversations avant */}
      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        {/* Navigation Modules */}
        <nav className="space-y-1 p-3" aria-label="Espaces de création">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveModule(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Upgrade Card matching "Premium · Mettre à niveau" */}
        <div className="mx-3 mt-1 rounded-2xl bg-blue-600 p-3.5 text-white">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Forfait Supérieur</span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-blue-100">
                Illimité dès 10 000 Ar (2 €)
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleNavigate('billing', 'upgrade')}
              className="rounded-xl bg-white px-3 py-1.5 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-50 whitespace-nowrap shrink-0"
            >
              Mettre à niveau
            </button>
          </div>
        </div>

        {/* Owner Revenues quick link (Admin strictly) */}
        {isAdmin && (
          <div className="mx-3 mt-2.5 px-1">
            <button
              type="button"
              onClick={() => handleNavigate('billing', 'revenues')}
              className="flex w-full items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
            >
              <span className="flex items-center gap-2">
                <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Revenus Admin (MVola)</span>
              </span>
            </button>
          </div>
        )}

        {/* Previous Conversations List ("Conversations avant") */}
        <div className="mx-3 mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Conversations avant ({threads.length})
            </span>
            <button
              type="button"
              onClick={() => handleNewThread()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
            >
              <Plus className="h-3 w-3" />
              <span>Nouvelle</span>
            </button>
          </div>

          <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#111827]">
            <Search className="h-3 w-3 shrink-0 text-slate-400" />
            <input
              type="text"
              value={sidebarThreadSearch}
              onChange={(e) => setSidebarThreadSearch(e.target.value)}
              placeholder="Rechercher…"
              className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none dark:text-slate-200"
            />
          </div>

          <div className="mt-2 space-y-1">
            {filteredSidebarThreads.map((t) => {
              const isSelected = activeModule === 'chat' && t.id === activeThreadId;
              return (
                <div
                  key={t.id}
                  className={`group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                    isSelected
                      ? 'bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveThreadId(t.id);
                      setActiveModule('chat');
                      setMobileMenuOpen(false);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-[12px]">{t.title}</div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500">
                      {formatThreadDate(t.updatedAt)} · {t.messages.length} msg
                    </div>
                  </button>
                  {threads.length > 1 && (
                    <button
                      type="button"
                      aria-label="Supprimer la conversation"
                      onClick={() => handleDeleteThread(t.id)}
                      className="ml-1.5 rounded p-1 text-slate-400 opacity-70 transition-opacity hover:text-rose-600 lg:opacity-0 lg:group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Payment methods overview */}
        <div className="mx-3 mt-3 border-t border-slate-100 pt-3 px-2 dark:border-slate-800">
          <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Paiements réels acceptés
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            MVola · Airtel Money · Orange Money
          </p>
        </div>
      </div>

      {/* Account, Settings & Theme Footer */}
      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2 rounded-lg p-1.5">
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            {firebaseUser?.photoURL && !avatarFailed ? (
              <img
                src={firebaseUser.photoURL}
                alt="Profil utilisateur"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-9 w-9 shrink-0 rounded-lg object-cover"
              />
            ) : !avatarFailed ? (
              <img
                src="/src/assets/images/avatar_user_profile_1795965825623.jpg"
                alt="Profil utilisateur"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-9 w-9 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <User className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                {userProfile ? userProfile.displayName : 'S’inscrire / Connexion'}
              </div>
              <div className="truncate text-[11px] font-mono text-slate-500 tabular-nums dark:text-slate-400">
                {planName} · {credits} crédits ·{' '}
                {currentPlanId !== 'free'
                  ? 'Illimité'
                  : freeWindowStartedAtMs > 0 &&
                    Date.now() - freeWindowStartedAtMs < FREE_CHAT_WINDOW_MS &&
                    freeDiscussionsUsed >= FREE_CHAT_QUOTA_PER_12H
                  ? `Reset ${formatChatResetCountdown(FREE_CHAT_WINDOW_MS - (Date.now() - freeWindowStartedAtMs))}`
                  : 'Cycle 12h'}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(true);
                setMobileMenuOpen(false);
              }}
              aria-label="Ouvrir les paramètres des modèles IA"
              title="Paramètres & Modèles IA"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleNewThread()}
              aria-label="Nouvelle conversation"
              title="Nouveau chat"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <PenSquare className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setThemeMode(isDark ? 'light' : 'dark')}
              aria-label={isDark ? 'Activer le thème clair' : 'Activer le thème sombre'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F8FAFC] text-slate-900 dark:bg-[#060911] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 lg:block dark:border-slate-800/90">
        {SidebarBody}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] border-r border-slate-200 dark:border-slate-800">
            {SidebarBody}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 sm:gap-6 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-slate-800/90 dark:bg-[#0B101B]">
          {/* Zone 1: Mobile Menu + Breadcrumb */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm whitespace-nowrap shrink-0">
              <span className="font-display font-semibold text-slate-900 lg:hidden dark:text-white">
                Kintana AI
              </span>
              <span className="text-slate-300 lg:hidden dark:text-slate-700">/</span>
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {currentNav.label}
              </span>
            </div>
          </div>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="hidden xl:flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-400">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`transition-colors hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0 dark:hover:text-white ${
                  activeModule === item.id ? 'text-slate-900 underline dark:text-white' : ''
                }`}
              >
                {item.shortLabel}
              </button>
            ))}
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleNavigate('billing', 'revenues')}
                className="transition-colors text-emerald-600 hover:text-emerald-500 hover:underline underline-offset-4 whitespace-nowrap shrink-0 dark:text-emerald-400"
              >
                Admin
              </button>
            )}
          </nav>

          {/* Zone 3: Credits + PWA Install + Account + Primary CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigate('billing', 'upgrade')}
              title="Solde de crédits disponibles"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-700 tabular-nums transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-blue-300 dark:hover:bg-slate-800"
            >
              <span>{credits}</span>
              <span className="hidden sm:inline font-sans font-medium text-[11px] text-slate-500 dark:text-slate-400">
                crédits
              </span>
            </button>

            <div className="hidden sm:block">
              <PWAInstallButton onOpenDeployStore={() => handleNavigate('deploy')} />
            </div>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <UserPlus className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">
                {userProfile ? `@${userProfile.username}` : 'Inscription'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Paramètres"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-100 lg:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('billing', 'upgrade')}
              className="hidden sm:inline-flex rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Forfait 2 €
            </button>
          </div>
        </header>

        {/* Active Workspace Viewport */}
        <main className="min-h-0 flex-1 overflow-hidden">
          {activeModule === 'chat' && (
            <ChatWorkspace
              threads={threads}
              activeThreadId={activeThreadId}
              onSelectThread={setActiveThreadId}
              onNewThread={handleNewThread}
              onRenameThread={handleRenameThread}
              onDeleteThread={handleDeleteThread}
              onUpdateThread={handleUpdateThread}
              onConsumeChatTurn={handleConsumeChatTurn}
              currentPlanId={currentPlanId}
              freeDiscussionsUsed={freeDiscussionsUsed}
              freeWindowStartedAtMs={freeWindowStartedAtMs}
              onNavigate={handleNavigate}
              responseSpeed={appSettings.responseSpeed}
              onChangeSpeed={(speed) => handleUpdateSettings({ ...appSettings, responseSpeed: speed })}
              defaultWebSearchMode={appSettings.webSearchMode}
              autoSpeakReplies={appSettings.autoSpeakReplies}
              onOpenSettings={() => setSettingsOpen(true)}
              devicePermissions={devicePermissions}
              onUpdateDevicePermissions={handleUpdateDevicePermissions}
            />
          )}
          {activeModule === 'video' && (
            <VideoStudio
              credits={credits}
              userUid={firebaseUser?.uid}
              currentPlanId={currentPlanId}
              onConsumeCredit={handleConsumeCredit}
              defaultPersona={appSettings.defaultPersona}
              defaultSpeed={appSettings.responseSpeed}
              initialPrompt={handoffPrompt}
              onClearInitialPrompt={() => setHandoffPrompt(undefined)}
            />
          )}
          {activeModule === 'apps' && (
            <AppBuilder
              credits={credits}
              userUid={firebaseUser?.uid}
              currentPlanId={currentPlanId}
              onConsumeCredit={handleConsumeCredit}
              defaultPersona={appSettings.defaultPersona}
              defaultSpeed={appSettings.responseSpeed}
              initialPrompt={handoffPrompt}
              initialProjectType={handoffProjectType}
              onClearInitialPrompt={() => {
                setHandoffPrompt(undefined);
                setHandoffProjectType(undefined);
              }}
              onProjectGenerated={(proj) => setLatestGeneratedApp(proj)}
              onPublishProject={(proj) => {
                setLatestGeneratedApp(proj);
                setActiveModule('deploy');
              }}
            />
          )}
          {activeModule === 'tools' && (
            <AIToolsWorkspace credits={credits} onConsumeCredit={handleConsumeCredit} />
          )}
          {activeModule === 'deploy' && (
            <DeployStorePanel
              currentPlanId={currentPlanId}
              currentPlanName={planName}
              userUid={firebaseUser?.uid}
              latestApp={latestGeneratedApp}
              onNavigate={handleNavigate}
              onRequireSignIn={() => setAuthModalOpen(true)}
            />
          )}
          {activeModule === 'billing' && (
            <BillingCheckout
              currentPlanName={planName}
              credits={credits}
              initialTab={billingTab}
              isAdmin={isAdmin}
              firebaseUser={firebaseUser}
              defaultSenderPhone={
                devicePermissions.mvolaConsentAccepted ? userProfile?.phone : undefined
              }
              devicePermissions={devicePermissions}
              onUpdateDevicePermissions={handleUpdateDevicePermissions}
              onOpenAuth={() => setAuthModalOpen(true)}
              onSubscriptionActivated={handleSubscriptionActivated}
            />
          )}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Navigation mobile"
          className="grid grid-cols-5 border-t border-slate-200 bg-white lg:hidden dark:border-slate-800/90 dark:bg-[#0B101B]"
        >
          {(
            [
              { id: 'chat', label: 'Chat', icon: MessageSquare },
              { id: 'video', label: 'Vidéo', icon: Video },
              { id: 'apps', label: 'Apps', icon: Code2 },
              { id: 'tools', label: 'Outils', icon: Languages },
              { id: 'billing', label: 'Offres', icon: CreditCard },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={appSettings}
        onUpdateSettings={handleUpdateSettings}
        themeMode={themeMode}
        isDark={isDark}
        onChangeThemeMode={setThemeMode}
        devicePermissions={devicePermissions}
        onUpdateDevicePermissions={handleUpdateDevicePermissions}
        currentPlanId={currentPlanId}
        currentPlanName={planName}
        credits={credits}
        freeDiscussionsUsed={freeDiscussionsUsed}
        freeWindowStartedAtMs={freeWindowStartedAtMs}
        isAdmin={isAdmin}
        onNavigate={handleNavigate}
      />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        firebaseUser={firebaseUser}
        profile={userProfile}
        onProfileSaved={(prof) => {
          setUserProfile(prof);
          setPlanName(prof.planName);
          setCredits(prof.credits);
          if (typeof prof.freeDiscussionsUsed === 'number') {
            setFreeDiscussionsUsed(prof.freeDiscussionsUsed);
          }
          if (typeof prof.freeWindowStartedAtMs === 'number') {
            setFreeWindowStartedAtMs(prof.freeWindowStartedAtMs);
          }
        }}
        onSignedOut={() => {
          setUserProfile(null);
          setFirebaseUser(null);
          setBillingTab('upgrade');
        }}
        defaultLanguage={appSettings.defaultLanguage}
        currentPlanId={currentPlanId}
        currentPlanName={planName}
        currentCredits={credits}
        currentFreeDiscussionsUsed={freeDiscussionsUsed}
        currentFreeWindowStartedAtMs={freeWindowStartedAtMs}
        devicePermissions={devicePermissions}
        onUpdateDevicePermissions={handleUpdateDevicePermissions}
      />
    </div>
  );
}
