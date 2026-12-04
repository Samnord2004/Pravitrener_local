import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  Activity,
  Dumbbell,
  Users,
  Cpu,
  TicketPercent,
  Send,
  Smartphone,
  Settings,
  LogOut,
  Menu,
  X,
  Bell,
  BellRing,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  Sun,
  Moon,
  ClipboardList,
  Scale,
  Flag,
  ArrowUpRight,
  MessageSquare,
  Newspaper,
  History,
  UserCheck,
  Type,
  Minus,
  Plus,
  HelpCircle,
  QrCode,
} from 'lucide-react';
import type {
  Booking,
  ClientActivityStatus,
  ClientProfile,
  ClientSubscription,
  EquipmentDevice,
  Exercise,
  LegalAcceptanceRecord,
  MessagingSettings,
  MessengerMessage,
  NotificationLog,
  NotificationTemplate,
  PromoCode,
  RatingReview,
  ServiceItem,
  Studio,
  StudioStyleTheme,
  SubscriptionPlan,
  SubscriptionUsage,
  TrainerSchedule,
  TrainingSessionRecord,
  UserAccount,
  WorkoutProgram,
  LiveHardwarePacket,
  TrainerBlogPost,
  BrandAboutInfo,
  LegalAgreementDoc,
} from './types';
import {
  hydrateBleDevicesFromCache,
  ingestHardwarePacket,
  syncEquipmentStandbyFromServer,
  syncHardwareDeviceRegistry,
} from './utils/hardwareManager';
import {
  apiRequest,
  getAuthToken,
  loadCachedState,
  saveCachedState,
  setAuthToken,
} from './utils/api';
import {
  BG_AUTO_THEME_STORAGE_KEY,
  STYLE_THEME_OPTIONS,
  applyBackgroundSettingsToDom,
  applyBlockAppearanceToDom,
  applyStyleThemeToDom,
  clampBlockOpacity,
  clampFontScale,
  DEFAULT_FONT_SCALE,
  FONT_SCALE_STEP,
  getDefaultBlockGlare,
  getDefaultBlockOpacity,
  getInitialBackgroundSettings,
  getInitialBlockAppearance,
  getInitialStyleTheme,
  getInitialTabFontScales,
  getStyleDefaultBackground,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  saveTabFontScales,
  type BlockAppearanceSettings,
} from './utils/themes';
import { LoginView } from './components/LoginView';
import { PublicBookingView } from './components/PublicBookingView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { DesktopBlePickerModal } from './components/DesktopBlePickerModal';
import { OverviewAnalyticsView } from './components/OverviewAnalyticsView';
import { ScheduleBookingsView } from './components/ScheduleBookingsView';
import {
  LiveTrainingSessionView,
  type ActiveLiveSessionBannerState,
} from './components/LiveTrainingSessionView';
import { ExercisesLibraryView } from './components/ExercisesLibraryView';
import { ClientsDatabaseView } from './components/ClientsDatabaseView';
import { EquipmentHardwareView } from './components/EquipmentHardwareView';
import { ServicesPromosSubsView } from './components/ServicesPromosSubsView';
import { NotificationsCenterView } from './components/NotificationsCenterView';
import { OnlineBookingLinksView } from './components/OnlineBookingLinksView';
import { ClientMobilePortalView } from './components/ClientMobilePortalView';
import { TrainerMobilePortalView } from './components/TrainerMobilePortalView';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { ClientAvatar } from './components/ClientAvatar';
import { StaffPushPromptModal } from './components/StaffPushPromptModal';
import { LegalAgreementsModal } from './components/LegalAgreementsModal';
import { LegalAgreementsTabView } from './components/LegalAgreementsTabView';
import { FaqGuideView } from './components/FaqGuideView';
import {
  setActiveLegalBundle,
  userNeedsLegalAcceptance,
} from './utils/legalAgreements';
import {
  formatNewBookingAlert,
  getNotificationPermissionState,
  isBookingRelevantForStaff,
  isStaffRole,
  requestStaffPushPermission,
  shouldShowFirstLoginPushPrompt,
  showStaffSystemNotification,
  type StaffPushPermissionState,
} from './utils/staffNotifications';
import {
  applyAndroidAppManifestToDocument,
  getActiveAndroidAppFlavor,
  type AndroidAppFlavor,
} from './utils/androidApps';

type NavTab =
  | 'overview'
  | 'schedule'
  | 'session'
  | 'exercises'
  | 'clients'
  | 'equipment'
  | 'services'
  | 'online_booking'
  | 'notifications'
  | 'trainer_portal'
  | 'trainer_schedule'
  | 'trainer_clients'
  | 'trainer_chat'
  | 'trainer_exercises'
  | 'trainer_programs'
  | 'trainer_blog'
  | 'trainer_history'
  | 'trainer_profile'
  | 'client_portal'
  | 'faq'
  | 'legal_docs';

interface AppStateData {
  studios: Studio[];
  users: UserAccount[];
  schedules: TrainerSchedule[];
  services: ServiceItem[];
  promos: PromoCode[];
  subscriptionPlans: SubscriptionPlan[];
  clientSubscriptions: ClientSubscription[];
  subscriptionUsages: SubscriptionUsage[];
  exercises: Exercise[];
  programs: WorkoutProgram[];
  clients: ClientProfile[];
  bookings: Booking[];
  equipment: EquipmentDevice[];
  sessions: TrainingSessionRecord[];
  templates: NotificationTemplate[];
  notificationLogs: NotificationLog[];
  birthdayAutomationEnabled?: boolean;
  messagingSettings?: MessagingSettings;
  messengerMessages?: MessengerMessage[];
  trainerPosts?: TrainerBlogPost[];
  reviews?: RatingReview[];
  brandAbout?: BrandAboutInfo;
  legalAcceptances?: LegalAcceptanceRecord[];
  legalDocuments?: LegalAgreementDoc[];
  legalBundleVersion?: string;
  publicDomainUrl?: string;
}

const ROLE_DEFAULT_TAB: Record<UserAccount['role'], NavTab> = {
  owner: 'overview',
  admin: 'schedule',
  trainer: 'trainer_schedule',
  client: 'client_portal',
};

function resolveDefaultTabForUser(
  user: UserAccount,
  androidFlavor: AndroidAppFlavor | null
): { tab: NavTab; ownerAdmin: boolean } {
  if (user.role === 'owner') {
    if (androidFlavor === 'admin') return { tab: 'schedule', ownerAdmin: true };
    if (androidFlavor === 'trainer') return { tab: 'trainer_portal', ownerAdmin: false };
    if (androidFlavor === 'client') return { tab: 'client_portal', ownerAdmin: false };
  }
  return { tab: ROLE_DEFAULT_TAB[user.role], ownerAdmin: false };
}

const ROLE_TITLES: Record<UserAccount['role'], string> = {
  owner: 'Владелец сети',
  admin: 'Администратор',
  trainer: 'Тренер',
  client: 'Клиент',
};

const PUBLIC_BRAND_CACHE_KEY = 'atlant_public_brand_cache';

function loadCachedPublicBrand(): BrandAboutInfo | undefined {
  try {
    const raw = localStorage.getItem(PUBLIC_BRAND_CACHE_KEY);
    return raw ? (JSON.parse(raw) as BrandAboutInfo) : undefined;
  } catch {
    return undefined;
  }
}

function saveCachedPublicBrand(brand: BrandAboutInfo): void {
  try {
    localStorage.setItem(PUBLIC_BRAND_CACHE_KEY, JSON.stringify(brand));
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const initialBootSession = useMemo(() => {
    const token = getAuthToken();
    const flavor = getActiveAndroidAppFlavor();
    if (!token) {
      return {
        authChecked: true,
        user: null as UserAccount | null,
        data: null as AppStateData | null,
        tab: 'overview' as NavTab,
        ownerAdmin: false,
        studioId: 'all',
      };
    }
    const cached = loadCachedState<{ user: UserAccount; state: AppStateData }>();
    if (cached?.data?.user && cached?.data?.state) {
      const resolved = resolveDefaultTabForUser(cached.data.user, flavor);
      return {
        authChecked: true,
        user: cached.data.user,
        data: cached.data.state,
        tab: resolved.tab,
        ownerAdmin: resolved.ownerAdmin,
        studioId:
          cached.data.user.role === 'owner'
            ? 'all'
            : cached.data.user.studioId || 'all',
      };
    }
    return {
      authChecked: false,
      user: null as UserAccount | null,
      data: null as AppStateData | null,
      tab: 'overview' as NavTab,
      ownerAdmin: false,
      studioId: 'all',
    };
  }, []);

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(initialBootSession.user);
  const [authChecked, setAuthChecked] = useState(initialBootSession.authChecked);
  const [sessionNotice, setSessionNotice] = useState('');
  const [data, setData] = useState<AppStateData | null>(initialBootSession.data);
  const [activeTab, setActiveTab] = useState<NavTab>(initialBootSession.tab);
  const [selectedStudioId, setSelectedStudioId] = useState<string>(initialBootSession.studioId);
  const [activeBookingForSession, setActiveBookingForSession] = useState<Booking | null>(null);
  const [activeProgramIdForSession, setActiveProgramIdForSession] = useState<string | null>(null);
  const [scheduleBookingPrefill, setScheduleBookingPrefill] = useState<{
    clientId: string;
    nonce: number;
  } | null>(null);
  const [activeSessionBanner, setActiveSessionBanner] = useState<ActiveLiveSessionBannerState>({
    active: false,
    clientName: '',
    programTitle: '',
    exerciseTitle: '',
    sessionElapsedSec: 0,
    isRunning: false,
  });
  const [finishSessionSignal, setFinishSessionSignal] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [legalSuccessNotice, setLegalSuccessNotice] = useState('');
  const [ownerAdminMode, setOwnerAdminMode] = useState(initialBootSession.ownerAdmin);
  const [pushToast, setPushToast] = useState<NotificationLog | null>(null);
  const [publicBrandAbout, setPublicBrandAbout] = useState<BrandAboutInfo | undefined>(() =>
    loadCachedPublicBrand()
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [pushPermission, setPushPermission] = useState<StaffPushPermissionState>(() =>
    getNotificationPermissionState()
  );
  const [showStaffPushPrompt, setShowStaffPushPrompt] = useState(false);
  const currentUserRef = useRef<UserAccount | null>(initialBootSession.user);
  const dataRef = useRef<AppStateData | null>(initialBootSession.data);
  const bleCacheHydratedRef = useRef(false);
  const [publicBookingMode, setPublicBookingMode] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('book') === '1';
  });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('atlant_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [styleTheme, setStyleTheme] = useState<StudioStyleTheme>(() => getInitialStyleTheme());
  const [bgImage, setBgImage] = useState<string>(() => {
    const initialBg = getInitialBackgroundSettings().imageUrl;
    if (initialBg) return initialBg;
    const initStyle = getInitialStyleTheme();
    const defaultBg = getStyleDefaultBackground(initStyle);
    try {
      if (defaultBg && localStorage.getItem('atlant_bg_user_cleared') !== '1') {
        localStorage.setItem(BG_AUTO_THEME_STORAGE_KEY, initStyle);
        return defaultBg.imageUrl;
      }
    } catch {
      if (defaultBg) return defaultBg.imageUrl;
    }
    return '';
  });
  const [bgOpacity, setBgOpacity] = useState<number>(() => {
    const initialBg = getInitialBackgroundSettings();
    if (initialBg.imageUrl) return initialBg.opacity;
    const initStyle = getInitialStyleTheme();
    const defaultBg = getStyleDefaultBackground(initStyle);
    try {
      if (defaultBg && localStorage.getItem('atlant_bg_user_cleared') !== '1') {
        return defaultBg.opacity;
      }
    } catch {
      if (defaultBg) return defaultBg.opacity;
    }
    return initialBg.opacity;
  });
  const [blockAppearance, setBlockAppearance] = useState<BlockAppearanceSettings>(() =>
    getInitialBlockAppearance(getInitialStyleTheme())
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('atlant_sidebar_collapsed') === '1';
  });
  const [tabFontScales, setTabFontScales] = useState<Record<string, number>>({});

  useEffect(() => {
    setTabFontScales(getInitialTabFontScales(currentUser?.id));
  }, [currentUser?.id]);

  const currentTabFontScale = clampFontScale(tabFontScales[activeTab], DEFAULT_FONT_SCALE);

  useEffect(() => {
    document.documentElement.style.setProperty('--tab-font-scale', String(currentTabFontScale));
  }, [currentTabFontScale]);

  const updateTabFontScale = useCallback(
    (tabKey: string, nextScale: number) => {
      const clamped = clampFontScale(nextScale);
      setTabFontScales((prev) => {
        const next = { ...prev, [tabKey]: clamped };
        saveTabFontScales(next, currentUser?.id);
        return next;
      });
    },
    [currentUser?.id]
  );

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    const syncPerm = () => setPushPermission(getNotificationPermissionState());
    window.addEventListener('focus', syncPerm);
    document.addEventListener('visibilitychange', syncPerm);
    return () => {
      window.removeEventListener('focus', syncPerm);
      document.removeEventListener('visibilitychange', syncPerm);
    };
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'NOTIFICATION_CLICKED') {
        const user = currentUserRef.current;
        if (user && isStaffRole(user.role)) {
          setActiveTab(user.role === 'trainer' ? 'trainer_schedule' : 'schedule');
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  useEffect(() => {
    localStorage.setItem('atlant_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

  useEffect(() => {
    applyStyleThemeToDom(styleTheme, theme);
    setBlockAppearance((prev) => {
      const nextOpacity = prev.isCustomOpacity
        ? prev.blockOpacity
        : getDefaultBlockOpacity(styleTheme);
      const nextGlare = prev.isCustomGlare
        ? prev.blockGlare
        : getDefaultBlockGlare(styleTheme);
      if (prev.blockOpacity === nextOpacity && prev.blockGlare === nextGlare) {
        return prev;
      }
      return {
        blockOpacity: nextOpacity,
        isCustomOpacity: prev.isCustomOpacity,
        blockGlare: nextGlare,
        isCustomGlare: prev.isCustomGlare,
      };
    });
  }, [styleTheme, theme]);

  useEffect(() => {
    applyBlockAppearanceToDom(blockAppearance, styleTheme);
  }, [blockAppearance, styleTheme]);

  useEffect(() => {
    applyBackgroundSettingsToDom(bgImage, bgOpacity);
  }, [bgImage, bgOpacity]);

  const handleSelectStyleTheme = useCallback(
    (nextStyle: StudioStyleTheme) => {
      setStyleTheme(nextStyle);
      const defaultBg = getStyleDefaultBackground(nextStyle);
      let userCleared = false;
      let autoTheme: string | null = null;
      try {
        userCleared = localStorage.getItem('atlant_bg_user_cleared') === '1';
        autoTheme = localStorage.getItem(BG_AUTO_THEME_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }

      if (defaultBg) {
        if ((!bgImage || Boolean(autoTheme)) && !userCleared) {
          setBgImage(defaultBg.imageUrl);
          setBgOpacity(defaultBg.opacity);
          try {
            localStorage.setItem(BG_AUTO_THEME_STORAGE_KEY, nextStyle);
          } catch {
            // ignore
          }
        }
      } else if (autoTheme) {
        setBgImage('');
        try {
          localStorage.removeItem(BG_AUTO_THEME_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
    },
    [bgImage]
  );

  const handleChangeBgImage = useCallback((nextUrl: string) => {
    setBgImage(nextUrl);
    try {
      localStorage.removeItem(BG_AUTO_THEME_STORAGE_KEY);
      if (!nextUrl.trim()) {
        localStorage.setItem('atlant_bg_user_cleared', '1');
      } else {
        localStorage.removeItem('atlant_bg_user_cleared');
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (data?.equipment) {
      syncHardwareDeviceRegistry(data.equipment);
    }
  }, [data?.equipment]);

  const loadAppState = useCallback(async (user: UserAccount) => {
    const hydrateCacheOnce = (equipmentList: EquipmentDevice[]) => {
      if (bleCacheHydratedRef.current || equipmentList.length === 0) return;
      bleCacheHydratedRef.current = true;
      void hydrateBleDevicesFromCache(equipmentList, (updatedDev) => {
        setData((prev) =>
          prev
            ? {
                ...prev,
                equipment: prev.equipment.map((x) =>
                  x.id === updatedDev.id ? updatedDev : x
                ),
              }
            : prev
        );
      });
    };

    try {
      const state = await apiRequest<AppStateData>('/api/state');
      setData(state);
      if (state.legalDocuments || state.legalBundleVersion) {
        setActiveLegalBundle(state.legalDocuments, state.legalBundleVersion);
      }
      syncHardwareDeviceRegistry(state.equipment || []);
      hydrateCacheOnce(state.equipment || []);
      saveCachedState({ user, state });
    } catch {
      const cached = loadCachedState<{ user: UserAccount; state: AppStateData }>();
      if (cached?.data?.state) {
        setData(cached.data.state);
        if (cached.data.state.legalDocuments || cached.data.state.legalBundleVersion) {
          setActiveLegalBundle(
            cached.data.state.legalDocuments,
            cached.data.state.legalBundleVersion
          );
        }
        syncHardwareDeviceRegistry(cached.data.state.equipment || []);
        hydrateCacheOnce(cached.data.state.equipment || []);
      }
    }
  }, []);

  // Fetch public branding/home screen config & public legal documents on mount
  useEffect(() => {
    fetch('/api/public/brand-about')
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res && typeof res === 'object') {
          const brand = res as BrandAboutInfo;
          setPublicBrandAbout(brand);
          saveCachedPublicBrand(brand);
        }
      })
      .catch(() => undefined);

    fetch('/api/public/legal-agreements')
      .then((r) => (r.ok ? r.json() : null))
      .then((res: { documents?: LegalAgreementDoc[]; bundleVersion?: string } | null) => {
        if (res && typeof res === 'object') {
          setActiveLegalBundle(res.documents, res.bundleVersion);
        }
      })
      .catch(() => undefined);
  }, []);

  const activeAndroidFlavor = useMemo(() => getActiveAndroidAppFlavor(), []);

  useEffect(() => {
    applyAndroidAppManifestToDocument(
      activeAndroidFlavor,
      data?.brandAbout?.brandName || publicBrandAbout?.brandName
    );
  }, [activeAndroidFlavor, data?.brandAbout?.brandName, publicBrandAbout?.brandName]);

  // Restore / verify session on mount without forcing an intermediate loading screen when cached
  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    const hadCachedUser = Boolean(initialBootSession.user && initialBootSession.data);
    apiRequest<{ user: UserAccount }>('/api/auth/me')
      .then(async ({ user }) => {
        setCurrentUser(user);
        if (!hadCachedUser || initialBootSession.user?.id !== user.id || initialBootSession.user?.role !== user.role) {
          const resolved = resolveDefaultTabForUser(user, activeAndroidFlavor);
          setActiveTab(resolved.tab);
          setOwnerAdminMode(resolved.ownerAdmin);
          setSelectedStudioId(user.role === 'owner' ? 'all' : user.studioId || 'all');
        }
        setPushPermission(getNotificationPermissionState());
        if (shouldShowFirstLoginPushPrompt(user)) {
          setShowStaffPushPrompt(true);
        }
        await loadAppState(user);
      })
      .catch(() => {
        const cached = loadCachedState<{ user: UserAccount; state: AppStateData }>();
        if (!navigator.onLine && cached?.data) {
          setCurrentUser(cached.data.user);
          setData(cached.data.state);
          if (!hadCachedUser) {
            const resolved = resolveDefaultTabForUser(cached.data.user, activeAndroidFlavor);
            setActiveTab(resolved.tab);
            setOwnerAdminMode(resolved.ownerAdmin);
          }
        } else {
          setAuthToken(null);
          setCurrentUser(null);
          setData(null);
        }
      })
      .finally(() => setAuthChecked(true));
  }, [loadAppState, activeAndroidFlavor, initialBootSession]);

  // Real-time WebSocket connection
  const currentUserId = currentUser?.id;
  useEffect(() => {
    if (!currentUserId) return;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { event: string; payload: unknown };
          const activeUser = currentUserRef.current;
          if (msg.event === 'booking:created') {
            const bk = msg.payload as Booking;
            setData((prev) =>
              prev && !prev.bookings.some((x) => x.id === bk.id)
                ? { ...prev, bookings: [bk, ...prev.bookings] }
                : prev
            );

            if (
              activeUser &&
              isStaffRole(activeUser.role) &&
              isBookingRelevantForStaff(activeUser, bk) &&
              bk.createdByUserId !== activeUser.id
            ) {
              const studio = dataRef.current?.studios.find((s) => s.id === bk.studioId);
              const alert = formatNewBookingAlert(bk, studio?.name);
              setPushToast({
                id: `bk-toast-${bk.id}`,
                channel: 'push',
                recipientName: activeUser.name,
                recipientContact: bk.clientName,
                clientId: bk.clientId,
                subject: alert.title,
                messagePreview: alert.body,
                cabinetLink: '/',
                status: 'delivered',
                sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
              });
              void showStaffSystemNotification({
                title: alert.title,
                body: alert.body,
                tag: `booking-${bk.id}`,
                bookingId: bk.id,
                onFocusClick: () => {
                  setActiveTab(
                    activeUser.role === 'trainer' ? 'trainer_portal' : 'schedule'
                  );
                },
              });
            }
          } else if (msg.event === 'booking:updated') {
            const bk = msg.payload as Booking;
            setData((prev) =>
              prev
                ? { ...prev, bookings: prev.bookings.map((x) => (x.id === bk.id ? bk : x)) }
                : prev
            );
          } else if (msg.event === 'booking:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? { ...prev, bookings: prev.bookings.filter((x) => x.id !== payload.id) }
                : prev
            );
          } else if (msg.event === 'schedule:created') {
            const sch = msg.payload as TrainerSchedule;
            if (activeUser?.role === 'trainer' && sch.trainerId !== activeUser.id) return;
            setData((prev) =>
              prev && !prev.schedules.some((s) => s.id === sch.id)
                ? { ...prev, schedules: [...prev.schedules, sch] }
                : prev
            );
          } else if (msg.event === 'schedule:updated') {
            const sch = msg.payload as TrainerSchedule;
            setData((prev) => {
              if (!prev) return prev;
              if (activeUser?.role === 'trainer' && sch.trainerId !== activeUser.id) {
                return { ...prev, schedules: prev.schedules.filter((s) => s.id !== sch.id) };
              }
              const exists = prev.schedules.some((s) => s.id === sch.id);
              return {
                ...prev,
                schedules: exists
                  ? prev.schedules.map((s) => (s.id === sch.id ? sch : s))
                  : [...prev.schedules, sch],
              };
            });
          } else if (msg.event === 'schedule:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? { ...prev, schedules: prev.schedules.filter((s) => s.id !== payload.id) }
                : prev
            );
          } else if (msg.event === 'schedules:batch-updated') {
            const payload = msg.payload as { schedules?: TrainerSchedule[] };
            if (!Array.isArray(payload.schedules)) return;
            const nextList =
              activeUser?.role === 'trainer'
                ? payload.schedules.filter((s) => s.trainerId === activeUser.id)
                : payload.schedules;
            setData((prev) => (prev ? { ...prev, schedules: nextList } : prev));
          } else if (msg.event === 'equipment:updated') {
            const dev = msg.payload as EquipmentDevice;
            syncEquipmentStandbyFromServer(dev);
            setData((prev) =>
              prev
                ? { ...prev, equipment: prev.equipment.map((x) => (x.id === dev.id ? dev : x)) }
                : prev
            );
          } else if (msg.event === 'hardware:telemetry') {
            const pkt = msg.payload as LiveHardwarePacket;
            ingestHardwarePacket(pkt);
          } else if (msg.event === 'studio:updated') {
            const st = msg.payload as Studio;
            setData((prev) => {
              if (!prev) return prev;
              const exists = prev.studios.some((s) => s.id === st.id);
              return {
                ...prev,
                studios: exists
                  ? prev.studios.map((s) => (s.id === st.id ? st : s))
                  : [...prev.studios, st],
              };
            });
          } else if (msg.event === 'studio:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    studios: prev.studios.filter((s) => s.id !== payload.id),
                    schedules: prev.schedules.filter((sch) => sch.studioId !== payload.id),
                    reviews: (prev.reviews || []).filter(
                      (r) => !(r.targetType === 'studio' && r.targetId === payload.id)
                    ),
                  }
                : prev
            );
            setSelectedStudioId((curr) => (curr === payload.id ? 'all' : curr));
          } else if (msg.event === 'brand-about:updated') {
            const ba = msg.payload as BrandAboutInfo;
            setPublicBrandAbout(ba);
            saveCachedPublicBrand(ba);
            setData((prev) => (prev ? { ...prev, brandAbout: ba } : prev));
          } else if (msg.event === 'review:updated') {
            const rev = msg.payload as RatingReview;
            setData((prev) => {
              if (!prev) return prev;
              const list = prev.reviews || [];
              const exists = list.some((r) => r.id === rev.id);
              return {
                ...prev,
                reviews: exists
                  ? list.map((r) => (r.id === rev.id ? rev : r))
                  : [rev, ...list],
              };
            });
          } else if (msg.event === 'review:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    reviews: (prev.reviews || []).filter((r) => r.id !== payload.id),
                  }
                : prev
            );
          } else if (msg.event === 'subscription-plan:updated') {
            const plan = msg.payload as SubscriptionPlan;
            setData((prev) => {
              if (!prev) return prev;
              const viewerRole = activeUser?.role;
              const isViewerClientOrTrainer = viewerRole === 'client' || viewerRole === 'trainer';
              if (isViewerClientOrTrainer && !plan.active) {
                return {
                  ...prev,
                  subscriptionPlans: prev.subscriptionPlans.filter((p) => p.id !== plan.id),
                };
              }
              const exists = prev.subscriptionPlans.some((p) => p.id === plan.id);
              return {
                ...prev,
                subscriptionPlans: exists
                  ? prev.subscriptionPlans.map((p) => (p.id === plan.id ? plan : p))
                  : [...prev.subscriptionPlans, plan],
              };
            });
          } else if (msg.event === 'subscription-plan:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    subscriptionPlans: prev.subscriptionPlans.filter((p) => p.id !== payload.id),
                  }
                : prev
            );
          } else if (msg.event === 'client-subscription:created') {
            const sub = msg.payload as ClientSubscription;
            setData((prev) => {
              if (!prev) return prev;
              if (activeUser?.role === 'client') {
                const myClientId = prev.clients[0]?.id;
                if (myClientId && sub.clientId !== myClientId) return prev;
              }
              if (prev.clientSubscriptions.some((s) => s.id === sub.id)) return prev;
              return { ...prev, clientSubscriptions: [sub, ...prev.clientSubscriptions] };
            });
          } else if (msg.event === 'client-subscription:updated') {
            const sub = msg.payload as ClientSubscription;
            setData((prev) => {
              if (!prev) return prev;
              if (activeUser?.role === 'client') {
                const myClientId = prev.clients[0]?.id;
                if (myClientId && sub.clientId !== myClientId) return prev;
              }
              const exists = prev.clientSubscriptions.some((s) => s.id === sub.id);
              return {
                ...prev,
                clientSubscriptions: exists
                  ? prev.clientSubscriptions.map((s) => (s.id === sub.id ? sub : s))
                  : [sub, ...prev.clientSubscriptions],
              };
            });
          } else if (msg.event === 'client-subscription:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    clientSubscriptions: prev.clientSubscriptions.filter((s) => s.id !== payload.id),
                  }
                : prev
            );
          } else if (msg.event === 'notification:push') {
            const log = msg.payload as NotificationLog;
            setData((prev) =>
              prev && !prev.notificationLogs.some((n) => n.id === log.id)
                ? { ...prev, notificationLogs: [log, ...prev.notificationLogs] }
                : prev
            );
            const skipStaffDuplicate =
              Boolean(activeUser && isStaffRole(activeUser.role)) &&
              log.subject === 'Онлайн-запись по ссылке';
            if (!skipStaffDuplicate) {
              setPushToast(log);
              void showStaffSystemNotification({
                title: log.subject,
                body: log.messagePreview,
                tag: `nlog-${log.id}`,
              });
            }
          } else if (msg.event === 'messenger:message') {
            const mmsg = msg.payload as MessengerMessage;
            const viewer = currentUserRef.current;
            setData((prev) => {
              if (!prev) return prev;
              if (
                viewer &&
                (viewer.role === 'client' || viewer.role === 'trainer') &&
                mmsg.clientId !== 'general_chat' &&
                !prev.clients.some((c) => c.id === mmsg.clientId)
              ) {
                return prev;
              }
              const existing = prev.messengerMessages || [];
              if (existing.some((x) => x.id === mmsg.id)) return prev;
              return { ...prev, messengerMessages: [...existing, mmsg] };
            });
          } else if (msg.event === 'messenger:read') {
            const payload = msg.payload as { clientId?: string };
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    messengerMessages: (prev.messengerMessages || []).map((m) =>
                      !payload.clientId || m.clientId === payload.clientId
                        ? { ...m, readByAdmin: true }
                        : m
                    ),
                  }
                : prev
            );
          } else if (msg.event === 'trainer-post:updated') {
            const post = msg.payload as TrainerBlogPost;
            setData((prev) => {
              if (!prev) return prev;
              const existing = prev.trainerPosts || [];
              const has = existing.some((p) => p.id === post.id);
              return {
                ...prev,
                trainerPosts: has
                  ? existing.map((p) => (p.id === post.id ? post : p))
                  : [post, ...existing],
              };
            });
          } else if (msg.event === 'trainer-post:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    trainerPosts: (prev.trainerPosts || []).filter(
                      (p) => p.id !== payload.id
                    ),
                  }
                : prev
            );
          } else if (msg.event === 'system:domain-updated') {
            const payload = msg.payload as { publicDomainUrl?: string };
            setData((prev) =>
              prev ? { ...prev, publicDomainUrl: payload.publicDomainUrl || '' } : prev
            );
          } else if (msg.event === 'clients:bulk-imported') {
            if (activeUser && activeUser.role !== 'client') {
              void loadAppState(activeUser);
            }
          } else if (msg.event === 'exercise:updated') {
            const ex = msg.payload as Exercise;
            setData((prev) => {
              if (!prev) return prev;
              const exists = prev.exercises.some((item) => item.id === ex.id);
              return {
                ...prev,
                exercises: exists
                  ? prev.exercises.map((item) => (item.id === ex.id ? ex : item))
                  : [ex, ...prev.exercises],
              };
            });
          } else if (msg.event === 'exercise:hidden') {
            const payload = msg.payload as { id?: string; createdByUserId?: string };
            if (!payload.id) return;
            const canStillSee =
              activeUser?.role === 'owner' ||
              activeUser?.role === 'admin' ||
              (activeUser?.role === 'trainer' &&
                payload.createdByUserId === activeUser.id);
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    exercises: canStillSee
                      ? prev.exercises.map((item) =>
                          item.id === payload.id
                            ? { ...item, visibility: 'hidden' }
                            : item
                        )
                      : prev.exercises.filter((item) => item.id !== payload.id),
                  }
                : prev
            );
          } else if (msg.event === 'exercise:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    exercises: prev.exercises.filter((item) => item.id !== payload.id),
                    programs: prev.programs.map((prog) => ({
                      ...prog,
                      exerciseIds: prog.exerciseIds.filter((eid) => eid !== payload.id),
                    })),
                  }
                : prev
            );
          } else if (msg.event === 'program:updated') {
            const prog = msg.payload as WorkoutProgram;
            if (!prog || !prog.id) return;
            setData((prev) => {
              if (!prev) return prev;
              const exists = prev.programs.some((item) => item.id === prog.id);
              return {
                ...prev,
                programs: exists
                  ? prev.programs.map((item) => (item.id === prog.id ? prog : item))
                  : [prog, ...prev.programs],
              };
            });
          } else if (msg.event === 'program:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    programs: prev.programs.filter((item) => item.id !== payload.id),
                  }
                : prev
            );
          } else if (msg.event === 'user:access-revoked') {
            const payload = msg.payload as { userId?: string; reason?: string };
            if (payload.userId && payload.userId === activeUser?.id) {
              setAuthToken(null);
              setCurrentUser(null);
              setData(null);
              setOwnerAdminMode(false);
              setShowSettings(false);
              setShowStaffPushPrompt(false);
              setSessionNotice(
                payload.reason ||
                  'Доступ к приложению отозван владельцем или администратором (увольнение или сброс пароля).'
              );
            }
          } else if (msg.event === 'user:updated') {
            const raw = msg.payload as UserAccount | { user?: UserAccount };
            const u = ('user' in raw && raw.user ? raw.user : raw) as UserAccount;
            if (!u || !u.id) return;
            setData((prev) => {
              if (!prev) return prev;
              const exists = prev.users.some((item) => item.id === u.id);
              return {
                ...prev,
                users: exists
                  ? prev.users.map((item) => (item.id === u.id ? u : item))
                  : [...prev.users, u],
              };
            });
            if (u.id === activeUser?.id) {
              setCurrentUser(u);
            }
          } else if (msg.event === 'client:updated') {
            const rawCl = msg.payload as ClientProfile;
            if (!rawCl || !rawCl.id) return;
            const viewer = currentUserRef.current;
            const cl: ClientProfile =
              viewer?.role === 'trainer'
                ? {
                    ...rawCl,
                    userId: undefined,
                    telegramChatId: undefined,
                    maxUserId: undefined,
                    maxChatId: undefined,
                    vkUserId: undefined,
                  }
                : rawCl;
            setData((prev) => {
              if (!prev) return prev;
              const exists = prev.clients.some((c) => c.id === cl.id);
              return exists
                ? {
                    ...prev,
                    clients: prev.clients.map((c) => (c.id === cl.id ? cl : c)),
                  }
                : prev;
            });
          } else if (msg.event === 'client:created') {
            const rawCl = msg.payload as ClientProfile;
            if (!rawCl || !rawCl.id) return;
            const viewer = currentUserRef.current;
            if (!viewer || viewer.role === 'client') return;
            if (
              viewer.role === 'trainer' &&
              rawCl.assignedTrainerId !== viewer.id &&
              !(Array.isArray(rawCl.guestTrainerIds) && rawCl.guestTrainerIds.includes(viewer.id))
            ) {
              return;
            }
            const cl: ClientProfile =
              viewer.role === 'trainer'
                ? {
                    ...rawCl,
                    userId: undefined,
                    telegramChatId: undefined,
                    maxUserId: undefined,
                    maxChatId: undefined,
                    vkUserId: undefined,
                  }
                : rawCl;
            setData((prev) => {
              if (!prev) return prev;
              if (prev.clients.some((c) => c.id === cl.id)) return prev;
              return {
                ...prev,
                clients: [cl, ...prev.clients],
              };
            });
          } else if (msg.event === 'client:transferred') {
            if (currentUserRef.current) {
              loadAppState(currentUserRef.current);
            }
          } else if (msg.event === 'service:updated') {
            const srv = msg.payload as ServiceItem;
            setData((prev) => {
              if (!prev) return prev;
              const exists = prev.services.some((s) => s.id === srv.id);
              return {
                ...prev,
                services: exists
                  ? prev.services.map((s) => (s.id === srv.id ? srv : s))
                  : [...prev.services, srv],
              };
            });
          } else if (msg.event === 'service:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    services: prev.services.filter((s) => s.id !== payload.id),
                  }
                : prev
            );
          } else if (msg.event === 'promo:updated') {
            const pr = msg.payload as PromoCode;
            if (!pr?.id) return;
            setData((prev) => {
              if (!prev) return prev;
              const exists = prev.promos.some((p) => p.id === pr.id);
              return {
                ...prev,
                promos: exists
                  ? prev.promos.map((p) => (p.id === pr.id ? pr : p))
                  : [pr, ...prev.promos],
              };
            });
          } else if (msg.event === 'promo:deleted') {
            const payload = msg.payload as { id?: string };
            if (!payload.id) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    promos: prev.promos.filter((p) => p.id !== payload.id),
                  }
                : prev
            );
          } else if (msg.event === 'client:status-updated') {
            const payload = msg.payload as {
              id?: string;
              clientStatus?: ClientActivityStatus;
            };
            if (!payload.id || !payload.clientStatus) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    clients: prev.clients.map((c) =>
                      c.id === payload.id
                        ? { ...c, clientStatus: payload.clientStatus }
                        : c
                    ),
                  }
                : prev
            );
          } else if (msg.event === 'client:posture-updated') {
            const payload = msg.payload as {
              clientId?: string;
              postureAssessments?: ClientProfile['postureAssessments'];
            };
            if (!payload.clientId || !Array.isArray(payload.postureAssessments)) return;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    clients: prev.clients.map((c) =>
                      c.id === payload.clientId
                        ? { ...c, postureAssessments: payload.postureAssessments }
                        : c
                    ),
                  }
                : prev
            );
          } else if (msg.event === 'legal:accepted' || msg.event === 'legal:updated') {
            const rec = msg.payload as LegalAcceptanceRecord;
            if (!rec?.id) return;
            setData((prev) => {
              if (!prev) return prev;
              const viewer = currentUserRef.current;
              if (viewer && viewer.role !== 'owner' && rec.userId !== viewer.id) {
                return prev;
              }
              const list = prev.legalAcceptances || [];
              const exists = list.some((item) => item.id === rec.id);
              return {
                ...prev,
                legalAcceptances: exists
                  ? list.map((item) => (item.id === rec.id ? rec : item))
                  : [rec, ...list],
              };
            });
          } else if (msg.event === 'legal-docs:updated') {
            const payload = msg.payload as {
              documents?: LegalAgreementDoc[];
              bundleVersion?: string;
            };
            if (!payload || !Array.isArray(payload.documents)) return;
            setActiveLegalBundle(payload.documents, payload.bundleVersion);
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    legalDocuments: payload.documents,
                    legalBundleVersion: payload.bundleVersion || prev.legalBundleVersion,
                  }
                : prev
            );
          }
        } catch {
          // Ignore malformed WS message
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [currentUserId]);

  const handleLoginSuccess = async (user: UserAccount) => {
    setSessionNotice('');
    setCurrentUser(user);
    const resolved = resolveDefaultTabForUser(user, activeAndroidFlavor);
    setActiveTab(resolved.tab);
    setOwnerAdminMode(resolved.ownerAdmin);
    setSelectedStudioId(user.role === 'owner' ? 'all' : user.studioId || 'all');
    const perm = getNotificationPermissionState();
    setPushPermission(perm);
    if (shouldShowFirstLoginPushPrompt(user)) {
      setShowStaffPushPrompt(true);
    }
    await loadAppState(user);
  };

  const handleLogout = () => {
    if (data?.brandAbout) {
      setPublicBrandAbout(data.brandAbout);
    }
    setActiveSessionBanner({
      active: false,
      clientName: '',
      programTitle: '',
      exerciseTitle: '',
      sessionElapsedSec: 0,
      isRunning: false,
    });
    setAuthToken(null);
    setCurrentUser(null);
    setData(null);
    setOwnerAdminMode(false);
    setShowStaffPushPrompt(false);
    setSessionNotice('');
  };

  useEffect(() => {
    if (!activeSessionBanner.active) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [activeSessionBanner.active]);

  const unreadMessagesCount = useMemo(
    () =>
      (data?.messengerMessages || []).filter(
        (m) => m.direction === 'inbound' && !m.readByAdmin
      ).length,
    [data?.messengerMessages]
  );

  const unreadLegalCount = useMemo(
    () =>
      (data?.legalAcceptances || []).filter(
        (r) => r.ownerNotificationStatus !== 'read_by_owner'
      ).length,
    [data?.legalAcceptances]
  );

  const isOwnerAdminPreview = Boolean(currentUser?.role === 'owner' && ownerAdminMode);

  const effectiveStudioId = useMemo(() => {
    if (!isOwnerAdminPreview) return selectedStudioId;
    if (selectedStudioId !== 'all' && data?.studios.some((s) => s.id === selectedStudioId)) {
      return selectedStudioId;
    }
    return currentUser?.studioId || data?.studios[0]?.id || 'all';
  }, [isOwnerAdminPreview, selectedStudioId, data?.studios, currentUser?.studioId]);

  const effectiveUser = useMemo<UserAccount | null>(() => {
    if (!currentUser) return null;
    if (!isOwnerAdminPreview) return currentUser;
    return {
      ...currentUser,
      role: 'admin',
      studioId: effectiveStudioId === 'all' ? currentUser.studioId ?? null : effectiveStudioId,
    };
  }, [currentUser, isOwnerAdminPreview, effectiveStudioId]);

  const navItems = useMemo(() => {
    if (!effectiveUser) return [];
    const role = effectiveUser.role;
    const all: {
      id: NavTab;
      label: string;
      badge?: number;
      dividerBefore?: boolean;
      icon: React.ComponentType<{ className?: string }>;
      roles: UserAccount['role'][];
    }[] = [
      { id: 'overview', label: 'Обзор и аналитика', icon: BarChart3, roles: ['owner', 'admin'] },
      { id: 'schedule', label: 'Расписание и записи', icon: CalendarClock, roles: ['owner', 'admin'] },
      { id: 'online_booking', label: 'Онлайн-запись', icon: QrCode, roles: ['owner', 'admin'] },
      { id: 'trainer_schedule', label: 'График и записи', icon: CalendarClock, roles: ['trainer'] },
      { id: 'trainer_clients', label: 'Мои клиенты', icon: Users, roles: ['trainer'] },
      {
        id: 'trainer_chat',
        label: 'Общий чат с клиентами',
        badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined,
        icon: MessageSquare,
        roles: ['trainer'],
      },
      { id: 'trainer_exercises', label: 'База упражнений', icon: Dumbbell, roles: ['trainer'] },
      { id: 'trainer_programs', label: 'Программы', icon: ClipboardList, roles: ['trainer'] },
      { id: 'trainer_blog', label: 'Блог для соцсетей', icon: Newspaper, roles: ['trainer'] },
      { id: 'trainer_history', label: 'Проведённые', icon: History, roles: ['trainer'] },
      { id: 'trainer_profile', label: 'Мой профиль (О себе)', icon: UserCheck, roles: ['trainer'] },
      {
        id: 'session',
        label: 'Тренировочная сессия',
        dividerBefore: role === 'trainer',
        icon: Activity,
        roles: ['owner', 'admin', 'trainer'],
      },
      { id: 'exercises', label: 'База упражнений', icon: Dumbbell, roles: ['owner', 'admin'] },
      { id: 'clients', label: 'База клиентов', icon: Users, roles: ['owner', 'admin'] },
      { id: 'equipment', label: 'Оборудование BLE', icon: Cpu, roles: ['owner', 'admin', 'trainer'] },
      { id: 'services', label: 'Услуги и абонементы', icon: TicketPercent, roles: ['owner', 'admin'] },
      {
        id: 'notifications',
        label: 'Рассылки и чаты',
        badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined,
        icon: Send,
        roles: ['owner', 'admin'],
      },
      {
        id: 'trainer_portal',
        label: 'Приложение тренера (PWA)',
        dividerBefore: role === 'owner',
        icon: ClipboardList,
        roles: ['owner'],
      },
      { id: 'client_portal', label: 'Кабинет клиента (PWA)', icon: Smartphone, roles: ['client', 'owner'] },
      {
        id: 'faq',
        label: 'FAQ и инструкция',
        dividerBefore: true,
        icon: HelpCircle,
        roles: ['owner', 'admin', 'trainer', 'client'],
      },
      {
        id: 'legal_docs',
        label: 'Юридические соглашения',
        badge: role === 'owner' && unreadLegalCount > 0 ? unreadLegalCount : undefined,
        icon: Scale,
        roles: ['owner', 'admin', 'trainer', 'client'],
      },
    ];
    return all.filter((item) => item.roles.includes(role));
  }, [effectiveUser, unreadMessagesCount, unreadLegalCount]);

  // Enforce strict role boundaries on activeTab
  useEffect(() => {
    if (!effectiveUser) return;
    if (!navItems.some((n) => n.id === activeTab)) {
      setActiveTab(ROLE_DEFAULT_TAB[effectiveUser.role]);
    }
  }, [effectiveUser, navItems, activeTab]);

  if (publicBookingMode) {
    return (
      <PublicBookingView
        onExitToLogin={() => {
          setPublicBookingMode(false);
          if (window.location.search.includes('book=1')) {
            window.history.replaceState({}, '', '/');
          }
        }}
      />
    );
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center st-canvas text-sm st-muted">
        Загрузка системы студии...
      </div>
    );
  }

  if (!currentUser || !data || !effectiveUser) {
    return (
      <LoginView
        sessionNotice={sessionNotice}
        brandAbout={data?.brandAbout || publicBrandAbout}
        styleTheme={styleTheme}
        onOpenPublicBooking={() => setPublicBookingMode(true)}
        onSuccess={handleLoginSuccess}
      />
    );
  }

  const activeNavMeta = navItems.find((n) => n.id === activeTab);

  const isSessionTab = activeTab === 'session';

  return (
    <div
      className={`flex flex-col st-canvas ${
        isSessionTab ? 'min-h-screen lg:h-screen lg:overflow-hidden' : 'min-h-screen'
      }`}
    >
      <div className="st-ornament-bar shrink-0" />
      <div className="flex flex-1 min-h-0">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-[264px] shrink-0 st-surface border-r st-border flex flex-col transition-all duration-200 ${
          sidebarCollapsed ? 'lg:w-[68px]' : 'lg:w-[264px]'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="flex flex-col overflow-y-auto overflow-x-hidden">
          {/* Brand */}
          <div
            className={`h-14 border-b st-border flex items-center shrink-0 gap-2 ${
              sidebarCollapsed ? 'px-4 lg:px-2 lg:justify-center' : 'px-4 justify-between'
            }`}
          >
            <div className="flex items-center min-w-0">
              {sidebarCollapsed ? (
                <div className="w-8 h-8 rounded-lg bg-white border st-border p-1 flex items-center justify-center shrink-0">
                  <img
                    src={
                      data.brandAbout?.logoIconUrl ||
                      data.brandAbout?.logoUrl ||
                      '/assets/aistudio/logo_icon_etalon.png'
                    }
                    alt={data.brandAbout?.brandName || 'ЭТАЛОН ПРАВИЛО'}
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="h-9 rounded-lg bg-white border st-border px-2 py-0.5 flex items-center justify-center min-w-0 max-w-[196px]">
                  <img
                    src={data.brandAbout?.logoUrl || '/assets/aistudio/logo_full_etalon.png'}
                    alt={data.brandAbout?.brandName || 'ЭТАЛОН ПРАВИЛО'}
                    className="h-full w-auto max-w-full object-contain"
                  />
                </div>
              )}
            </div>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="Свернуть боковое меню"
                aria-label="Свернуть боковое меню"
                className="hidden lg:inline-flex p-1.5 rounded-lg st-muted hover:opacity-85 cursor-pointer shrink-0"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Owner Mode Switch (Owner can preview Studio Admin role) */}
          {currentUser.role === 'owner' && (
            <div className={`pt-3 space-y-2 ${sidebarCollapsed ? 'px-3 lg:px-2' : 'px-4'}`}>
              <button
                type="button"
                title={
                  ownerAdminMode
                    ? 'Предпросмотр: Администратор студии (нажмите для возврата в режим Владельца)'
                    : 'Режим: Владелец сети (нажмите для предпросмотра режима Администратора студии)'
                }
                onClick={() => {
                  const next = !ownerAdminMode;
                  setOwnerAdminMode(next);
                  if (next) {
                    if (
                      selectedStudioId === 'all' ||
                      !data.studios.some((s) => s.id === selectedStudioId)
                    ) {
                      const fallbackStudio =
                        currentUser.studioId &&
                        data.studios.some((s) => s.id === currentUser.studioId)
                          ? currentUser.studioId
                          : data.studios[0]?.id;
                      if (fallbackStudio) setSelectedStudioId(fallbackStudio);
                    }
                    setActiveTab('schedule');
                  } else {
                    setSelectedStudioId('all');
                    setActiveTab('overview');
                  }
                }}
                className={`w-full py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  sidebarCollapsed ? 'px-3 lg:px-0 lg:text-center' : 'px-3 text-left'
                } ${
                  ownerAdminMode
                    ? 'st-accent-soft border-current font-semibold'
                    : 'st-border st-muted hover:opacity-90'
                }`}
              >
                <span className={sidebarCollapsed ? 'lg:hidden' : ''}>
                  {ownerAdminMode ? 'Режим: Администратор студии' : 'Режим: Владелец сети'}
                </span>
                {sidebarCollapsed && (
                  <span className="hidden lg:inline font-mono text-[11px] font-bold">
                    {ownerAdminMode ? 'АДМ' : 'ВЛД'}
                  </span>
                )}
              </button>

              {ownerAdminMode && !sidebarCollapsed && data.studios.length > 0 && (
                <div className="space-y-1">
                  <label
                    htmlFor="owner-admin-preview-studio"
                    className="block text-[10px] font-medium st-muted px-0.5"
                  >
                    Студия предпросмотра:
                  </label>
                  <select
                    id="owner-admin-preview-studio"
                    value={effectiveStudioId}
                    onChange={(e) => setSelectedStudioId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border st-border st-surface text-xs font-medium focus:outline-none cursor-pointer"
                  >
                    {data.studios.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} ({st.city})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Menu Tabs */}
          <nav className={`p-3 space-y-1 ${sidebarCollapsed ? 'lg:px-2' : ''}`}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <React.Fragment key={item.id}>
                  {item.dividerBefore && <div className="my-2 border-t st-border" />}
                  <button
                    type="button"
                    title={item.label}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
                    } ${
                      active
                        ? 'st-accent-bg shadow-sm'
                        : 'st-muted hover:opacity-90'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className={`truncate ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                        {item.label}
                      </span>
                    </span>
                    {item.badge && !sidebarCollapsed && (
                      <span className={`font-mono text-[11px] font-bold ${active ? 'text-white' : 'st-accent-text'}`}>
                        +{item.badge}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>

          {/* Profile & Actions (placed right below FAQ & Legal menu block) */}
          <div className={`p-3 border-t st-border space-y-2 shrink-0 ${sidebarCollapsed ? 'lg:px-2' : ''}`}>
            <div
              className={`px-2 py-1.5 flex items-center gap-2.5 ${
                sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
              }`}
            >
              <div
                title={`${currentUser.name} (${
                  isOwnerAdminPreview ? 'Администратор (предпросмотр)' : ROLE_TITLES[currentUser.role]
                })`}
                className="shrink-0"
              >
                <ClientAvatar
                  name={currentUser.name}
                  avatarUrl={
                    currentUser.avatarUrl ||
                    (currentUser.role === 'client' ? data?.clients[0]?.avatarUrl : undefined) ||
                    currentUser.trainerProfile?.photoUrl
                  }
                  size="xs"
                  className="w-8 h-8"
                />
              </div>
              <div className={`min-w-0 flex-1 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                <div className="text-xs font-semibold truncate">{currentUser.name}</div>
                <div className="text-[11px] st-muted truncate">
                  {isOwnerAdminPreview ? 'Администратор (предпросмотр)' : ROLE_TITLES[currentUser.role]}
                </div>
              </div>
            </div>

            <div className={`grid grid-cols-2 gap-1.5 ${sidebarCollapsed ? 'lg:grid-cols-1' : ''}`}>
              <button
                type="button"
                title="Настройки"
                onClick={() => setShowSettings(true)}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border st-border text-xs font-medium hover:opacity-85 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Настройки</span>
              </button>
              <button
                type="button"
                title="Выйти"
                onClick={handleLogout}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border st-border text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Выйти</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Bar (3-zone contract) */}
        <header className="h-14 px-4 sm:px-5 st-surface border-b st-border flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border st-border"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              title={sidebarCollapsed ? 'Развернуть боковое меню' : 'Свернуть боковое меню'}
              aria-label={sidebarCollapsed ? 'Развернуть боковое меню' : 'Свернуть боковое меню'}
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border st-border text-xs font-medium st-muted hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
              <span>{sidebarCollapsed ? 'Меню' : 'Свернуть'}</span>
            </button>
            <h1 className="font-display text-lg sm:text-xl font-bold truncate">
              {activeNavMeta?.label || 'Рабочее пространство'}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div
              className="inline-flex items-center gap-1 rounded-lg border st-border st-surface-muted px-1.5 py-1 text-xs shrink-0"
              title={`Размер шрифта на вкладке «${activeNavMeta?.label || 'текущая'}»`}
            >
              <Type className="w-3.5 h-3.5 st-accent-text shrink-0" />
              <span className="hidden xl:inline text-[11px] st-muted mr-0.5">Шрифт:</span>
              <button
                type="button"
                disabled={currentTabFontScale <= MIN_FONT_SCALE}
                onClick={() => updateTabFontScale(activeTab, currentTabFontScale - FONT_SCALE_STEP)}
                title="Уменьшить шрифт на этой вкладке"
                aria-label="Уменьшить шрифт на этой вкладке"
                className="p-0.5 rounded hover:opacity-80 disabled:opacity-35 cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => updateTabFontScale(activeTab, DEFAULT_FONT_SCALE)}
                title="Сбросить масштаб шрифта вкладки на 100%"
                className="min-w-[36px] text-center font-mono text-[11px] font-semibold tabular-nums cursor-pointer"
              >
                {Math.round(currentTabFontScale * 100)}%
              </button>
              <button
                type="button"
                disabled={currentTabFontScale >= MAX_FONT_SCALE}
                onClick={() => updateTabFontScale(activeTab, currentTabFontScale + FONT_SCALE_STEP)}
                title="Увеличить шрифт на этой вкладке"
                aria-label="Увеличить шрифт на этой вкладке"
                className="p-0.5 rounded hover:opacity-80 disabled:opacity-35 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
            <label className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border st-border st-surface-muted text-xs">
              <Palette className="w-3.5 h-3.5 st-accent-text shrink-0" />
              <select
                aria-label="Культурный стиль оформления"
                value={styleTheme}
                onChange={(e) => handleSelectStyleTheme(e.target.value as StudioStyleTheme)}
                className="bg-transparent text-xs font-medium focus:outline-none cursor-pointer"
              >
                {STYLE_THEME_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {opt.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              title={theme === 'light' ? 'Тёмная палитра' : 'Светлая палитра'}
              className="p-2 rounded-lg border st-border st-surface text-xs cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5 st-gold-text" />}
            </button>
            <span
              className={`hidden xl:inline-flex items-center gap-1.5 text-xs font-mono ${
                wsConnected ? 'st-secondary-text' : 'st-muted'
              }`}
            >
              {wsConnected ? '● Live' : '○ Офлайн'}
            </span>
            {isStaffRole(currentUser.role) && pushPermission === 'default' && (
              <button
                type="button"
                onClick={async () => {
                  const res = await requestStaffPushPermission(currentUser.id);
                  setPushPermission(res);
                }}
                title="Включить Push-уведомления о новых записях"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border st-border st-accent-soft text-xs font-medium hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                <BellRing className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Включить Push</span>
              </button>
            )}
            <PWAInstallButton compact />
          </div>
        </header>

        {/* Active View Content */}
        <main
          className={`flex-1 min-h-0 ${
            isSessionTab
              ? 'p-2.5 sm:p-3 overflow-y-auto lg:overflow-hidden'
              : 'tab-scale-area p-4 sm:p-6 lg:p-8 overflow-y-auto'
          }`}
        >
          {legalSuccessNotice && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
              <span>{legalSuccessNotice}</span>
              <button
                type="button"
                onClick={() => setLegalSuccessNotice('')}
                className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewAnalyticsView
              currentUser={effectiveUser}
              studios={data.studios}
              selectedStudioId={effectiveStudioId}
              onSelectStudio={setSelectedStudioId}
              users={data.users}
              bookings={data.bookings}
              sessions={data.sessions}
              clients={data.clients}
              services={data.services}
              reviews={data.reviews || []}
              brandAbout={data.brandAbout}
              onBrandAboutUpdated={(ba) => {
                setPublicBrandAbout(ba);
                setData((prev) => (prev ? { ...prev, brandAbout: ba } : prev));
              }}
              onStudioAdded={(st) =>
                setData((prev) =>
                  prev && !prev.studios.some((s) => s.id === st.id)
                    ? { ...prev, studios: [...prev.studios, st] }
                    : prev
                )
              }
              onStudioUpdated={(st) =>
                setData((prev) =>
                  prev
                    ? { ...prev, studios: prev.studios.map((s) => (s.id === st.id ? st : s)) }
                    : prev
                )
              }
              onStudioDeleted={(id) => {
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        studios: prev.studios.filter((s) => s.id !== id),
                        schedules: prev.schedules.filter((sch) => sch.studioId !== id),
                        reviews: (prev.reviews || []).filter(
                          (r) => !(r.targetType === 'studio' && r.targetId === id)
                        ),
                      }
                    : prev
                );
                if (selectedStudioId === id) {
                  setSelectedStudioId('all');
                }
              }}
            />
          )}

          {activeTab === 'schedule' && (
            <ScheduleBookingsView
              currentUser={effectiveUser}
              studios={data.studios}
              selectedStudioId={effectiveStudioId}
              users={data.users}
              clients={data.clients}
              services={data.services}
              bookings={data.bookings}
              schedules={data.schedules}
              reviews={data.reviews || []}
              onBookingCreated={(bk) =>
                setData((prev) =>
                  prev && !prev.bookings.some((x) => x.id === bk.id)
                    ? { ...prev, bookings: [bk, ...prev.bookings] }
                    : prev
                )
              }
              onBookingUpdated={(bk) =>
                setData((prev) =>
                  prev
                    ? { ...prev, bookings: prev.bookings.map((x) => (x.id === bk.id ? bk : x)) }
                    : prev
                )
              }
              onBookingDeleted={(id) =>
                setData((prev) =>
                  prev
                    ? { ...prev, bookings: prev.bookings.filter((x) => x.id !== id) }
                    : prev
                )
              }
              onScheduleAdded={(sch) =>
                setData((prev) =>
                  prev && !prev.schedules.some((s) => s.id === sch.id)
                    ? { ...prev, schedules: [...prev.schedules, sch] }
                    : prev
                )
              }
              onScheduleUpdated={(sch) =>
                setData((prev) =>
                  prev
                    ? { ...prev, schedules: prev.schedules.map((s) => (s.id === sch.id ? sch : s)) }
                    : prev
                )
              }
              onScheduleDeleted={(id) =>
                setData((prev) =>
                  prev ? { ...prev, schedules: prev.schedules.filter((s) => s.id !== id) } : prev
                )
              }
              onSchedulesBatchUpdated={(nextSchedules) =>
                setData((prev) => (prev ? { ...prev, schedules: nextSchedules } : prev))
              }
              onStudioUpdated={(st) =>
                setData((prev) =>
                  prev
                    ? { ...prev, studios: prev.studios.map((s) => (s.id === st.id ? st : s)) }
                    : prev
                )
              }
              onStartLiveSession={(bk) => {
                setActiveBookingForSession(bk);
                setActiveTab('session');
              }}
              initialBookingClientRequest={scheduleBookingPrefill}
              onBookingClientRequestConsumed={() => setScheduleBookingPrefill(null)}
            />
          )}

          {(activeTab === 'session' || activeSessionBanner.active) && effectiveUser.role !== 'client' && (
            <div className={activeTab === 'session' ? 'lg:h-full' : 'hidden'}>
              <LiveTrainingSessionView
                currentUser={effectiveUser}
                users={data.users}
                studios={data.studios}
                clients={data.clients}
                exercises={data.exercises}
                programs={data.programs}
                equipment={data.equipment}
                clientSubscriptions={data.clientSubscriptions}
                promos={data.promos}
                activeBooking={activeBookingForSession}
                initialProgramId={activeProgramIdForSession}
                openFinishModalSignal={finishSessionSignal}
                externalFontScale={tabFontScales.session}
                onExternalFontScaleChange={(scale) => updateTabFontScale('session', scale)}
                onActiveSessionStateChange={setActiveSessionBanner}
                onSessionSaved={() => loadAppState(currentUser)}
                onClientUpdated={(cl) =>
                  setData((prev) =>
                    prev
                      ? { ...prev, clients: prev.clients.map((c) => (c.id === cl.id ? cl : c)) }
                      : prev
                  )
                }
                onDeviceUpdated={(dev) =>
                  setData((prev) =>
                    prev
                      ? { ...prev, equipment: prev.equipment.map((d) => (d.id === dev.id ? dev : d)) }
                      : prev
                  )
                }
              />
            </div>
          )}

          {activeTab === 'exercises' && effectiveUser.role !== 'client' && (
            <ExercisesLibraryView
              currentUser={effectiveUser}
              exercises={data.exercises}
              programs={data.programs}
              clients={data.clients}
              readOnly={false}
              onExerciseAdded={(ex) =>
                setData((prev) => {
                  if (!prev) return prev;
                  if (prev.exercises.some((item) => item.id === ex.id)) return prev;
                  return { ...prev, exercises: [ex, ...prev.exercises] };
                })
              }
              onExerciseUpdated={(ex) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        exercises: prev.exercises.map((item) =>
                          item.id === ex.id ? ex : item
                        ),
                      }
                    : prev
                )
              }
              onExerciseDeleted={(id) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        exercises: prev.exercises.filter((item) => item.id !== id),
                        programs: prev.programs.map((prog) => ({
                          ...prog,
                          exerciseIds: prog.exerciseIds.filter((eid) => eid !== id),
                        })),
                      }
                    : prev
                )
              }
              onProgramAdded={(prog) =>
                setData((prev) => {
                  if (!prev) return prev;
                  if (prev.programs.some((item) => item.id === prog.id)) return prev;
                  return { ...prev, programs: [prog, ...prev.programs] };
                })
              }
              onProgramUpdated={(prog) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        programs: prev.programs.map((item) =>
                          item.id === prog.id ? prog : item
                        ),
                      }
                    : prev
                )
              }
              onProgramDeleted={(id) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        programs: prev.programs.filter((item) => item.id !== id),
                      }
                    : prev
                )
              }
              onLaunchProgramInSession={(programId) => {
                setActiveProgramIdForSession(programId);
                setActiveTab('session');
              }}
            />
          )}

          {activeTab === 'clients' && (
            <ClientsDatabaseView
              studios={data.studios}
              selectedStudioId={effectiveStudioId}
              clients={data.clients}
              sessions={data.sessions}
              clientSubscriptions={data.clientSubscriptions}
              users={data.users}
              currentUser={effectiveUser}
              scaleDevice={data.equipment.find((d) => d.type === 'xiaomi_scale')}
              onDeviceUpdated={(dev) =>
                setData((prev) =>
                  prev
                    ? { ...prev, equipment: prev.equipment.map((d) => (d.id === dev.id ? dev : d)) }
                    : prev
                )
              }
              onClientAdded={(cl) =>
                setData((prev) => (prev ? { ...prev, clients: [cl, ...prev.clients] } : prev))
              }
              onSubscriptionUpdated={(sub) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clientSubscriptions: prev.clientSubscriptions.map((s) =>
                          s.id === sub.id ? sub : s
                        ),
                      }
                    : prev
                )
              }
              onSubscriptionDeleted={(id) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clientSubscriptions: prev.clientSubscriptions.filter((s) => s.id !== id),
                      }
                    : prev
                )
              }
              onClientUpdated={(cl) =>
                setData((prev) =>
                  prev
                    ? { ...prev, clients: prev.clients.map((c) => (c.id === cl.id ? cl : c)) }
                    : prev
                )
              }
              onClientTransferred={() => loadAppState(currentUser)}
              onAnthropometryAdded={(clientId, rec) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId
                            ? {
                                ...c,
                                anthropometry: c.anthropometry.some((a) => a.id === rec.id)
                                  ? c.anthropometry
                                  : [...c.anthropometry, rec],
                              }
                            : c
                        ),
                      }
                    : prev
                )
              }
              onAnthropometryUpdated={(clientId, rec) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId
                            ? {
                                ...c,
                                anthropometry: c.anthropometry.map((a) =>
                                  a.id === rec.id ? rec : a
                                ),
                              }
                            : c
                        ),
                      }
                    : prev
                )
              }
              onAnthropometryDeleted={(clientId, recId) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId
                            ? {
                                ...c,
                                anthropometry: c.anthropometry.filter((a) => a.id !== recId),
                              }
                            : c
                        ),
                      }
                    : prev
                )
              }
              onNoteAdded={(clientId, note) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId ? { ...c, notes: [note, ...c.notes] } : c
                        ),
                      }
                    : prev
                )
              }
              onOpenInSession={(clientId) => {
                const cl = data.clients.find((c) => c.id === clientId);
                if (cl) {
                  setActiveBookingForSession({
                    id: '',
                    studioId: cl.studioId,
                    clientId: cl.id,
                    clientName: cl.name,
                    trainerId: cl.assignedTrainerId || currentUser.id,
                    trainerName: cl.assignedTrainerName || currentUser.name,
                    serviceId: data.services[0]?.id || '',
                    serviceName: data.services[0]?.name || 'Сессия',
                    priceRub: 4200,
                    date: new Date().toISOString().slice(0, 10),
                    time: '12:00',
                    durationMin: 60,
                    status: 'in_progress',
                    paymentStatus: 'unpaid',
                    finalAmountRub: 4200,
                    createdAt: new Date().toISOString().slice(0, 10),
                  });
                }
                setActiveTab('session');
              }}
              onBookClient={(cl) => {
                setScheduleBookingPrefill({ clientId: cl.id, nonce: Date.now() });
                setActiveTab('schedule');
              }}
              onClientsBulkChanged={() => loadAppState(currentUser)}
            />
          )}

          {activeTab === 'equipment' && (
            <EquipmentHardwareView
              equipment={data.equipment}
              clients={data.clients}
              onDeviceUpdated={(dev) =>
                setData((prev) =>
                  prev
                    ? { ...prev, equipment: prev.equipment.map((d) => (d.id === dev.id ? dev : d)) }
                    : prev
                )
              }
              onSyncClientReading={async (clientId, payload) => {
                const rec = await apiRequest<ClientProfile['anthropometry'][number]>(
                  `/api/clients/${clientId}/anthropometry`,
                  {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  }
                );
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId
                            ? { ...c, anthropometry: [...c.anthropometry, rec] }
                            : c
                        ),
                      }
                    : prev
                );
              }}
            />
          )}

          {activeTab === 'services' && (
            <ServicesPromosSubsView
              studios={data.studios}
              clients={data.clients}
              services={data.services}
              promos={data.promos}
              subscriptionPlans={data.subscriptionPlans}
              clientSubscriptions={data.clientSubscriptions}
              subscriptionUsages={data.subscriptionUsages}
              onServiceAdded={(srv) =>
                setData((prev) => (prev ? { ...prev, services: [...prev.services, srv] } : prev))
              }
              onServiceUpdated={(srv) =>
                setData((prev) =>
                  prev
                    ? { ...prev, services: prev.services.map((s) => (s.id === srv.id ? srv : s)) }
                    : prev
                )
              }
              onServiceDeleted={(id) =>
                setData((prev) =>
                  prev
                    ? { ...prev, services: prev.services.filter((s) => s.id !== id) }
                    : prev
                )
              }
              onPromoAdded={(pr) =>
                setData((prev) => (prev ? { ...prev, promos: [...prev.promos, pr] } : prev))
              }
              onPromoUpdated={(pr) =>
                setData((prev) =>
                  prev
                    ? { ...prev, promos: prev.promos.map((p) => (p.id === pr.id ? pr : p)) }
                    : prev
                )
              }
              onSubscriptionPlanAdded={(pl) =>
                setData((prev) =>
                  prev ? { ...prev, subscriptionPlans: [...prev.subscriptionPlans, pl] } : prev
                )
              }
              onSubscriptionPlanUpdated={(pl) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        subscriptionPlans: prev.subscriptionPlans.map((item) =>
                          item.id === pl.id ? pl : item
                        ),
                      }
                    : prev
                )
              }
              onSubscriptionPlanDeleted={(id) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        subscriptionPlans: prev.subscriptionPlans.filter((item) => item.id !== id),
                      }
                    : prev
                )
              }
              onSubscriptionIssued={() => loadAppState(currentUser)}
              onSubscriptionUpdated={() => loadAppState(currentUser)}
              onSubscriptionDeleted={() => loadAppState(currentUser)}
              onSubscriptionsBulkCleanup={() => loadAppState(currentUser)}
            />
          )}

          {activeTab === 'online_booking' && (
            <OnlineBookingLinksView
              currentUser={effectiveUser}
              studios={data.studios}
              selectedStudioId={effectiveStudioId}
              clients={data.clients}
              promos={data.promos}
              publicDomainUrl={data.publicDomainUrl}
              onPromoAdded={(pr) =>
                setData((prev) => {
                  if (!prev) return prev;
                  if (prev.promos.some((p) => p.id === pr.id)) return prev;
                  return { ...prev, promos: [pr, ...prev.promos] };
                })
              }
              onPromoUpdated={(pr) =>
                setData((prev) =>
                  prev
                    ? { ...prev, promos: prev.promos.map((p) => (p.id === pr.id ? pr : p)) }
                    : prev
                )
              }
              onPromoDeleted={(id) =>
                setData((prev) =>
                  prev ? { ...prev, promos: prev.promos.filter((p) => p.id !== id) } : prev
                )
              }
              onOpenPublicBookingPreview={(query) => {
                window.history.replaceState({}, '', `/${query}`);
                setPublicBookingMode(true);
              }}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsCenterView
              currentUser={effectiveUser}
              studios={data.studios}
              clients={data.clients}
              bookings={data.bookings}
              clientSubscriptions={data.clientSubscriptions}
              templates={data.templates}
              logs={data.notificationLogs}
              messagingSettings={data.messagingSettings}
              messengerMessages={data.messengerMessages || []}
              birthdayAutomationEnabled={data.birthdayAutomationEnabled}
              publicDomainUrl={data.publicDomainUrl}
              onBirthdayAutomationToggle={(enabled) =>
                setData((prev) =>
                  prev ? { ...prev, birthdayAutomationEnabled: enabled } : prev
                )
              }
              onTemplateAdded={(tpl) =>
                setData((prev) => (prev ? { ...prev, templates: [tpl, ...prev.templates] } : prev))
              }
              onLogsAdded={(newLogs) =>
                setData((prev) =>
                  prev
                    ? { ...prev, notificationLogs: [...newLogs, ...prev.notificationLogs] }
                    : prev
                )
              }
              onMessagingSettingsUpdated={(s) =>
                setData((prev) => (prev ? { ...prev, messagingSettings: s } : prev))
              }
              onMessengerMessageAdded={(mmsg) =>
                setData((prev) => {
                  if (!prev) return prev;
                  const existing = prev.messengerMessages || [];
                  if (existing.some((x) => x.id === mmsg.id)) return prev;
                  return { ...prev, messengerMessages: [...existing, mmsg] };
                })
              }
              onMessengerMarkedRead={(clId) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        messengerMessages: (prev.messengerMessages || []).map((m) =>
                          !clId || m.clientId === clId ? { ...m, readByAdmin: true } : m
                        ),
                      }
                    : prev
                )
              }
            />
          )}

          {(activeTab === 'trainer_portal' || activeTab.startsWith('trainer_')) &&
            effectiveUser.role !== 'admin' &&
            effectiveUser.role !== 'client' && (
            <TrainerMobilePortalView
              currentUser={effectiveUser}
              studios={data.studios}
              users={data.users}
              schedules={data.schedules}
              clients={data.clients}
              bookings={data.bookings}
              sessions={data.sessions}
              exercises={data.exercises}
              programs={data.programs}
              clientSubscriptions={data.clientSubscriptions}
              trainerPosts={data.trainerPosts || []}
              messengerMessages={data.messengerMessages || []}
              reviews={data.reviews || []}
              brandName={data.brandAbout?.brandName}
              publicDomainUrl={data.publicDomainUrl}
              controlledTab={
                activeTab === 'trainer_portal'
                  ? undefined
                  : (activeTab.replace('trainer_', '') as
                      | 'schedule'
                      | 'clients'
                      | 'chat'
                      | 'exercises'
                      | 'programs'
                      | 'blog'
                      | 'history'
                      | 'profile')
              }
              onControlledTabChange={
                activeTab === 'trainer_portal'
                  ? undefined
                  : (nextTab) => setActiveTab(`trainer_${nextTab}` as NavTab)
              }
              onMessengerMessageAdded={(mmsg) =>
                setData((prev) => {
                  if (!prev) return prev;
                  const existing = prev.messengerMessages || [];
                  if (existing.some((x) => x.id === mmsg.id)) return prev;
                  return { ...prev, messengerMessages: [...existing, mmsg] };
                })
              }
              onMessengerMarkedRead={(clId) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        messengerMessages: (prev.messengerMessages || []).map((m) =>
                          !clId || m.clientId === clId ? { ...m, readByAdmin: true } : m
                        ),
                      }
                    : prev
                )
              }
              onClientAdded={(cl) =>
                setData((prev) => {
                  if (!prev) return prev;
                  if (prev.clients.some((c) => c.id === cl.id)) return prev;
                  return { ...prev, clients: [cl, ...prev.clients] };
                })
              }
              scaleDevice={data.equipment.find((d) => d.type === 'xiaomi_scale')}
              onDeviceUpdated={(dev) =>
                setData((prev) =>
                  prev
                    ? { ...prev, equipment: prev.equipment.map((d) => (d.id === dev.id ? dev : d)) }
                    : prev
                )
              }
              onClientUpdated={(cl) =>
                setData((prev) =>
                  prev
                    ? { ...prev, clients: prev.clients.map((c) => (c.id === cl.id ? cl : c)) }
                    : prev
                )
              }
              onClientTransferred={() => loadAppState(currentUser)}
              onCurrentUserUpdated={(u) => {
                setCurrentUser(u);
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        users: prev.users.map((item) => (item.id === u.id ? u : item)),
                      }
                    : prev
                );
              }}
              onUserUpdated={(u) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        users: prev.users.map((item) => (item.id === u.id ? u : item)),
                      }
                    : prev
                )
              }
              onAnthropometryAdded={(clientId, rec) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId
                            ? {
                                ...c,
                                anthropometry: c.anthropometry.some((a) => a.id === rec.id)
                                  ? c.anthropometry
                                  : [...c.anthropometry, rec],
                              }
                            : c
                        ),
                      }
                    : prev
                )
              }
              onAnthropometryUpdated={(clientId, rec) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId
                            ? {
                                ...c,
                                anthropometry: c.anthropometry.map((a) =>
                                  a.id === rec.id ? rec : a
                                ),
                              }
                            : c
                        ),
                      }
                    : prev
                )
              }
              onAnthropometryDeleted={(clientId, recId) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId
                            ? {
                                ...c,
                                anthropometry: c.anthropometry.filter((a) => a.id !== recId),
                              }
                            : c
                        ),
                      }
                    : prev
                )
              }
              onBookingUpdated={(bk) =>
                setData((prev) =>
                  prev
                    ? { ...prev, bookings: prev.bookings.map((x) => (x.id === bk.id ? bk : x)) }
                    : prev
                )
              }
              onExerciseAdded={(ex) =>
                setData((prev) => {
                  if (!prev) return prev;
                  if (prev.exercises.some((item) => item.id === ex.id)) return prev;
                  return { ...prev, exercises: [ex, ...prev.exercises] };
                })
              }
              onExerciseUpdated={(ex) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        exercises: prev.exercises.map((item) =>
                          item.id === ex.id ? ex : item
                        ),
                      }
                    : prev
                )
              }
              onExerciseDeleted={(id) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        exercises: prev.exercises.filter((item) => item.id !== id),
                        programs: prev.programs.map((prog) => ({
                          ...prog,
                          exerciseIds: prog.exerciseIds.filter((eid) => eid !== id),
                        })),
                      }
                    : prev
                )
              }
              onProgramAdded={(prog) =>
                setData((prev) =>
                  prev ? { ...prev, programs: [prog, ...prev.programs] } : prev
                )
              }
              onProgramUpdated={(prog) =>
                setData((prev) =>
                  prev
                    ? { ...prev, programs: prev.programs.map((p) => (p.id === prog.id ? prog : p)) }
                    : prev
                )
              }
              onProgramDeleted={(id) =>
                setData((prev) =>
                  prev ? { ...prev, programs: prev.programs.filter((p) => p.id !== id) } : prev
                )
              }
              onNoteAdded={(clientId, note) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        clients: prev.clients.map((c) =>
                          c.id === clientId ? { ...c, notes: [note, ...c.notes] } : c
                        ),
                      }
                    : prev
                )
              }
              onPostAdded={(post) =>
                setData((prev) => {
                  if (!prev) return prev;
                  const existing = prev.trainerPosts || [];
                  if (existing.some((x) => x.id === post.id)) return prev;
                  return { ...prev, trainerPosts: [post, ...existing] };
                })
              }
              onPostUpdated={(post) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        trainerPosts: (prev.trainerPosts || []).map((p) =>
                          p.id === post.id ? post : p
                        ),
                      }
                    : prev
                )
              }
              onPostDeleted={(id) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        trainerPosts: (prev.trainerPosts || []).filter((p) => p.id !== id),
                      }
                    : prev
                )
              }
              onStartLiveSession={(bk) => {
                setActiveBookingForSession(bk);
                setActiveTab('session');
              }}
              onLaunchProgramInSession={(programId) => {
                setActiveProgramIdForSession(programId);
                setActiveTab('session');
              }}
            />
          )}

          {activeTab === 'client_portal' && effectiveUser.role !== 'admin' && effectiveUser.role !== 'trainer' && (
            <ClientMobilePortalView
              currentUser={effectiveUser}
              studios={data.studios}
              trainers={data.users.filter((u) => u.role === 'trainer')}
              services={data.services}
              subscriptionPlans={data.subscriptionPlans}
              promos={data.promos}
              client={data.clients[0]}
              bookings={data.bookings}
              sessions={data.sessions}
              subscriptions={data.clientSubscriptions}
              notifications={data.notificationLogs}
              messengerMessages={(data.messengerMessages || []).filter(
                (m) =>
                  !data.clients[0] ||
                  m.clientId === data.clients[0].id ||
                  m.clientId === 'general_chat'
              )}
              trainerPosts={(data.trainerPosts || []).filter(
                (p) => p.status === 'published'
              )}
              reviews={data.reviews || []}
              brandAbout={data.brandAbout}
              onBookingCreated={(bk) =>
                setData((prev) => (prev ? { ...prev, bookings: [bk, ...prev.bookings] } : prev))
              }
              onSubscriptionPurchased={(sub) =>
                setData((prev) => {
                  if (!prev) return prev;
                  if (prev.clientSubscriptions.some((s) => s.id === sub.id)) return prev;
                  return {
                    ...prev,
                    clientSubscriptions: [sub, ...prev.clientSubscriptions],
                  };
                })
              }
              onMessengerMessageAdded={(mmsg) =>
                setData((prev) => {
                  if (!prev) return prev;
                  const existing = prev.messengerMessages || [];
                  if (existing.some((x) => x.id === mmsg.id)) return prev;
                  return { ...prev, messengerMessages: [...existing, mmsg] };
                })
              }
              onReviewSaved={(rev) =>
                setData((prev) => {
                  if (!prev) return prev;
                  const existing = prev.reviews || [];
                  const has = existing.some((r) => r.id === rev.id);
                  return {
                    ...prev,
                    reviews: has
                      ? existing.map((r) => (r.id === rev.id ? rev : r))
                      : [rev, ...existing],
                  };
                })
              }
              onCurrentUserUpdated={(u) => {
                setCurrentUser(u);
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        users: prev.users.map((item) => (item.id === u.id ? u : item)),
                      }
                    : prev
                );
              }}
              onClientUpdated={(cl) =>
                setData((prev) =>
                  prev
                    ? { ...prev, clients: prev.clients.map((c) => (c.id === cl.id ? cl : c)) }
                    : prev
                )
              }
            />
          )}

          {activeTab === 'faq' && (
            <FaqGuideView
              currentUser={effectiveUser}
              brandName={data.brandAbout?.brandName}
              onNavigateTab={(tabId) => {
                if (navItems.some((item) => item.id === tabId)) {
                  setActiveTab(tabId as NavTab);
                }
              }}
            />
          )}

          {activeTab === 'legal_docs' && (
            <LegalAgreementsTabView
              currentUser={effectiveUser}
              brandName={data.brandAbout?.brandName}
              customDocuments={data.legalDocuments}
              bundleVersion={data.legalBundleVersion}
              legalAcceptances={data.legalAcceptances || []}
              onLegalAccepted={({ user, record }) => {
                setCurrentUser(user);
                setLegalSuccessNotice(
                  `Юридические соглашения приняты (${record.readConfirmedAt}). Подтверждение ознакомления отправлено владельцу студии.`
                );
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        users: prev.users.map((u) => (u.id === user.id ? user : u)),
                        legalAcceptances: [record, ...(prev.legalAcceptances || [])],
                      }
                    : prev
                );
              }}
              onLegalMarkedRead={(rec) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        legalAcceptances: (prev.legalAcceptances || []).map((r) =>
                          r.id === rec.id ? rec : r
                        ),
                      }
                    : prev
                )
              }
              onDocumentsUpdated={({ documents, bundleVersion }) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        legalDocuments: documents,
                        legalBundleVersion: bundleVersion,
                      }
                    : prev
                )
              }
            />
          )}
        </main>
      </div>
      </div>

      {/* Top-Right Non-Blocking Interactive Dialog for Uninterrupted Active Session */}
      {activeSessionBanner.active && activeTab !== 'session' && (
        <div
          role="dialog"
          aria-label="Продолжается тренировка"
          className="fixed top-16 right-4 z-[55] w-80 max-w-[calc(100vw-2rem)] rounded-xl bg-slate-900/95 dark:bg-slate-950/95 text-white border border-emerald-400/50 p-3.5 shadow-2xl backdrop-blur-md space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
              </span>
              <span className="text-xs font-bold tracking-wide text-emerald-300 truncate">
                Продолжается тренировка
              </span>
            </div>
            <span className="font-mono text-xs font-bold tabular-nums text-cyan-300 shrink-0">
              {String(Math.floor(activeSessionBanner.sessionElapsedSec / 60)).padStart(2, '0')}:
              {String(activeSessionBanner.sessionElapsedSec % 60).padStart(2, '0')}
            </span>
          </div>

          <div className="text-[11px] text-slate-200 leading-snug space-y-0.5">
            <div className="font-semibold truncate">{activeSessionBanner.clientName}</div>
            <div className="text-slate-400 truncate">
              {activeSessionBanner.exerciseTitle} · запись данных идёт в фоне
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('session')}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-semibold cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>К тренировке</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('session');
                setFinishSessionSignal((s) => s + 1);
              }}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-400/50 bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 text-[11px] font-semibold cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Окончить</span>
            </button>
          </div>
        </div>
      )}

      {/* Live Push Notification Toast */}
      {pushToast && (
        <div className="fixed top-4 right-4 z-50 max-w-sm rounded-xl st-hero-gradient text-white border border-white/20 p-4 shadow-xl space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Bell className="w-3.5 h-3.5" />
              <span>{pushToast.subject}</span>
            </div>
            <button
              type="button"
              onClick={() => setPushToast(null)}
              className="text-white/70 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs text-white/90 leading-relaxed">{pushToast.messagePreview}</p>
        </div>
      )}

      {/* Profile & Appearance Settings Modal */}
      {showSettings && (
        <ProfileSettingsModal
          currentUser={effectiveUser}
          users={data.users}
          studios={data.studios}
          clientProfile={data.clients.find((c) => c.userId === currentUser.id)}
          brandAbout={data.brandAbout}
          theme={theme}
          styleTheme={styleTheme}
          bgImage={bgImage}
          bgOpacity={bgOpacity}
          blockOpacity={blockAppearance.blockOpacity}
          blockGlare={blockAppearance.blockGlare}
          isCustomBlockAppearance={
            blockAppearance.isCustomOpacity || blockAppearance.isCustomGlare
          }
          onToggleTheme={setTheme}
          onSelectStyleTheme={handleSelectStyleTheme}
          onChangeBgImage={handleChangeBgImage}
          onChangeBgOpacity={setBgOpacity}
          onChangeBlockOpacity={(nextOpacity) =>
            setBlockAppearance((prev) => ({
              ...prev,
              blockOpacity: clampBlockOpacity(nextOpacity, prev.blockOpacity),
              isCustomOpacity: true,
            }))
          }
          onToggleBlockGlare={(nextGlare) =>
            setBlockAppearance((prev) => ({
              ...prev,
              blockGlare: nextGlare,
              isCustomGlare: true,
            }))
          }
          onResetBlockAppearance={() =>
            setBlockAppearance({
              blockOpacity: getDefaultBlockOpacity(styleTheme),
              isCustomOpacity: false,
              blockGlare: getDefaultBlockGlare(styleTheme),
              isCustomGlare: false,
            })
          }
          onCurrentUserUpdated={(u) => {
            setCurrentUser(u);
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    users: prev.users.map((item) => (item.id === u.id ? u : item)),
                  }
                : prev
            );
          }}
          onClientUpdated={(cl) =>
            setData((prev) =>
              prev
                ? { ...prev, clients: prev.clients.map((c) => (c.id === cl.id ? cl : c)) }
                : prev
            )
          }
          onBrandAboutUpdated={(ba) => {
            setPublicBrandAbout(ba);
            saveCachedPublicBrand(ba);
            setData((prev) => (prev ? { ...prev, brandAbout: ba } : prev));
          }}
          onUserCreated={(u) =>
            setData((prev) => (prev ? { ...prev, users: [...prev.users, u] } : prev))
          }
          onUserUpdated={(u) =>
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    users: prev.users.map((item) => (item.id === u.id ? u : item)),
                  }
                : prev
            )
          }
          onPushPermissionChange={setPushPermission}
          publicDomainUrl={data.publicDomainUrl}
          onPublicDomainUpdated={(url) =>
            setData((prev) => (prev ? { ...prev, publicDomainUrl: url } : prev))
          }
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Mandatory First-Login Legal Agreements & Read Confirmation Modal (Admin, Trainer, Client) */}
      {(userNeedsLegalAcceptance(currentUser, data.legalBundleVersion) || showLegalModal) && (
        <LegalAgreementsModal
          role={currentUser.role}
          currentUser={currentUser}
          mandatoryMode={userNeedsLegalAcceptance(currentUser, data.legalBundleVersion)}
          brandName={data.brandAbout?.brandName}
          customDocuments={data.legalDocuments}
          bundleVersion={data.legalBundleVersion}
          onAccepted={({ user, record }) => {
            setCurrentUser(user);
            setShowLegalModal(false);
            setLegalSuccessNotice(
              `Юридические соглашения приняты (${record.readConfirmedAt}). Подтверждение ознакомления отправлено владельцу студии.`
            );
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    users: prev.users.map((item) => (item.id === user.id ? user : item)),
                    legalAcceptances: [record, ...(prev.legalAcceptances || [])],
                  }
                : prev
            );
          }}
          onClose={() => {
            if (!userNeedsLegalAcceptance(currentUser, data.legalBundleVersion)) {
              setShowLegalModal(false);
            }
          }}
        />
      )}

      {/* First-login Staff Push Notification Permission Prompt (after Legal Agreements accepted) */}
      {showStaffPushPrompt &&
        isStaffRole(currentUser.role) &&
        !userNeedsLegalAcceptance(currentUser, data.legalBundleVersion) && (
        <StaffPushPromptModal
          user={currentUser}
          onPermissionUpdated={(perm) => setPushPermission(perm)}
          onClose={() => setShowStaffPushPrompt(false)}
        />
      )}

      <DesktopBlePickerModal />
      <OfflineIndicator />
    </div>
  );
}
