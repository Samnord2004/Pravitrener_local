import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  CheckCircle2,
  SkipForward,
  Flag,
  FileDown,
  BatteryCharging,
  Wifi,
  HeartPulse,
  Activity,
  Scale,
  Cpu,
  Gauge,
  SlidersHorizontal,
  CreditCard,
  AlertTriangle,
  Bluetooth,
  Loader2,
  Usb,
  Unplug,
  RotateCcw,
  Lock,
  Unlock,
  Move,
  ChevronDown,
  ChevronUp,
  ArrowUp,
  ArrowDown,
  Square,
  ChevronsDown,
  ShieldAlert,
  Zap,
  Volume2,
  VolumeX,
  Bell,
  GripVertical,
} from 'lucide-react';
import type {
  Booking,
  ClientProfile,
  ClientSubscription,
  CompletedExerciseLog,
  EquipmentDevice,
  Exercise,
  PaymentStatus,
  PromoCode,
  Studio,
  TelemetryPoint,
  TrainingSessionRecord,
  UserAccount,
  WorkoutProgram,
} from '../types';
import { apiRequest } from '../utils/api';
import {
  getHardwareCapabilities,
  measureBloodPressureBle,
  measureBloodPressureNative,
} from '../utils/bluetooth';
import {
  cacheSuccessfulBleConnection,
  connectCachedHardwareDevice,
  connectRealHardwareDevice,
  disconnectRealHardwareDevice,
  getHardwareConnectionStatus,
  hasActiveHardwareHandle,
  ingestHardwarePacket,
  sendEsp32WinchCommand,
  useHardwareTelemetry,
  waitForNextBpReading,
  type WinchMoveAction,
} from '../utils/hardwareManager';
import { NativeBluetoothModal } from './NativeBluetoothModal';
import { MyoBlueControlPanel } from './MyoBlueControlPanel';
import { ClientAvatar } from './ClientAvatar';
import { exportSessionReportPdf } from '../utils/pdfReport';
import {
  computeProgramDifficulty,
  EXERCISE_LIMB_ROWS,
  inferExerciseDifficulty,
  normalizeLimbMatrix,
} from '../utils/serviceCategories';
import { DifficultyStars } from './DifficultyStars';
import { VolumetricPulseHeart } from './VolumetricPulseHeart';
import { IpodRotaryWheel } from './IpodRotaryWheel';
import { ExerciseFeedbackModal, type PendingExerciseStats } from './ExerciseFeedbackModal';
import { SessionReportModal } from './SessionReportModal';

export interface ActiveLiveSessionBannerState {
  active: boolean;
  clientName: string;
  programTitle: string;
  exerciseTitle: string;
  sessionElapsedSec: number;
  isRunning: boolean;
}

interface LiveSessionProps {
  currentUser: UserAccount;
  users?: UserAccount[];
  studios: Studio[];
  clients: ClientProfile[];
  exercises: Exercise[];
  programs: WorkoutProgram[];
  equipment: EquipmentDevice[];
  clientSubscriptions: ClientSubscription[];
  promos: PromoCode[];
  activeBooking: Booking | null;
  initialProgramId?: string | null;
  openFinishModalSignal?: number;
  externalFontScale?: number;
  onExternalFontScaleChange?: (scale: number) => void;
  onActiveSessionStateChange?: (state: ActiveLiveSessionBannerState) => void;
  onSessionSaved: (session: TrainingSessionRecord) => void;
  onClientUpdated?: (client: ClientProfile) => void;
  onDeviceUpdated: (device: EquipmentDevice) => void;
}

interface PinOffsets {
  rh: { x: number; y: number };
  lh: { x: number; y: number };
  rf: { x: number; y: number };
  lf: { x: number; y: number };
  heart: { x: number; y: number };
}

// Изображения фронтальные: правая сторона клиента находится слева на схеме, левая — справа
const DEFAULT_PINS: PinOffsets = {
  rh: { x: 22, y: 18 },
  lh: { x: 78, y: 18 },
  rf: { x: 26, y: 83 },
  lf: { x: 74, y: 83 },
  heart: { x: 52, y: 36 },
};

const PIN_LABELS: Record<keyof PinOffsets, string> = {
  rh: 'Пр. рук',
  lh: 'Лев. рук',
  rf: 'Пр. ног',
  lf: 'Лев. ног',
  heart: 'Сердце',
};

type UpperSidebarBlockKey =
  | 'client'
  | 'timer'
  | 'exercise'
  | 'notes'
  | 'winchControl'
  | 'winchTarget'
  | 'sensors';

type UpperZoneKey = 'left' | 'center' | 'right';
type LowerBlockKey = 'chart' | 'measurements';

type SessionBlockKey =
  | UpperSidebarBlockKey
  | 'silhouette'
  | LowerBlockKey
  | 'myobluePanel';

interface LiveSessionLayoutPrefs {
  leftWidthPx: number;
  rightWidthPx: number;
  lowerHeightPx: number;
  bottomLeftPct: number;
  fontScale: number;
  leftClientHeightPx: number;
  leftTimerHeightPx: number;
  leftExerciseHeightPx: number;
  leftNotesHeightPx: number;
  leftOrder: UpperSidebarBlockKey[];
  rightOrder: UpperSidebarBlockKey[];
  upperZones: UpperZoneKey[];
  lowerOrder: LowerBlockKey[];
  collapsedBlocks: Partial<Record<SessionBlockKey, boolean>>;
}

const DEFAULT_LEFT_ORDER: UpperSidebarBlockKey[] = ['client', 'timer', 'exercise', 'notes'];
const DEFAULT_RIGHT_ORDER: UpperSidebarBlockKey[] = ['winchControl', 'winchTarget', 'sensors'];
const DEFAULT_UPPER_ZONES: UpperZoneKey[] = ['left', 'center', 'right'];
const DEFAULT_LOWER_ORDER: LowerBlockKey[] = ['chart', 'measurements'];

const DEFAULT_LAYOUT_PREFS: LiveSessionLayoutPrefs = {
  leftWidthPx: 276,
  rightWidthPx: 288,
  lowerHeightPx: 230,
  bottomLeftPct: 58,
  fontScale: 1,
  leftClientHeightPx: 132,
  leftTimerHeightPx: 368,
  leftExerciseHeightPx: 268,
  leftNotesHeightPx: 102,
  leftOrder: DEFAULT_LEFT_ORDER,
  rightOrder: DEFAULT_RIGHT_ORDER,
  upperZones: DEFAULT_UPPER_ZONES,
  lowerOrder: DEFAULT_LOWER_ORDER,
  collapsedBlocks: { myobluePanel: true },
};

const clampNum = (value: unknown, min: number, max: number, fallback: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

const sanitizePins = (raw?: Partial<PinOffsets> | null): PinOffsets => {
  const fix = (key: keyof PinOffsets) => ({
    x: Number(clampNum(raw?.[key]?.x, 3, 97, DEFAULT_PINS[key].x).toFixed(1)),
    y: Number(clampNum(raw?.[key]?.y, 3, 97, DEFAULT_PINS[key].y).toFixed(1)),
  });
  return {
    rh: fix('rh'),
    lh: fix('lh'),
    rf: fix('rf'),
    lf: fix('lf'),
    heart: fix('heart'),
  };
};

const layoutStorageKey = (userId: string) => `etalon_live_session_layout_v1:${userId || 'default'}`;
const pinsStorageKey = (userId: string) => `etalon_live_session_pins_v1:${userId || 'default'}`;

function loadLayoutPrefs(userId: string): LiveSessionLayoutPrefs {
  try {
    const raw = localStorage.getItem(layoutStorageKey(userId));
    if (!raw) return DEFAULT_LAYOUT_PREFS;
    const parsed = JSON.parse(raw) as Partial<LiveSessionLayoutPrefs>;
    const rawCollapsed =
      parsed.collapsedBlocks && typeof parsed.collapsedBlocks === 'object'
        ? parsed.collapsedBlocks
        : {};
    const collapsedBlocks: Partial<Record<SessionBlockKey, boolean>> = {
      myobluePanel: true,
    };
    (
      [
        'client',
        'timer',
        'exercise',
        'notes',
        'silhouette',
        'sensors',
        'winchTarget',
        'winchControl',
        'chart',
        'measurements',
        'myobluePanel',
      ] as SessionBlockKey[]
    ).forEach((k) => {
      if (typeof rawCollapsed[k] === 'boolean') collapsedBlocks[k] = rawCollapsed[k];
    });
    const validSidebarSet = new Set<UpperSidebarBlockKey>([
      ...DEFAULT_LEFT_ORDER,
      ...DEFAULT_RIGHT_ORDER,
    ]);
    const seenSidebar = new Set<UpperSidebarBlockKey>();
    const rawLeft = Array.isArray(parsed.leftOrder) ? parsed.leftOrder : DEFAULT_LEFT_ORDER;
    const rawRight = Array.isArray(parsed.rightOrder) ? parsed.rightOrder : DEFAULT_RIGHT_ORDER;
    const leftOrder: UpperSidebarBlockKey[] = [];
    const rightOrder: UpperSidebarBlockKey[] = [];

    for (const k of rawLeft) {
      if (validSidebarSet.has(k) && !seenSidebar.has(k)) {
        seenSidebar.add(k);
        leftOrder.push(k);
      }
    }
    for (const k of rawRight) {
      if (validSidebarSet.has(k) && !seenSidebar.has(k)) {
        seenSidebar.add(k);
        rightOrder.push(k);
      }
    }
    for (const k of DEFAULT_LEFT_ORDER) {
      if (!seenSidebar.has(k)) {
        seenSidebar.add(k);
        leftOrder.push(k);
      }
    }
    for (const k of DEFAULT_RIGHT_ORDER) {
      if (!seenSidebar.has(k)) {
        seenSidebar.add(k);
        rightOrder.push(k);
      }
    }

    const rawZones = Array.isArray(parsed.upperZones) ? parsed.upperZones : DEFAULT_UPPER_ZONES;
    const seenZones = new Set<UpperZoneKey>();
    const upperZones: UpperZoneKey[] = [];
    for (const z of rawZones) {
      if ((z === 'left' || z === 'center' || z === 'right') && !seenZones.has(z)) {
        seenZones.add(z);
        upperZones.push(z);
      }
    }
    for (const z of DEFAULT_UPPER_ZONES) {
      if (!seenZones.has(z)) {
        seenZones.add(z);
        upperZones.push(z);
      }
    }

    const rawLower = Array.isArray(parsed.lowerOrder) ? parsed.lowerOrder : DEFAULT_LOWER_ORDER;
    const seenLower = new Set<LowerBlockKey>();
    const lowerOrder: LowerBlockKey[] = [];
    for (const l of rawLower) {
      if ((l === 'chart' || l === 'measurements') && !seenLower.has(l)) {
        seenLower.add(l);
        lowerOrder.push(l);
      }
    }
    for (const l of DEFAULT_LOWER_ORDER) {
      if (!seenLower.has(l)) {
        seenLower.add(l);
        lowerOrder.push(l);
      }
    }

    return {
      leftWidthPx: Math.round(clampNum(parsed.leftWidthPx, 210, 540, DEFAULT_LAYOUT_PREFS.leftWidthPx)),
      rightWidthPx: Math.round(clampNum(parsed.rightWidthPx, 210, 540, DEFAULT_LAYOUT_PREFS.rightWidthPx)),
      lowerHeightPx: Math.round(clampNum(parsed.lowerHeightPx, 155, 480, DEFAULT_LAYOUT_PREFS.lowerHeightPx)),
      bottomLeftPct: Number(clampNum(parsed.bottomLeftPct, 28, 74, DEFAULT_LAYOUT_PREFS.bottomLeftPct).toFixed(1)),
      fontScale: Number(clampNum(parsed.fontScale, 0.85, 1.5, DEFAULT_LAYOUT_PREFS.fontScale).toFixed(2)),
      leftClientHeightPx: Math.round(
        clampNum(parsed.leftClientHeightPx, 78, 360, DEFAULT_LAYOUT_PREFS.leftClientHeightPx)
      ),
      leftTimerHeightPx: Math.round(
        clampNum(parsed.leftTimerHeightPx, 130, 520, DEFAULT_LAYOUT_PREFS.leftTimerHeightPx)
      ),
      leftExerciseHeightPx: Math.round(
        clampNum(parsed.leftExerciseHeightPx, 110, 680, DEFAULT_LAYOUT_PREFS.leftExerciseHeightPx)
      ),
      leftNotesHeightPx: Math.round(
        clampNum(parsed.leftNotesHeightPx, 72, 360, DEFAULT_LAYOUT_PREFS.leftNotesHeightPx)
      ),
      leftOrder,
      rightOrder,
      upperZones,
      lowerOrder,
      collapsedBlocks,
    };
  } catch {
    return DEFAULT_LAYOUT_PREFS;
  }
}

function saveLayoutPrefs(userId: string, prefs: LiveSessionLayoutPrefs) {
  try {
    localStorage.setItem(layoutStorageKey(userId), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues
  }
}

function loadPinPrefs(userId: string): { pins: PinOffsets; heartLocked: boolean } {
  try {
    const raw = localStorage.getItem(pinsStorageKey(userId));
    if (!raw) return { pins: DEFAULT_PINS, heartLocked: true };
    const parsed = JSON.parse(raw) as { pins?: Partial<PinOffsets>; heartLocked?: boolean };
    return {
      pins: sanitizePins(parsed.pins),
      heartLocked: typeof parsed.heartLocked === 'boolean' ? parsed.heartLocked : true,
    };
  } catch {
    return { pins: DEFAULT_PINS, heartLocked: true };
  }
}

function savePinPrefs(userId: string, pins: PinOffsets, heartLocked: boolean) {
  try {
    localStorage.setItem(pinsStorageKey(userId), JSON.stringify({ pins, heartLocked }));
  } catch {
    // Ignore storage quota issues
  }
}

interface TimerAudioPrefs {
  enabled: boolean;
  volumePct: number; // 0..100
  countdownTicks: boolean;
}

const DEFAULT_TIMER_AUDIO_PREFS: TimerAudioPrefs = {
  enabled: true,
  volumePct: 75,
  countdownTicks: true,
};

function timerAudioPrefsKey(userId: string) {
  return `pravilo_timer_audio_prefs_v1:${userId || 'anon'}`;
}

function loadTimerAudioPrefs(userId: string): TimerAudioPrefs {
  try {
    const raw = localStorage.getItem(timerAudioPrefsKey(userId));
    if (!raw) return DEFAULT_TIMER_AUDIO_PREFS;
    const parsed = JSON.parse(raw) as Partial<TimerAudioPrefs>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      volumePct:
        typeof parsed.volumePct === 'number'
          ? Math.max(0, Math.min(100, Math.round(parsed.volumePct)))
          : 75,
      countdownTicks:
        typeof parsed.countdownTicks === 'boolean' ? parsed.countdownTicks : true,
    };
  } catch {
    return DEFAULT_TIMER_AUDIO_PREFS;
  }
}

function saveTimerAudioPrefs(userId: string, prefs: TimerAudioPrefs) {
  try {
    localStorage.setItem(timerAudioPrefsKey(userId), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues
  }
}

let sharedTimerAudioCtx: AudioContext | null = null;

function ensureTimerAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedTimerAudioCtx || sharedTimerAudioCtx.state === 'closed') {
      sharedTimerAudioCtx = new AudioCtx();
    }
    if (sharedTimerAudioCtx.state === 'suspended') {
      void sharedTimerAudioCtx.resume().catch(() => {});
    }
    return sharedTimerAudioCtx;
  } catch {
    return null;
  }
}

function playCountdownTickTone(volumePct: number) {
  try {
    if (volumePct <= 0) return;
    const ctx = ensureTimerAudioContext();
    if (!ctx) return;
    const norm = Math.max(0, Math.min(1, volumePct / 100));
    const peakGain = Math.pow(norm, 1.35) * 0.28;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.095);
  } catch {
    // Audio playback optional
  }
}

function playCountdownDoneTone(volumePct = 75) {
  try {
    if (volumePct <= 0) return;
    const ctx = ensureTimerAudioContext();
    if (!ctx) return;
    const norm = Math.max(0, Math.min(1, volumePct / 100));
    const peakGain = Math.pow(norm, 1.35) * 0.52;
    const notes = [
      { offset: 0, freq: 784, dur: 0.16 },
      { offset: 0.17, freq: 988, dur: 0.16 },
      { offset: 0.34, freq: 1318.5, dur: 0.28 },
    ];
    const baseTime = ctx.currentTime;
    notes.forEach(({ offset, freq, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const start = baseTime + offset;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peakGain, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0005, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  } catch {
    // Audio playback optional
  }
}

export const LiveTrainingSessionView: React.FC<LiveSessionProps> = ({
  currentUser,
  users = [],
  studios,
  clients,
  exercises,
  programs,
  equipment,
  clientSubscriptions,
  promos,
  activeBooking,
  initialProgramId,
  openFinishModalSignal,
  externalFontScale,
  onExternalFontScaleChange,
  onActiveSessionStateChange,
  onSessionSaved,
  onClientUpdated,
  onDeviceUpdated,
}) => {
  const activeTrainers = useMemo(
    () =>
      users.filter(
        (u) =>
          u.role === 'trainer' &&
          u.active !== false &&
          u.employmentStatus !== 'fired' &&
          u.ownerApproved !== false
      ),
    [users]
  );

  const [selectedClientId, setSelectedClientId] = useState(
    activeBooking?.clientId || clients[0]?.id || ''
  );
  const [sessionStudioId, setSessionStudioId] = useState(
    activeBooking?.studioId ||
      clients.find((c) => c.id === (activeBooking?.clientId || clients[0]?.id))?.studioId ||
      currentUser.studioId ||
      studios[0]?.id ||
      ''
  );
  const [sessionTrainerId, setSessionTrainerId] = useState(
    activeBooking?.trainerId ||
      (currentUser.role === 'trainer'
        ? currentUser.id
        : clients.find((c) => c.id === (activeBooking?.clientId || clients[0]?.id))
            ?.assignedTrainerId || currentUser.id)
  );
  const [assignTrainerAndStudio, setAssignTrainerAndStudio] = useState(false);
  const [selectionMode, setSelectionMode] = useState<'program' | 'exercise'>('program');
  const [selectedProgramId, setSelectedProgramId] = useState(programs[0]?.id || '');
  const [selectedExerciseId, setSelectedExerciseId] = useState(exercises[0]?.id || '');
  const [exerciseIndex, setExerciseIndex] = useState(0);

  // Live Transport & Session Lifecycle State (remains active across tab switches until "Окончить")
  const [sessionActive, setSessionActive] = useState(false);
  const [sessionStartedAtIso, setSessionStartedAtIso] = useState<string>('');
  const [exerciseState, setExerciseState] = useState<'idle' | 'running' | 'paused'>('idle');
  const [exerciseTargetSec, setExerciseTargetSec] = useState<number>(120);
  const [exerciseRemainingSec, setExerciseRemainingSec] = useState<number>(120);
  const [timerExpired, setTimerExpired] = useState(false);
  const [timerAudioPrefs, setTimerAudioPrefs] = useState<TimerAudioPrefs>(() =>
    loadTimerAudioPrefs(currentUser.id)
  );
  const timerAudioPrefsRef = useRef<TimerAudioPrefs>(timerAudioPrefs);
  timerAudioPrefsRef.current = timerAudioPrefs;
  const lastAudioCueRef = useRef<{ sec: number; at: number }>({ sec: -1, at: 0 });
  const [exerciseElapsedSec, setExerciseElapsedSec] = useState(0);
  const [sessionElapsedSec, setSessionElapsedSec] = useState(0);
  const [targetWinchKg, setTargetWinchKg] = useState(120);
  const [exerciseMaxLimitKg, setExerciseMaxLimitKg] = useState<string>('');
  const [showExerciseOverview, setShowExerciseOverview] = useState(true);
  const [completedExercises, setCompletedExercises] = useState<CompletedExerciseLog[]>([]);
  const [sessionNotes, setSessionNotes] = useState('');

  // Measurements start EMPTY (never pre-filled) so trainer/equipment records actual values
  const [bpBefore, setBpBefore] = useState('');
  const [bpAfter, setBpAfter] = useState('');
  const [heightBeforeCm, setHeightBeforeCm] = useState<string>('');
  const [heightAfterCm, setHeightAfterCm] = useState<string>('');
  const [weightBeforeKg, setWeightBeforeKg] = useState<string>('');
  const [weightAfterKg, setWeightAfterKg] = useState<string>('');
  const [postureBeforeSummary, setPostureBeforeSummary] = useState<string>('');
  const [postureAfterSummary, setPostureAfterSummary] = useState<string>('');

  const [bpMeasuringPhase, setBpMeasuringPhase] = useState<'before' | 'after' | null>(null);
  const [bpBleStatus, setBpBleStatus] = useState<{
    phase: 'before' | 'after';
    sys?: number;
    dia?: number;
    map?: number;
    pulse?: number;
    mode?: 'web_bluetooth' | 'native_bluetooth';
    deviceName?: string;
    measuredAt?: string;
    progressMsg?: string;
    error?: string;
  } | null>(null);
  const [sensorBusyId, setSensorBusyId] = useState<string | null>(null);
  const [sensorStatusMsg, setSensorStatusMsg] = useState<string>('');
  const [nativePickerTarget, setNativePickerTarget] = useState<{
    device: EquipmentDevice;
    bpPhase?: 'before' | 'after';
  } | null>(null);

  // Pin Alignment Calibration & Persistent Heart Position
  const [showPinTuner, setShowPinTuner] = useState(false);
  const [pins, setPins] = useState<PinOffsets>(() => loadPinPrefs(currentUser.id).pins);
  const [heartLocked, setHeartLocked] = useState<boolean>(
    () => loadPinPrefs(currentUser.id).heartLocked
  );
  const [isDraggingHeart, setIsDraggingHeart] = useState(false);

  // Resizable Windows & Proportional Font Scale Preferences (persisted per user)
  const [layoutPrefs, setLayoutPrefs] = useState<LiveSessionLayoutPrefs>(() =>
    loadLayoutPrefs(currentUser.id)
  );
  const effectiveFontScale = externalFontScale ?? layoutPrefs.fontScale;
  useEffect(() => {
    if (externalFontScale === undefined) return;
    setLayoutPrefs((prev) =>
      prev.fontScale === externalFontScale ? prev : { ...prev, fontScale: externalFontScale }
    );
  }, [externalFontScale]);
  const [activeResize, setActiveResize] = useState<
    | 'left'
    | 'leftInv'
    | 'right'
    | 'rightInv'
    | 'lower'
    | 'bottomSplit'
    | 'leftClient'
    | 'leftTimer'
    | 'leftExercise'
    | 'leftNotes'
    | null
  >(null);

  type DragState =
    | { kind: 'sidebar'; key: UpperSidebarBlockKey }
    | { kind: 'zone'; key: UpperZoneKey }
    | { kind: 'lower'; key: LowerBlockKey }
    | null;

  const [dragItem, setDragItem] = useState<DragState>(null);
  const [sidebarDropHint, setSidebarDropHint] = useState<{
    column: 'left' | 'right';
    targetKey: UpperSidebarBlockKey | '__end__';
    position: 'before' | 'after';
  } | null>(null);
  const [zoneDropHint, setZoneDropHint] = useState<UpperZoneKey | null>(null);
  const [lowerDropHint, setLowerDropHint] = useState<LowerBlockKey | null>(null);
  const cardRefs = useRef<Partial<Record<SessionBlockKey, HTMLDivElement | null>>>({});

  const moveSidebarBlock = (
    sourceKey: UpperSidebarBlockKey,
    targetColumn: 'left' | 'right',
    targetKey: UpperSidebarBlockKey | '__end__',
    position: 'before' | 'after'
  ) => {
    if (sourceKey === targetKey) return;
    setLayoutPrefs((prev) => {
      const nextLeft = prev.leftOrder.filter((k) => k !== sourceKey);
      const nextRight = prev.rightOrder.filter((k) => k !== sourceKey);
      const dest = targetColumn === 'left' ? nextLeft : nextRight;
      if (targetKey === '__end__') {
        dest.push(sourceKey);
      } else {
        const idx = dest.indexOf(targetKey);
        if (idx === -1) {
          dest.push(sourceKey);
        } else {
          dest.splice(position === 'before' ? idx : idx + 1, 0, sourceKey);
        }
      }
      return { ...prev, leftOrder: nextLeft, rightOrder: nextRight };
    });
  };

  const swapUpperZones = (a: UpperZoneKey, b: UpperZoneKey) => {
    if (a === b) return;
    setLayoutPrefs((prev) => {
      const zones = [...prev.upperZones];
      const idxA = zones.indexOf(a);
      const idxB = zones.indexOf(b);
      if (idxA === -1 || idxB === -1) return prev;
      [zones[idxA], zones[idxB]] = [zones[idxB], zones[idxA]];
      return { ...prev, upperZones: zones };
    });
  };

  const swapLowerBlocks = (a: LowerBlockKey, b: LowerBlockKey) => {
    if (a === b) return;
    setLayoutPrefs((prev) => {
      const next = [...prev.lowerOrder];
      const idxA = next.indexOf(a);
      const idxB = next.indexOf(b);
      if (idxA === -1 || idxB === -1) return prev;
      [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
      return { ...prev, lowerOrder: next };
    });
  };

  const resetBlockLayout = () => {
    setLayoutPrefs((prev) => ({
      ...DEFAULT_LAYOUT_PREFS,
      fontScale: prev.fontScale,
      collapsedBlocks: prev.collapsedBlocks,
    }));
  };

  const isBlockCollapsed = (block: SessionBlockKey) =>
    Boolean(layoutPrefs.collapsedBlocks?.[block]);
  const toggleBlockCollapsed = (block: SessionBlockKey) => {
    setLayoutPrefs((prev) => ({
      ...prev,
      collapsedBlocks: {
        ...(prev.collapsedBlocks || {}),
        [block]: !prev.collapsedBlocks?.[block],
      },
    }));
  };

  // 220V Electric Winch Controller State (tied strictly to Целевая тяга & Макс. кг)
  const [winchStatus, setWinchStatus] = useState<
    'IDLE' | 'UP' | 'DOWN' | 'HOLD' | 'LOCKED_WEIGHT' | 'FAST_DOWN' | 'ESTOP'
  >('IDLE');
  const [winchSpeedPct, setWinchSpeedPct] = useState<number>(35);
  const [winchAutoLock, setWinchAutoLock] = useState<boolean>(true);
  const [winchAutoHold, setWinchAutoHold] = useState<boolean>(false);
  const [winchLastCmdMsg, setWinchLastCmdMsg] = useState<string>('');

  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const upperBandRef = useRef<HTMLDivElement | null>(null);
  const lowerBandRef = useRef<HTMLDivElement | null>(null);
  const silhouetteBoxRef = useRef<HTMLDivElement | null>(null);

  const loadedUserIdRef = useRef(currentUser.id);
  useEffect(() => {
    if (loadedUserIdRef.current !== currentUser.id) {
      loadedUserIdRef.current = currentUser.id;
      const pinData = loadPinPrefs(currentUser.id);
      setPins(pinData.pins);
      setHeartLocked(pinData.heartLocked);
      setLayoutPrefs(loadLayoutPrefs(currentUser.id));
    }
  }, [currentUser.id]);

  useEffect(() => {
    savePinPrefs(currentUser.id, pins, heartLocked);
  }, [currentUser.id, pins, heartLocked]);

  useEffect(() => {
    saveLayoutPrefs(currentUser.id, layoutPrefs);
  }, [currentUser.id, layoutPrefs]);

  const startPanelResize = (
    mode:
      | 'left'
      | 'leftInv'
      | 'right'
      | 'rightInv'
      | 'lower'
      | 'bottomSplit'
      | 'leftClient'
      | 'leftTimer'
      | 'leftExercise'
      | 'leftNotes',
    e: React.PointerEvent
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const startPrefs = layoutPrefs;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;

    setActiveResize(mode);
    const isRowResize =
      mode === 'lower' ||
      mode === 'leftClient' ||
      mode === 'leftTimer' ||
      mode === 'leftExercise' ||
      mode === 'leftNotes';
    document.body.style.cursor = isRowResize ? 'row-resize' : 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      if (mode === 'left' || mode === 'leftInv') {
        const upperW = upperBandRef.current?.clientWidth || 1200;
        const maxLeft = Math.max(240, upperW - startPrefs.rightWidthPx - 260);
        const signedDx = mode === 'left' ? dx : -dx;
        const nextLeft = Math.round(
          clampNum(startPrefs.leftWidthPx + signedDx, 210, maxLeft, startPrefs.leftWidthPx)
        );
        setLayoutPrefs((prev) => ({ ...prev, leftWidthPx: nextLeft }));
      } else if (mode === 'right' || mode === 'rightInv') {
        const upperW = upperBandRef.current?.clientWidth || 1200;
        const maxRight = Math.max(240, upperW - startPrefs.leftWidthPx - 260);
        const signedDx = mode === 'right' ? -dx : dx;
        const nextRight = Math.round(
          clampNum(startPrefs.rightWidthPx + signedDx, 210, maxRight, startPrefs.rightWidthPx)
        );
        setLayoutPrefs((prev) => ({ ...prev, rightWidthPx: nextRight }));
      } else if (mode === 'lower') {
        const rootH = rootContainerRef.current?.clientHeight || 820;
        const maxLower = Math.max(240, rootH - 250);
        const nextLower = Math.round(clampNum(startPrefs.lowerHeightPx - dy, 155, maxLower, startPrefs.lowerHeightPx));
        setLayoutPrefs((prev) => ({ ...prev, lowerHeightPx: nextLower }));
      } else if (mode === 'bottomSplit') {
        const lowerW = lowerBandRef.current?.clientWidth || 1000;
        const deltaPct = (dx / Math.max(320, lowerW)) * 100;
        const nextPct = Number(clampNum(startPrefs.bottomLeftPct + deltaPct, 28, 74, startPrefs.bottomLeftPct).toFixed(1));
        setLayoutPrefs((prev) => ({ ...prev, bottomLeftPct: nextPct }));
      } else if (mode === 'leftClient') {
        const nextH = Math.round(
          clampNum(startPrefs.leftClientHeightPx + dy, 78, 360, startPrefs.leftClientHeightPx)
        );
        setLayoutPrefs((prev) => ({ ...prev, leftClientHeightPx: nextH }));
      } else if (mode === 'leftTimer') {
        const nextH = Math.round(
          clampNum(startPrefs.leftTimerHeightPx + dy, 130, 520, startPrefs.leftTimerHeightPx)
        );
        setLayoutPrefs((prev) => ({ ...prev, leftTimerHeightPx: nextH }));
      } else if (mode === 'leftExercise') {
        const nextH = Math.round(
          clampNum(startPrefs.leftExerciseHeightPx + dy, 110, 680, startPrefs.leftExerciseHeightPx)
        );
        setLayoutPrefs((prev) => ({ ...prev, leftExerciseHeightPx: nextH }));
      } else if (mode === 'leftNotes') {
        const nextH = Math.round(
          clampNum(startPrefs.leftNotesHeightPx + dy, 72, 360, startPrefs.leftNotesHeightPx)
        );
        setLayoutPrefs((prev) => ({ ...prev, leftNotesHeightPx: nextH }));
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      setActiveResize(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const startHeartDrag = (e: React.PointerEvent) => {
    if (heartLocked) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const box = silhouetteBoxRef.current;
    if (!box) return;
    e.preventDefault();
    e.stopPropagation();

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    setIsDraggingHeart(true);
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';

    const updateFromClientPos = (clientX: number, clientY: number) => {
      const rect = box.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = Number(clampNum(((clientX - rect.left) / rect.width) * 100, 4, 96, 52).toFixed(1));
      const y = Number(clampNum(((clientY - rect.top) / rect.height) * 100, 5, 95, 36).toFixed(1));
      setPins((prev) => ({ ...prev, heart: { x, y } }));
    };

    const onMove = (moveEvent: PointerEvent) => {
      updateFromClientPos(moveEvent.clientX, moveEvent.clientY);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      setIsDraggingHeart(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  // Real Live Sensor Telemetry from connected physical hardware
  const liveSensors = useHardwareTelemetry();
  const [history, setHistory] = useState<TelemetryPoint[]>([]);
  const [sessionTelemetrySeries, setSessionTelemetrySeries] = useState<TelemetryPoint[]>([]);
  const tickRef = useRef(0);

  // Exercise Feedback & Report Modals
  const [pendingFeedback, setPendingFeedback] = useState<{
    stats: PendingExerciseStats;
    advanceNext?: boolean;
    finishSession?: boolean;
  } | null>(null);
  const [showSavedReportModal, setShowSavedReportModal] = useState(false);

  // Payment Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentStatus>('paid_card');
  const [selectedSubId, setSelectedSubId] = useState('');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [baseAmountRub, setBaseAmountRub] = useState(activeBooking?.finalAmountRub || 4200);
  const [savingSession, setSavingSession] = useState(false);
  const [lastSavedReport, setLastSavedReport] = useState<TrainingSessionRecord | null>(null);

  // Real-time Min/Max accumulators for current exercise & entire session
  const makeEmptyExAcc = () => ({
    hasLoad: false,
    minWinchKg: Infinity,
    maxWinchKg: 0,
    minLimbLoads: { lh: Infinity, rh: Infinity, lf: Infinity, rf: Infinity },
    maxLimbLoads: { lh: 0, rh: 0, lf: 0, rf: 0 },
    hasEmg: false,
    minEmg1: Infinity,
    maxEmg1: 0,
    emg1Sum: 0,
    minEmg2: Infinity,
    maxEmg2: 0,
    emg2Sum: 0,
    emgCount: 0,
    hasHr: false,
    minHr: Infinity,
    maxHr: 0,
    hrSum: 0,
    hrCount: 0,
  });

  const makeEmptySesAcc = () => ({
    hasLoad: false,
    minWinchKg: Infinity,
    maxWinchKg: 0,
    minLimbLoads: { lh: Infinity, rh: Infinity, lf: Infinity, rf: Infinity },
    maxLimbLoads: { lh: 0, rh: 0, lf: 0, rf: 0 },
    hasEmg: false,
    minEmg1: Infinity,
    maxEmg1: 0,
    emg1Sum: 0,
    minEmg2: Infinity,
    maxEmg2: 0,
    emg2Sum: 0,
    emgCount: 0,
    hasHr: false,
    minHr: Infinity,
    maxHr: 0,
    hrSum: 0,
    hrCount: 0,
    symSum: 0,
    symCount: 0,
  });

  const exAccRef = useRef(makeEmptyExAcc());
  const sesAccRef = useRef(makeEmptySesAcc());
  const previewAccRef = useRef(makeEmptySesAcc());
  const [, setStatsRenderTick] = useState(0);

  useEffect(() => {
    if (activeBooking && !sessionActive) {
      setSelectedClientId(activeBooking.clientId);
      setBaseAmountRub(activeBooking.finalAmountRub);
      if (activeBooking.studioId) setSessionStudioId(activeBooking.studioId);
      if (activeBooking.trainerId) {
        setSessionTrainerId(
          currentUser.role === 'trainer' ? currentUser.id : activeBooking.trainerId
        );
      }
      setAssignTrainerAndStudio(false);
    }
  }, [activeBooking, sessionActive, currentUser.role, currentUser.id]);

  useEffect(() => {
    if (initialProgramId && !sessionActive) {
      setSelectionMode('program');
      setSelectedProgramId(initialProgramId);
      setExerciseIndex(0);
    }
  }, [initialProgramId, sessionActive]);

  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0],
    [clients, selectedClientId]
  );

  const sessionTrainer = useMemo(() => {
    if (currentUser.role === 'trainer') return currentUser;
    return (
      activeTrainers.find((t) => t.id === sessionTrainerId) ||
      users.find((u) => u.id === sessionTrainerId) ||
      currentUser
    );
  }, [currentUser, activeTrainers, users, sessionTrainerId]);

  const isCrossStudioOrNewTrainer = Boolean(
    activeClient &&
      ((sessionStudioId && sessionStudioId !== activeClient.studioId) ||
        (activeClient.assignedTrainerId && sessionTrainer.id !== activeClient.assignedTrainerId))
  );

  // Reset measurement fields when client switches (only when session isn't running) — never pre-fill BP!
  const prevClientIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!activeClient || activeClient.id === prevClientIdRef.current) return;
    prevClientIdRef.current = activeClient.id;
    if (!sessionActive) {
      setHeightBeforeCm('');
      setHeightAfterCm('');
      setWeightBeforeKg('');
      setWeightAfterKg('');
      setBpBefore('');
      setBpAfter('');
      setPostureBeforeSummary('');
      setPostureAfterSummary('');
      setBpBleStatus(null);
    }
  }, [activeClient, sessionActive]);

  const handleFillBaselineFromCard = () => {
    if (!activeClient) return;
    const latest = activeClient.anthropometry[activeClient.anthropometry.length - 1];
    if (latest) {
      const h = latest.heightAfterCm || latest.heightBeforeCm || latest.heightCm;
      if (h) setHeightBeforeCm(h.toFixed(1));
      if (latest.weightKg) setWeightBeforeKg(latest.weightKg.toFixed(1));
    }
    const latestPosture = activeClient.postureAssessments?.[activeClient.postureAssessments.length - 1];
    if (latestPosture && !postureBeforeSummary) {
      const summaryParts: string[] = [];
      if (latestPosture.kinesiologyReport?.summaryPattern) {
        summaryParts.push(latestPosture.kinesiologyReport.summaryPattern);
      } else if (latestPosture.beforeMeasurements.length > 0) {
        summaryParts.push(
          latestPosture.beforeMeasurements
            .slice(0, 3)
            .map((m) => `${m.label}: ${(m.deviationDeg ?? m.angleDeg).toFixed(1)}°`)
            .join(', ')
        );
      } else if (latestPosture.notes) {
        summaryParts.push(latestPosture.notes);
      }
      if (summaryParts.length > 0) {
        setPostureBeforeSummary(summaryParts.join(' · ').slice(0, 260));
      }
    }
  };

  const clientSubs = useMemo(
    () =>
      clientSubscriptions.filter(
        (s) => s.clientId === activeClient?.id && s.status === 'active' && s.remainingSessions > 0
      ),
    [clientSubscriptions, activeClient]
  );

  useEffect(() => {
    if (clientSubs.length > 0) {
      setSelectedSubId(clientSubs[0].id);
    } else {
      setSelectedSubId('');
    }
  }, [clientSubs]);

  const queueExercises = useMemo(() => {
    if (selectionMode === 'program') {
      const prog = programs.find((p) => p.id === selectedProgramId) || programs[0];
      if (!prog) return exercises.slice(0, 2);
      return prog.exerciseIds
        .map((id) => exercises.find((e) => e.id === id))
        .filter((x): x is Exercise => !!x);
    }
    const single = exercises.find((e) => e.id === selectedExerciseId) || exercises[0];
    return single ? [single] : [];
  }, [selectionMode, selectedProgramId, selectedExerciseId, programs, exercises]);

  const currentExercise = queueExercises[exerciseIndex] || queueExercises[0];

  const esp32Connected = liveSensors.esp32.streaming;
  const winchControllerConnected = liveSensors.winch.streaming;
  const winchReady = esp32Connected || winchControllerConnected;
  const winchVirtualFeedActive =
    !esp32Connected && winchControllerConnected && liveSensors.winch.feedSessionTelemetry;
  const myoConnected = liveSensors.myoblue.streaming;
  const wahooConnected = liveSensors.wahoo.streaming;

  const telemetry: TelemetryPoint = useMemo(() => {
    const virtTotal = winchVirtualFeedActive ? liveSensors.winch.tensionKg : 0;
    const virtQuarter = Number((virtTotal / 4).toFixed(1));
    return {
      t: tickRef.current,
      leftHandKg: esp32Connected ? liveSensors.esp32.lh : virtQuarter,
      rightHandKg: esp32Connected ? liveSensors.esp32.rh : virtQuarter,
      leftFootKg: esp32Connected ? liveSensors.esp32.lf : virtQuarter,
      rightFootKg: esp32Connected
        ? liveSensors.esp32.rf
        : Number(Math.max(0, virtTotal - virtQuarter * 3).toFixed(1)),
      totalWinchKg: esp32Connected ? liveSensors.esp32.totalKg : virtTotal,
      heartRateBpm: wahooConnected ? liveSensors.wahoo.heartRateBpm : 0,
      emgCh1Mv: myoConnected ? liveSensors.myoblue.ch1Mv : 0,
      emgCh2Mv: myoConnected ? liveSensors.myoblue.ch2Mv : 0,
    };
  }, [liveSensors, esp32Connected, winchVirtualFeedActive, myoConnected, wahooConnected]);

  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;

  // Real-Time Packet Accumulator: captures instantaneous min/max of every incoming tensometer, myo, and pulse sample
  useEffect(() => {
    const ex = exAccRef.current;
    const targetAcc = sessionActive ? sesAccRef.current : previewAccRef.current;
    let updatedAny = false;

    if (esp32Connected || winchVirtualFeedActive) {
      const totalKg = esp32Connected ? liveSensors.esp32.totalKg : liveSensors.winch.tensionKg;
      const virtQuarter = Number((totalKg / 4).toFixed(1));
      const lh = esp32Connected ? liveSensors.esp32.lh : virtQuarter;
      const rh = esp32Connected ? liveSensors.esp32.rh : virtQuarter;
      const lf = esp32Connected ? liveSensors.esp32.lf : virtQuarter;
      const rf = esp32Connected
        ? liveSensors.esp32.rf
        : Number(Math.max(0, totalKg - virtQuarter * 3).toFixed(1));
      if (sessionActive && exerciseState === 'running') {
        ex.hasLoad = true;
        ex.minWinchKg = Math.min(ex.minWinchKg, totalKg);
        ex.maxWinchKg = Math.max(ex.maxWinchKg, totalKg);
        ex.minLimbLoads.lh = Math.min(ex.minLimbLoads.lh, lh);
        ex.minLimbLoads.rh = Math.min(ex.minLimbLoads.rh, rh);
        ex.minLimbLoads.lf = Math.min(ex.minLimbLoads.lf, lf);
        ex.minLimbLoads.rf = Math.min(ex.minLimbLoads.rf, rf);
        ex.maxLimbLoads.lh = Math.max(ex.maxLimbLoads.lh, lh);
        ex.maxLimbLoads.rh = Math.max(ex.maxLimbLoads.rh, rh);
        ex.maxLimbLoads.lf = Math.max(ex.maxLimbLoads.lf, lf);
        ex.maxLimbLoads.rf = Math.max(ex.maxLimbLoads.rf, rf);
      }
      targetAcc.hasLoad = true;
      targetAcc.minWinchKg = Math.min(targetAcc.minWinchKg, totalKg);
      targetAcc.maxWinchKg = Math.max(targetAcc.maxWinchKg, totalKg);
      targetAcc.minLimbLoads.lh = Math.min(targetAcc.minLimbLoads.lh, lh);
      targetAcc.minLimbLoads.rh = Math.min(targetAcc.minLimbLoads.rh, rh);
      targetAcc.minLimbLoads.lf = Math.min(targetAcc.minLimbLoads.lf, lf);
      targetAcc.minLimbLoads.rf = Math.min(targetAcc.minLimbLoads.rf, rf);
      targetAcc.maxLimbLoads.lh = Math.max(targetAcc.maxLimbLoads.lh, lh);
      targetAcc.maxLimbLoads.rh = Math.max(targetAcc.maxLimbLoads.rh, rh);
      targetAcc.maxLimbLoads.lf = Math.max(targetAcc.maxLimbLoads.lf, lf);
      targetAcc.maxLimbLoads.rf = Math.max(targetAcc.maxLimbLoads.rf, rf);
      if (sessionActive && totalKg > 0) {
        const left = lh + lf;
        const right = rh + rf;
        const sym = Math.max(0, Math.round((1 - Math.abs(left - right) / Math.max(left, right, 0.1)) * 100));
        targetAcc.symSum += sym;
        targetAcc.symCount += 1;
      }
      updatedAny = true;
    }

    if (myoConnected) {
      const { ch1Mv, ch2Mv } = liveSensors.myoblue;
      if (sessionActive && exerciseState === 'running') {
        ex.hasEmg = true;
        ex.minEmg1 = Math.min(ex.minEmg1, ch1Mv);
        ex.maxEmg1 = Math.max(ex.maxEmg1, ch1Mv);
        ex.emg1Sum += ch1Mv;
        ex.minEmg2 = Math.min(ex.minEmg2, ch2Mv);
        ex.maxEmg2 = Math.max(ex.maxEmg2, ch2Mv);
        ex.emg2Sum += ch2Mv;
        ex.emgCount += 1;
      }
      if (sessionActive) {
        targetAcc.hasEmg = true;
        targetAcc.minEmg1 = Math.min(targetAcc.minEmg1, ch1Mv);
        targetAcc.maxEmg1 = Math.max(targetAcc.maxEmg1, ch1Mv);
        targetAcc.emg1Sum += ch1Mv;
        targetAcc.minEmg2 = Math.min(targetAcc.minEmg2, ch2Mv);
        targetAcc.maxEmg2 = Math.max(targetAcc.maxEmg2, ch2Mv);
        targetAcc.emg2Sum += ch2Mv;
        targetAcc.emgCount += 1;
      }
      updatedAny = true;
    }

    if (wahooConnected && liveSensors.wahoo.heartRateBpm > 0) {
      const hr = liveSensors.wahoo.heartRateBpm;
      if (sessionActive && exerciseState === 'running') {
        ex.hasHr = true;
        ex.minHr = Math.min(ex.minHr, hr);
        ex.maxHr = Math.max(ex.maxHr, hr);
        ex.hrSum += hr;
        ex.hrCount += 1;
      }
      targetAcc.hasHr = true;
      targetAcc.minHr = Math.min(targetAcc.minHr, hr);
      targetAcc.maxHr = Math.max(targetAcc.maxHr, hr);
      targetAcc.hrSum += hr;
      targetAcc.hrCount += 1;
      updatedAny = true;
    }

    if (updatedAny) {
      setStatsRenderTick((n) => (n + 1) % 1000000);
    }
  }, [liveSensors, esp32Connected, winchVirtualFeedActive, myoConnected, wahooConnected, sessionActive, exerciseState]);

  const lastAutoBpPacketRef = useRef<string | undefined>(liveSensors.bp.lastPacketAt);
  useEffect(() => {
    const packetAt = liveSensors.bp.lastPacketAt;
    if (
      !bpMeasuringPhase &&
      packetAt &&
      packetAt !== lastAutoBpPacketRef.current &&
      liveSensors.bp.sys &&
      liveSensors.bp.dia
    ) {
      lastAutoBpPacketRef.current = packetAt;
      const bpStr = `${liveSensors.bp.sys}/${liveSensors.bp.dia}`;
      const mapVal =
        liveSensors.bp.map ??
        Math.round(liveSensors.bp.dia + (liveSensors.bp.sys - liveSensors.bp.dia) / 3);
      if (!bpBefore.trim()) {
        setBpBefore(bpStr);
        setBpBleStatus({
          phase: 'before',
          sys: liveSensors.bp.sys,
          dia: liveSensors.bp.dia,
          map: mapVal,
          pulse: liveSensors.bp.pulse ?? 0,
          mode: liveSensors.bp.source === 'native_bluetooth' ? 'native_bluetooth' : 'web_bluetooth',
        });
      } else if ((sessionActive || completedExercises.length > 0 || bpBefore.trim() !== bpStr) && !bpAfter.trim()) {
        setBpAfter(bpStr);
        setBpBleStatus({
          phase: 'after',
          sys: liveSensors.bp.sys,
          dia: liveSensors.bp.dia,
          map: mapVal,
          pulse: liveSensors.bp.pulse ?? 0,
          mode: liveSensors.bp.source === 'native_bluetooth' ? 'native_bluetooth' : 'web_bluetooth',
        });
      }
    }
  }, [
    liveSensors.bp.lastPacketAt,
    liveSensors.bp.sys,
    liveSensors.bp.dia,
    liveSensors.bp.map,
    liveSensors.bp.pulse,
    liveSensors.bp.source,
    bpMeasuringPhase,
    bpBefore,
    bpAfter,
    sessionActive,
    completedExercises.length,
  ]);

  const lastAutoScalePacketRef = useRef<string | undefined>(liveSensors.scale.lastPacketAt);
  useEffect(() => {
    const packetAt = liveSensors.scale.lastPacketAt;
    if (
      packetAt &&
      packetAt !== lastAutoScalePacketRef.current &&
      liveSensors.scale.rawWeightKg !== null &&
      liveSensors.scale.stabilized
    ) {
      lastAutoScalePacketRef.current = packetAt;
      const wStr = liveSensors.scale.rawWeightKg.toFixed(1);
      if (!weightBeforeKg.trim()) {
        setWeightBeforeKg(wStr);
      } else if ((sessionActive || completedExercises.length > 0) && !weightAfterKg.trim()) {
        setWeightAfterKg(wStr);
      }
    }
  }, [
    liveSensors.scale.lastPacketAt,
    liveSensors.scale.rawWeightKg,
    liveSensors.scale.stabilized,
    weightBeforeKg,
    weightAfterKg,
    sessionActive,
    completedExercises.length,
  ]);

  // Sync countdown target duration when switching to a new exercise while idle
  const lastSyncedExerciseKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${currentExercise?.id || 'none'}-${exerciseIndex}`;
    if (key !== lastSyncedExerciseKeyRef.current && exerciseState === 'idle' && exerciseElapsedSec === 0) {
      lastSyncedExerciseKeyRef.current = key;
      const defSec = Math.max(10, currentExercise?.defaultDurationSec || 120);
      setExerciseTargetSec(defSec);
      setExerciseRemainingSec(defSec);
      setTimerExpired(false);
    }
  }, [currentExercise?.id, currentExercise?.defaultDurationSec, exerciseIndex, exerciseState, exerciseElapsedSec]);

  const applyTimerDuration = (nextTotalSec: number) => {
    const clamped = Math.max(10, Math.min(3600, Math.round(nextTotalSec)));
    setExerciseTargetSec(clamped);
    if (exerciseState === 'idle' && exerciseElapsedSec === 0) {
      setExerciseRemainingSec(clamped);
      setTimerExpired(false);
    } else {
      const rem = Math.max(0, clamped - exerciseElapsedSec);
      setExerciseRemainingSec(rem);
      setTimerExpired(rem === 0);
    }
  };

  // Session Timers (Countdown per exercise + Total Session Elapsed) + Real Sensor History Recorder
  useEffect(() => {
    const hasAnyLiveStream =
      esp32Connected || winchVirtualFeedActive || myoConnected || wahooConnected;
    const interval = setInterval(() => {
      tickRef.current += 1;

      if (exerciseState === 'running') {
        setExerciseElapsedSec((s) => s + 1);
        setSessionElapsedSec((s) => s + 1);
        setExerciseRemainingSec((rem) => {
          const next = Math.max(0, rem - 1);
          const prefs = timerAudioPrefsRef.current;
          const nowMs = Date.now();
          const canCue =
            prefs.enabled &&
            prefs.volumePct > 0 &&
            (lastAudioCueRef.current.sec !== next || nowMs - lastAudioCueRef.current.at > 450);

          if (rem > 0 && next === 0) {
            setTimerExpired(true);
            if (canCue) {
              lastAudioCueRef.current = { sec: 0, at: nowMs };
              playCountdownDoneTone(prefs.volumePct);
            }
          } else if (
            rem > 1 &&
            (next === 3 || next === 2 || next === 1) &&
            canCue
          ) {
            lastAudioCueRef.current = { sec: next, at: nowMs };
            playCountdownTickTone(prefs.volumePct);
          }
          return next;
        });
      }

      if (hasAnyLiveStream) {
        const point = { ...telemetryRef.current, t: tickRef.current };
        setHistory((prev) => [...prev.slice(-59), point]);
        if (sessionActive) {
          setSessionTelemetrySeries((prev) => [...prev.slice(-599), point]);
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [exerciseState, sessionActive, esp32Connected, winchVirtualFeedActive, myoConnected, wahooConnected]);

  // Report active session status up to App.tsx for the top-right persistent floating dialog
  useEffect(() => {
    const prog = programs.find((p) => p.id === selectedProgramId);
    onActiveSessionStateChange?.({
      active: sessionActive,
      clientName: activeClient?.name || 'Клиент',
      programTitle:
        selectionMode === 'program'
          ? prog?.title || 'Плановая тренировка'
          : currentExercise?.title || 'Упражнение',
      exerciseTitle: currentExercise?.title || 'Упражнение',
      sessionElapsedSec,
      isRunning: exerciseState === 'running',
    });
  }, [
    sessionActive,
    activeClient?.name,
    programs,
    selectedProgramId,
    selectionMode,
    currentExercise?.title,
    sessionElapsedSec,
    exerciseState,
    onActiveSessionStateChange,
  ]);

  const safeTargetWinchKg = Math.max(10, targetWinchKg || 10);
  const parsedExerciseLimitKg = Number(exerciseMaxLimitKg) > 0 ? Number(exerciseMaxLimitKg) : 0;
  const effectiveMaxThresholdKg =
    parsedExerciseLimitKg > 0
      ? Math.min(safeTargetWinchKg, parsedExerciseLimitKg)
      : safeTargetWinchKg;
  const limitExceeded = parsedExerciseLimitKg > 0 && telemetry.totalWinchKg >= parsedExerciseLimitKg;
  const loadRatio = telemetry.totalWinchKg / safeTargetWinchKg;
  const loadPct = Math.round(loadRatio * 100);
  const loadStatus: 'normal' | 'warning' | 'danger' =
    limitExceeded || loadRatio >= 1
      ? 'danger'
      : telemetry.totalWinchKg >= effectiveMaxThresholdKg * 0.85
      ? 'warning'
      : 'normal';

  const dispatchWinchMove = async (action: WinchMoveAction, statusNote?: string) => {
    if (action === 'ESTOP') {
      setWinchAutoHold(false);
      setWinchStatus('ESTOP');
      setWinchLastCmdMsg(statusNote || 'Аварийный стоп 220В активирован');
    } else if (action === 'RESET_ESTOP') {
      setWinchStatus('IDLE');
      setWinchLastCmdMsg(statusNote || 'Аварийный стоп сброшен, привод на тормозе');
    } else if (action === 'UP') {
      if (winchStatus === 'ESTOP') return;
      if (winchAutoLock && telemetry.totalWinchKg >= effectiveMaxThresholdKg) {
        setWinchStatus('LOCKED_WEIGHT');
        setWinchLastCmdMsg(
          `Блокировка тяги: достигнут предел ${effectiveMaxThresholdKg} кг`
        );
        await sendEsp32WinchCommand({
          cmd: 'WINCH_MOVE',
          action: 'LOCK_WEIGHT',
          targetKg: safeTargetWinchKg,
          maxKg: effectiveMaxThresholdKg,
          speedPct: winchSpeedPct,
        }).catch(() => undefined);
        return;
      }
      setWinchStatus('UP');
      setWinchLastCmdMsg(statusNote || `Набор тяги вверх (цель ${effectiveMaxThresholdKg} кг)`);
    } else if (action === 'DOWN') {
      if (winchStatus === 'ESTOP') return;
      setWinchStatus('DOWN');
      setWinchLastCmdMsg(statusNote || 'Плавное стравливание троса');
    } else if (action === 'FAST_DOWN') {
      if (winchStatus === 'ESTOP') return;
      setWinchAutoHold(false);
      setWinchStatus('FAST_DOWN');
      setWinchLastCmdMsg(statusNote || 'Контролируемый быстрый спуск до < 2 кг');
    } else if (action === 'HOLD') {
      if (winchStatus === 'ESTOP') return;
      setWinchStatus('HOLD');
      setWinchLastCmdMsg(statusNote || `Автокоррекция тяги: ${safeTargetWinchKg} ±2 кг`);
    } else if (action === 'LOCK_WEIGHT') {
      setWinchStatus('LOCKED_WEIGHT');
      setWinchLastCmdMsg(statusNote || `Автоблок: цель ${effectiveMaxThresholdKg} кг достигнута`);
    } else {
      if (winchStatus !== 'ESTOP') {
        setWinchStatus('IDLE');
        setWinchLastCmdMsg(statusNote || 'Стоп · электромагнитный тормоз зафиксирован');
      }
    }

    try {
      const res = await sendEsp32WinchCommand({
        cmd: 'WINCH_MOVE',
        action,
        targetKg: safeTargetWinchKg,
        maxKg: effectiveMaxThresholdKg,
        speedPct: winchSpeedPct,
      });
      if (!res.sent && winchReady) {
        setWinchLastCmdMsg((prev) => prev || 'Канал контроллера лебёдки занят');
      }
    } catch {
      setWinchLastCmdMsg('Ошибка передачи команды на контроллер 220В');
    }
  };

  // Automatic weight blocker & fast-release completion guard
  useEffect(() => {
    if (winchStatus === 'ESTOP') return;
    if (
      (winchAutoLock || limitExceeded) &&
      telemetry.totalWinchKg >= effectiveMaxThresholdKg &&
      (winchStatus === 'UP' || (winchStatus === 'HOLD' && limitExceeded))
    ) {
      setWinchStatus('LOCKED_WEIGHT');
      setWinchLastCmdMsg(
        `Автоблок: достигнуто натяжение ${telemetry.totalWinchKg.toFixed(1)} / ${effectiveMaxThresholdKg} кг`
      );
      sendEsp32WinchCommand({
        cmd: 'WINCH_MOVE',
        action: 'LOCK_WEIGHT',
        targetKg: safeTargetWinchKg,
        maxKg: effectiveMaxThresholdKg,
        speedPct: winchSpeedPct,
      }).catch(() => undefined);
    } else if (
      winchStatus === 'FAST_DOWN' &&
      winchReady &&
      telemetry.totalWinchKg <= 2
    ) {
      setWinchStatus('IDLE');
      setWinchLastCmdMsg('Быстрый спуск завершён: стропы ослаблены');
      sendEsp32WinchCommand({
        cmd: 'WINCH_MOVE',
        action: 'STOP',
        targetKg: safeTargetWinchKg,
        maxKg: effectiveMaxThresholdKg,
        speedPct: winchSpeedPct,
      }).catch(() => undefined);
    }
  }, [
    telemetry.totalWinchKg,
    effectiveMaxThresholdKg,
    safeTargetWinchKg,
    limitExceeded,
    winchAutoLock,
    winchStatus,
    winchSpeedPct,
    winchReady,
  ]);

  // Push 220V VFD configuration to controller (virtual / wired USB / ESP32) when thresholds change
  useEffect(() => {
    if (!winchReady) return;
    sendEsp32WinchCommand({
      cmd: 'WINCH_CONFIG',
      voltage: 220,
      targetKg: safeTargetWinchKg,
      maxKg: effectiveMaxThresholdKg,
      autoLock: winchAutoLock,
      autoHold: winchAutoHold && winchStatus !== 'ESTOP',
      speedPct: winchSpeedPct,
    }).catch(() => undefined);
  }, [
    winchReady,
    safeTargetWinchKg,
    effectiveMaxThresholdKg,
    winchAutoLock,
    winchAutoHold,
    winchSpeedPct,
    winchStatus,
  ]);

  // Safety Heartbeat while winch drive is active
  useEffect(() => {
    if (!winchReady) return;
    const isMoving =
      winchStatus === 'UP' ||
      winchStatus === 'DOWN' ||
      winchStatus === 'HOLD' ||
      winchStatus === 'FAST_DOWN';
    if (!isMoving) return;
    const timer = setInterval(() => {
      sendEsp32WinchCommand({
        cmd: 'PING',
        targetKg: safeTargetWinchKg,
        maxKg: effectiveMaxThresholdKg,
      }).catch(() => undefined);
    }, 500);
    return () => clearInterval(timer);
  }, [winchReady, winchStatus, safeTargetWinchKg, effectiveMaxThresholdKg]);

  const silhouetteSrc =
    activeClient?.gender === 'female'
      ? '/assets/aistudio/IMG_5190_59b2e751.jpeg'
      : '/assets/aistudio/IMG_5214_e2cd7709.jpeg';

  const sliderMaxKg = Math.max(2500, Math.ceil((safeTargetWinchKg * 1.15) / 50) * 50);

  const handleToggleClientGender = async (gender: 'male' | 'female') => {
    if (!activeClient || activeClient.gender === gender) return;
    const updated = await apiRequest<ClientProfile>(`/api/clients/${activeClient.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ gender }),
    });
    onClientUpdated?.(updated);
  };

  const symmetryPct = useMemo(() => {
    if (telemetry.totalWinchKg <= 0) {
      if (sesAccRef.current.symCount > 0) {
        return Math.round(sesAccRef.current.symSum / sesAccRef.current.symCount);
      }
      return 0;
    }
    const left = telemetry.leftHandKg + telemetry.leftFootKg;
    const right = telemetry.rightHandKg + telemetry.rightFootKg;
    const maxSide = Math.max(left, right, 0.1);
    const diff = Math.abs(left - right);
    return Math.max(0, Math.round((1 - diff / maxSide) * 100));
  }, [telemetry]);

  const peakWinchKg = useMemo(() => {
    return Math.max(sesAccRef.current.maxWinchKg, telemetry.totalWinchKg, ...history.map((h) => h.totalWinchKg));
  }, [telemetry, history]);

  const minWinchKg = useMemo(() => {
    if (sesAccRef.current.hasLoad && Number.isFinite(sesAccRef.current.minWinchKg)) {
      return Number(sesAccRef.current.minWinchKg.toFixed(1));
    }
    return Number(telemetry.totalWinchKg.toFixed(1));
  }, [telemetry]);

  const maxLimbLoads = useMemo(() => {
    const sMax = sesAccRef.current.maxLimbLoads;
    return {
      lh: Math.max(sMax.lh, telemetry.leftHandKg, ...history.map((h) => h.leftHandKg)),
      rh: Math.max(sMax.rh, telemetry.rightHandKg, ...history.map((h) => h.rightHandKg)),
      lf: Math.max(sMax.lf, telemetry.leftFootKg, ...history.map((h) => h.leftFootKg)),
      rf: Math.max(sMax.rf, telemetry.rightFootKg, ...history.map((h) => h.rightFootKg)),
    };
  }, [telemetry, history]);

  const minLimbLoads = useMemo(() => {
    const sMin = sesAccRef.current.minLimbLoads;
    return {
      lh: sesAccRef.current.hasLoad && Number.isFinite(sMin.lh) ? Number(sMin.lh.toFixed(1)) : 0,
      rh: sesAccRef.current.hasLoad && Number.isFinite(sMin.rh) ? Number(sMin.rh.toFixed(1)) : 0,
      lf: sesAccRef.current.hasLoad && Number.isFinite(sMin.lf) ? Number(sMin.lf.toFixed(1)) : 0,
      rf: sesAccRef.current.hasLoad && Number.isFinite(sMin.rf) ? Number(sMin.rf.toFixed(1)) : 0,
    };
  }, [telemetry]);

  const buildPendingExerciseStats = (): PendingExerciseStats | null => {
    if (!currentExercise) return null;
    const acc = exAccRef.current;
    const minW = acc.hasLoad && Number.isFinite(acc.minWinchKg) ? acc.minWinchKg : telemetry.totalWinchKg;
    const maxW = Math.max(acc.maxWinchKg, telemetry.totalWinchKg);
    const minLimb = acc.hasLoad
      ? {
          lh: Number.isFinite(acc.minLimbLoads.lh) ? acc.minLimbLoads.lh : 0,
          rh: Number.isFinite(acc.minLimbLoads.rh) ? acc.minLimbLoads.rh : 0,
          lf: Number.isFinite(acc.minLimbLoads.lf) ? acc.minLimbLoads.lf : 0,
          rf: Number.isFinite(acc.minLimbLoads.rf) ? acc.minLimbLoads.rf : 0,
        }
      : { lh: telemetry.leftHandKg, rh: telemetry.rightHandKg, lf: telemetry.leftFootKg, rf: telemetry.rightFootKg };
    const maxLimb = {
      lh: Math.max(acc.maxLimbLoads.lh, telemetry.leftHandKg),
      rh: Math.max(acc.maxLimbLoads.rh, telemetry.rightHandKg),
      lf: Math.max(acc.maxLimbLoads.lf, telemetry.leftFootKg),
      rf: Math.max(acc.maxLimbLoads.rf, telemetry.rightFootKg),
    };
    const minEmg1 = acc.hasEmg && Number.isFinite(acc.minEmg1) ? acc.minEmg1 : telemetry.emgCh1Mv;
    const avgEmg1 = acc.emgCount > 0 ? acc.emg1Sum / acc.emgCount : telemetry.emgCh1Mv;
    const maxEmg1 = Math.max(acc.maxEmg1, telemetry.emgCh1Mv);
    const minEmg2 = acc.hasEmg && Number.isFinite(acc.minEmg2) ? acc.minEmg2 : telemetry.emgCh2Mv;
    const avgEmg2 = acc.emgCount > 0 ? acc.emg2Sum / acc.emgCount : telemetry.emgCh2Mv;
    const maxEmg2 = Math.max(acc.maxEmg2, telemetry.emgCh2Mv);
    const minHrBpm =
      acc.hasHr && Number.isFinite(acc.minHr)
        ? Math.round(acc.minHr)
        : telemetry.heartRateBpm > 0
        ? Math.round(telemetry.heartRateBpm)
        : undefined;
    const avgHrBpm =
      acc.hrCount > 0
        ? Math.round(acc.hrSum / acc.hrCount)
        : telemetry.heartRateBpm > 0
        ? Math.round(telemetry.heartRateBpm)
        : undefined;
    const maxHrBpm =
      acc.hasHr && acc.maxHr > 0
        ? Math.round(acc.maxHr)
        : telemetry.heartRateBpm > 0
        ? Math.round(telemetry.heartRateBpm)
        : undefined;

    return {
      exerciseId: currentExercise.id,
      title: currentExercise.title,
      durationSec: Math.max(5, exerciseElapsedSec),
      minWinchKg: minW,
      maxWinchKg: maxW,
      minLimbLoads: minLimb,
      maxLimbLoads: maxLimb,
      minEmgMv: minEmg1,
      avgEmgMv: avgEmg1,
      maxEmgMv: maxEmg1,
      minEmgCh2Mv: minEmg2,
      avgEmgCh2Mv: avgEmg2,
      maxEmgCh2Mv: maxEmg2,
      minHrBpm,
      avgHrBpm,
      maxHrBpm,
    };
  };

  const activeSilhouetteAcc = sessionActive ? sesAccRef.current : previewAccRef.current;

  const handleResetSilhouetteMinMax = () => {
    if (sessionActive) {
      sesAccRef.current = makeEmptySesAcc();
    } else {
      previewAccRef.current = makeEmptySesAcc();
    }
    setStatsRenderTick((n) => (n + 1) % 1000000);
  };

  const handleStartExercise = () => {
    if (timerAudioPrefs.enabled && timerAudioPrefs.volumePct > 0) {
      ensureTimerAudioContext();
    }
    if (!sessionActive) {
      setSessionActive(true);
      setSessionStartedAtIso(new Date().toISOString());
      sesAccRef.current = makeEmptySesAcc();
      previewAccRef.current = makeEmptySesAcc();
      setSessionTelemetrySeries([]);
      setCompletedExercises([]);
      setSessionElapsedSec(0);
    }
    exAccRef.current = makeEmptyExAcc();
    if (exerciseElapsedSec === 0) {
      setExerciseRemainingSec(exerciseTargetSec);
      setTimerExpired(false);
    }
    setExerciseState('running');
  };

  const handlePauseToggle = () => {
    if (exerciseState !== 'running' && timerAudioPrefs.enabled && timerAudioPrefs.volumePct > 0) {
      ensureTimerAudioContext();
    }
    setExerciseState((prev) => (prev === 'running' ? 'paused' : 'running'));
  };

  const handleCompleteExercise = () => {
    const stats = buildPendingExerciseStats();
    if (!stats) return;
    setExerciseState('paused');
    setPendingFeedback({ stats });
  };

  const resetForExerciseAtIndex = (nextIdx: number) => {
    const nextEx = queueExercises[nextIdx] || queueExercises[0];
    const nextSec = Math.max(10, nextEx?.defaultDurationSec || 120);
    setExerciseIndex(nextIdx);
    setExerciseElapsedSec(0);
    setExerciseTargetSec(nextSec);
    setExerciseRemainingSec(nextSec);
    setTimerExpired(false);
    exAccRef.current = makeEmptyExAcc();
  };

  const handleNextExercise = () => {
    if (exerciseElapsedSec > 0 && currentExercise) {
      const stats = buildPendingExerciseStats();
      if (stats) {
        setExerciseState('paused');
        setPendingFeedback({ stats, advanceNext: true });
        return;
      }
    }
    const nextIdx = exerciseIndex + 1 < queueExercises.length ? exerciseIndex + 1 : 0;
    resetForExerciseAtIndex(nextIdx);
    if (!sessionActive) {
      setSessionActive(true);
      setSessionStartedAtIso(new Date().toISOString());
      sesAccRef.current = makeEmptySesAcc();
      previewAccRef.current = makeEmptySesAcc();
    }
    setExerciseState('running');
  };

  const handleFinishSessionClick = () => {
    if (exerciseElapsedSec > 0 && currentExercise) {
      const stats = buildPendingExerciseStats();
      if (stats) {
        setExerciseState('paused');
        setPendingFeedback({ stats, finishSession: true });
        return;
      }
    }
    setExerciseState('idle');
    setShowPaymentModal(true);
  };

  // Allow floating top-right dialog button ("Окончить") in App.tsx to trigger finish flow
  const prevFinishSignalRef = useRef(openFinishModalSignal || 0);
  useEffect(() => {
    if (
      typeof openFinishModalSignal === 'number' &&
      openFinishModalSignal > prevFinishSignalRef.current
    ) {
      prevFinishSignalRef.current = openFinishModalSignal;
      if (sessionActive) {
        handleFinishSessionClick();
      }
    }
  }, [openFinishModalSignal, sessionActive]);

  const handleSaveExerciseFeedback = (log: CompletedExerciseLog) => {
    const advanceNext = pendingFeedback?.advanceNext;
    const finishSession = pendingFeedback?.finishSession;
    setCompletedExercises((prev) => [...prev, log]);
    setPendingFeedback(null);

    if (finishSession) {
      setExerciseElapsedSec(0);
      setTimerExpired(false);
      exAccRef.current = makeEmptyExAcc();
      setExerciseState('idle');
      setShowPaymentModal(true);
    } else if (advanceNext) {
      const nextIdx = exerciseIndex + 1 < queueExercises.length ? exerciseIndex + 1 : 0;
      resetForExerciseAtIndex(nextIdx);
      setExerciseState('running');
    } else {
      resetForExerciseAtIndex(exerciseIndex);
      setExerciseState('idle');
    }
  };

  const finalPayAmount = useMemo(() => {
    if (paymentMethod === 'paid_subscription' || paymentMethod === 'paid_certificate') {
      return 0;
    }
    const foundPromo = promos.find(
      (p) => p.code.toUpperCase() === promoCodeInput.trim().toUpperCase() && p.active
    );
    if (foundPromo) {
      return Math.round(baseAmountRub * (1 - foundPromo.discountPercent / 100));
    }
    return baseAmountRub;
  }, [paymentMethod, promos, promoCodeInput, baseAmountRub]);

  const buildSessionEmgStats = () => {
    const s = sesAccRef.current;
    if (s.hasEmg && s.emgCount > 0) {
      return {
        ch1MinMv: Number((Number.isFinite(s.minEmg1) ? s.minEmg1 : 0).toFixed(2)),
        ch1AvgMv: Number((s.emg1Sum / s.emgCount).toFixed(2)),
        ch1MaxMv: Number(s.maxEmg1.toFixed(2)),
        ch2MinMv: Number((Number.isFinite(s.minEmg2) ? s.minEmg2 : 0).toFixed(2)),
        ch2AvgMv: Number((s.emg2Sum / s.emgCount).toFixed(2)),
        ch2MaxMv: Number(s.maxEmg2.toFixed(2)),
      };
    }
    if (completedExercises.length > 0) {
      const mins1 = completedExercises.map((e) => e.minEmgMv ?? e.avgEmgMv);
      const maxs1 = completedExercises.map((e) => e.maxEmgMv ?? e.avgEmgMv);
      const avgs1 = completedExercises.map((e) => e.avgEmgMv);
      const mins2 = completedExercises.map((e) => e.minEmgCh2Mv ?? e.avgEmgCh2Mv ?? e.avgEmgMv);
      const maxs2 = completedExercises.map((e) => e.maxEmgCh2Mv ?? e.avgEmgCh2Mv ?? e.avgEmgMv);
      const avgs2 = completedExercises.map((e) => e.avgEmgCh2Mv ?? e.avgEmgMv);
      return {
        ch1MinMv: Number(Math.min(...mins1).toFixed(2)),
        ch1AvgMv: Number((avgs1.reduce((a, b) => a + b, 0) / avgs1.length).toFixed(2)),
        ch1MaxMv: Number(Math.max(...maxs1).toFixed(2)),
        ch2MinMv: Number(Math.min(...mins2).toFixed(2)),
        ch2AvgMv: Number((avgs2.reduce((a, b) => a + b, 0) / avgs2.length).toFixed(2)),
        ch2MaxMv: Number(Math.max(...maxs2).toFixed(2)),
      };
    }
    return undefined;
  };

  const handleConfirmPaymentAndSave = async () => {
    if (!activeClient) return;
    setSavingSession(true);
    try {
      const prog = programs.find((p) => p.id === selectedProgramId);
      const sesAcc = sesAccRef.current;
      const computedAvgSym =
        sesAcc.symCount > 0 ? Math.round(sesAcc.symSum / sesAcc.symCount) : symmetryPct;
      const computedAvgHr =
        sesAcc.hrCount > 0 ? Math.round(sesAcc.hrSum / sesAcc.hrCount) : telemetry.heartRateBpm;
      const computedMinHr =
        sesAcc.hasHr && Number.isFinite(sesAcc.minHr) ? Math.round(sesAcc.minHr) : undefined;
      const computedMaxHr = sesAcc.hasHr && sesAcc.maxHr > 0 ? Math.round(sesAcc.maxHr) : undefined;
      const emgStats = buildSessionEmgStats();

      const saved = await apiRequest<TrainingSessionRecord>('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: activeBooking?.id,
          studioId: sessionStudioId || activeBooking?.studioId || activeClient.studioId,
          clientId: activeClient.id,
          trainerId: sessionTrainer.id,
          trainerName: sessionTrainer.name,
          assignTrainerAndStudio: assignTrainerAndStudio && isCrossStudioOrNewTrainer,
          programId: selectionMode === 'program' ? prog?.id : undefined,
          programTitle:
            selectionMode === 'program'
              ? prog?.title || 'Плановая тренировка'
              : currentExercise?.title || 'Свободное упражнение',
          startedAt: sessionStartedAtIso || new Date().toISOString(),
          durationSec: Math.max(60, sessionElapsedSec),
          completedExercises,
          minWinchKg,
          peakWinchKg,
          avgSymmetryPct: computedAvgSym,
          minLimbLoads,
          maxLimbLoads,
          emgStats,
          minHrBpm: computedMinHr,
          avgHrBpm: computedAvgHr,
          maxHrBpm: computedMaxHr,
          bpBefore: bpBefore.trim(),
          bpAfter: bpAfter.trim(),
          heightBeforeCm: Number(heightBeforeCm) || undefined,
          heightAfterCm: Number(heightAfterCm) || undefined,
          weightBeforeKg: Number(weightBeforeKg) || undefined,
          weightAfterKg: Number(weightAfterKg) || undefined,
          postureBeforeSummary: postureBeforeSummary.trim() || undefined,
          postureAfterSummary: postureAfterSummary.trim() || undefined,
          telemetrySeries: sessionTelemetrySeries.length > 0 ? sessionTelemetrySeries : history,
          notes: sessionNotes,
          paymentMethod,
          amountPaidRub: finalPayAmount,
          subscriptionId: selectedSubId || undefined,
        }),
      });
      onSessionSaved(saved);
      setLastSavedReport(saved);
      setShowPaymentModal(false);
      // Session ended strictly on "Окончить"
      setSessionActive(false);
      setExerciseState('idle');
      setAssignTrainerAndStudio(false);
      setShowSavedReportModal(true);
    } finally {
      setSavingSession(false);
    }
  };

  const handleExportPdf = () => {
    const resolvedStudioId =
      lastSavedReport?.studioId || sessionStudioId || activeClient?.studioId || studios[0]?.id;
    const studio = studios.find((s) => s.id === resolvedStudioId) || studios[0];
    const prog = programs.find((p) => p.id === selectedProgramId);
    const paymentLabels: Record<PaymentStatus, string> = {
      unpaid: 'Не оплачено',
      paid_card: 'Банковская карта',
      paid_cash: 'Наличные',
      paid_subscription: 'Списание с абонемента',
      paid_certificate: 'Подарочный сертификат',
    };
    const sesAcc = sesAccRef.current;
    exportSessionReportPdf({
      studioName: studio?.name || lastSavedReport?.studioName || 'ЭТАЛОН ПРАВИЛО',
      studioAddress: studio?.address || '',
      clientName: activeClient?.name || 'Клиент',
      trainerName: lastSavedReport?.trainerName || sessionTrainer.name,
      programTitle:
        lastSavedReport?.programTitle ||
        (selectionMode === 'program' ? prog?.title || 'Комплекс' : currentExercise?.title || 'Упражнение'),
      dateStr: new Date().toISOString().slice(0, 10),
      durationSec: lastSavedReport?.durationSec || Math.max(60, sessionElapsedSec),
      minWinchKg: lastSavedReport?.minWinchKg ?? minWinchKg,
      peakWinchKg: lastSavedReport?.peakWinchKg ?? peakWinchKg,
      avgSymmetryPct: lastSavedReport?.avgSymmetryPct ?? symmetryPct,
      minLimbLoads: lastSavedReport?.minLimbLoads ?? minLimbLoads,
      maxLimbLoads: lastSavedReport?.maxLimbLoads || maxLimbLoads,
      emgStats: lastSavedReport?.emgStats ?? buildSessionEmgStats(),
      minHrBpm:
        lastSavedReport?.minHrBpm ??
        (sesAcc.hasHr && Number.isFinite(sesAcc.minHr) ? Math.round(sesAcc.minHr) : undefined),
      avgHrBpm:
        lastSavedReport?.avgHrBpm ??
        (sesAcc.hrCount > 0 ? Math.round(sesAcc.hrSum / sesAcc.hrCount) : telemetry.heartRateBpm),
      maxHrBpm:
        lastSavedReport?.maxHrBpm ?? (sesAcc.hasHr && sesAcc.maxHr > 0 ? Math.round(sesAcc.maxHr) : undefined),
      bpBefore: lastSavedReport?.bpBefore ?? bpBefore,
      bpAfter: lastSavedReport?.bpAfter ?? bpAfter,
      heightBeforeCm: lastSavedReport?.heightBeforeCm ?? (Number(heightBeforeCm) || undefined),
      heightAfterCm: lastSavedReport?.heightAfterCm ?? (Number(heightAfterCm) || undefined),
      weightBeforeKg: lastSavedReport?.weightBeforeKg ?? (Number(weightBeforeKg) || undefined),
      weightAfterKg: lastSavedReport?.weightAfterKg ?? (Number(weightAfterKg) || undefined),
      postureBeforeSummary: lastSavedReport?.postureBeforeSummary ?? (postureBeforeSummary.trim() || undefined),
      postureAfterSummary: lastSavedReport?.postureAfterSummary ?? (postureAfterSummary.trim() || undefined),
      completedExercises: lastSavedReport?.completedExercises || completedExercises,
      telemetryHistory: lastSavedReport?.telemetrySeries || (sessionTelemetrySeries.length > 0 ? sessionTelemetrySeries : history),
      notes: lastSavedReport?.notes ?? sessionNotes,
      paymentLabel: paymentLabels[lastSavedReport?.paymentMethod || paymentMethod],
      amountPaidRub: lastSavedReport?.amountPaidRub ?? finalPayAmount,
    });
  };

  const toggleEquipmentConnect = async (
    dev: EquipmentDevice,
    transportOverride?: 'web_bluetooth' | 'native_bluetooth' | 'web_serial' | 'websocket_bridge',
    acceptAllDevices?: boolean,
    nativeSel?: {
      deviceId: string;
      deviceName: string;
      address: string;
      addressType?: 'public' | 'random' | 'unspecified';
      port?: string;
      protocol: 'auto' | 'gatt' | 'spp';
    }
  ) => {
    if (sensorBusyId) return;
    const isStandby =
      (dev.type === 'bp_b05' && liveSensors.bp.standby) ||
      (dev.type === 'xiaomi_scale' && liveSensors.scale.standby);
    if ((dev.connected || isStandby) && !transportOverride && !acceptAllDevices && !nativeSel) {
      setSensorBusyId(dev.id);
      setSensorStatusMsg('');
      try {
        await disconnectRealHardwareDevice({ device: dev, onDeviceUpdated });
        setSensorStatusMsg(`${dev.name} отключён.`);
      } finally {
        setSensorBusyId(null);
      }
      return;
    }

    const chMeta =
      dev.type === 'esp32_limbs'
        ? liveSensors.esp32
        : dev.type === 'myoblue_emg'
        ? liveSensors.myoblue
        : dev.type === 'wahoo_tickr'
        ? liveSensors.wahoo
        : dev.type === 'xiaomi_scale'
        ? liveSensors.scale
        : liveSensors.bp;

    if (chMeta.ready && !transportOverride && !acceptAllDevices && !nativeSel) {
      setSensorBusyId(dev.id);
      setSensorStatusMsg('');
      try {
        const res = await connectCachedHardwareDevice({
          device: dev,
          onDeviceUpdated,
          onDisconnectedNotice: (msg) => setSensorStatusMsg(msg),
        });
        setSensorStatusMsg(res.message);
      } finally {
        setSensorBusyId(null);
      }
      return;
    }

    const caps = getHardwareCapabilities();
    const effectiveTransport =
      transportOverride ||
      dev.hardwareConfig?.transport ||
      (caps.webBluetooth ? 'web_bluetooth' : 'native_bluetooth');

    if (effectiveTransport === 'native_bluetooth' && !nativeSel) {
      setNativePickerTarget({ device: dev });
      return;
    }

    setSensorBusyId(dev.id);
    setSensorStatusMsg('');
    try {
      const res = await connectRealHardwareDevice({
        device: dev,
        transportOverride: effectiveTransport,
        acceptAllDevices,
        nativeDeviceId: nativeSel?.deviceId,
        nativeDeviceName: nativeSel?.deviceName,
        nativeAddress: nativeSel?.address,
        nativeAddressType: nativeSel?.addressType,
        nativePort: nativeSel?.port,
        nativeProtocol: nativeSel?.protocol,
        onDeviceUpdated,
        onDisconnectedNotice: (msg) => setSensorStatusMsg(msg),
      });
      setSensorStatusMsg(res.message);
    } finally {
      setSensorBusyId(null);
    }
  };

  const handleMeasureBpBle = async (
    phase: 'before' | 'after',
    acceptAllDevices?: boolean,
    nativeSel?: {
      deviceId: string;
      deviceName: string;
      address: string;
      addressType?: 'public' | 'random' | 'unspecified';
      port?: string;
      protocol: 'auto' | 'gatt' | 'spp';
    }
  ) => {
    if (bpMeasuringPhase) return;
    const caps = getHardwareCapabilities();
    const b05Dev = equipment.find((d) => d.type === 'bp_b05');
    const useArmedHandle =
      !acceptAllDevices && !nativeSel && hasActiveHardwareHandle('bp_b05');

    if (!useArmedHandle && !nativeSel && !caps.webBluetooth && b05Dev) {
      setNativePickerTarget({ device: b05Dev, bpPhase: phase });
      return;
    }
    setBpMeasuringPhase(phase);
    setBpBleStatus({
      phase,
      progressMsg: useArmedHandle
        ? 'Тонометр уже подключён — запустите замер START / MEM на манжете...'
        : nativeSel
        ? 'Подключение тонометра по штатному Bluetooth...'
        : 'Поиск тонометра (BLE 0x1810)...',
    });
    try {
      let lastPatchAt = 0;

      const res = useArmedHandle
        ? await waitForNextBpReading({
            timeoutMs: 95000,
            onProgress: (msg) => {
              setBpBleStatus((prev) => ({ phase, deviceName: prev?.deviceName, progressMsg: msg }));
            },
          })
        : nativeSel
        ? await measureBloodPressureNative({
            deviceId: nativeSel.deviceId,
            deviceName: nativeSel.deviceName,
            address: nativeSel.address,
            port: nativeSel.port,
            protocol: nativeSel.protocol,
            onProgress: (msg) => {
              setBpBleStatus((prev) => ({ phase, deviceName: prev?.deviceName, progressMsg: msg }));
            },
          })
        : await measureBloodPressureBle({
        nameFilter: b05Dev?.hardwareConfig?.deviceNameFilter,
        acceptAllDevices,
        onConnected: ({ deviceName, batteryPct, services }) => {
          const svcList = services.length > 0 ? ` [${services.join(', ')}]` : '';
          const connMsg = `Подключён ${deviceName}${svcList} — запуск манжеты...`;
          setBpBleStatus({ phase, deviceName, progressMsg: connMsg });
          setSensorStatusMsg(connMsg);
          if (b05Dev) {
            apiRequest<EquipmentDevice>(`/api/equipment/${b05Dev.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                connected: true,
                streaming: true,
                connectionMode: 'web_bluetooth',
                ...(batteryPct !== undefined ? { batteryPct } : {}),
                lastReadingText: connMsg,
                lastError: '',
              }),
            })
              .then((up) => onDeviceUpdated(up))
              .catch(() =>
                onDeviceUpdated({
                  ...b05Dev,
                  connected: true,
                  streaming: true,
                  connectionMode: 'web_bluetooth',
                  ...(batteryPct !== undefined ? { batteryPct } : {}),
                  lastReadingText: connMsg,
                  lastError: '',
                })
              );
          }
        },
        onProgress: (msg) => {
          setBpBleStatus((prev) => ({ phase, deviceName: prev?.deviceName, progressMsg: msg }));
          const now = Date.now();
          if (b05Dev && now - lastPatchAt > 900) {
            lastPatchAt = now;
            apiRequest<EquipmentDevice>(`/api/equipment/${b05Dev.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                connected: true,
                streaming: true,
                lastReadingText: msg,
                lastError: '',
              }),
            })
              .then((up) => onDeviceUpdated(up))
              .catch(() => undefined);
          }
        },
      });

      if (!res.success) {
        setBpBleStatus({
          phase,
          error: res.message,
        });
        if (b05Dev && !res.cancelled && !hasActiveHardwareHandle('bp_b05')) {
          apiRequest<EquipmentDevice>(`/api/equipment/${b05Dev.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              connected: false,
              streaming: false,
              connectionMode: 'disconnected',
              lastError: res.message,
            }),
          })
            .then((up) => onDeviceUpdated(up))
            .catch(() => undefined);
        }
        return;
      }

      const bpStr = `${res.sys}/${res.dia}`;
      if (phase === 'before') {
        setBpBefore(bpStr);
      } else {
        setBpAfter(bpStr);
      }
      lastAutoBpPacketRef.current = new Date().toISOString();

      setBpBleStatus({
        phase,
        sys: res.sys,
        dia: res.dia,
        map: res.map,
        pulse: res.pulse,
        mode: res.mode,
        deviceName: res.deviceName,
        measuredAt: res.measuredAt,
      });

      if (!useArmedHandle) {
        if (b05Dev) {
          await cacheSuccessfulBleConnection({
            device: b05Dev,
            transport: res.mode,
            deviceName: res.deviceName,
            webBleDeviceId: res.webBleDeviceId,
            nativeDeviceId: nativeSel?.deviceId,
            nativeAddress: nativeSel?.address,
            nativeAddressType: nativeSel?.addressType,
            nativePort: nativeSel?.port,
            nativeProtocol: nativeSel?.protocol,
            batteryPct: res.batteryPct,
            lastReadingText: `${bpStr} мм рт. ст.${res.pulse ? ` · ${res.pulse} уд/мин` : ''}`,
          });
        }
        ingestHardwarePacket(
          {
            type: 'bp_b05',
            source: res.mode,
            timestamp: lastAutoBpPacketRef.current,
            deviceName: res.deviceName,
            batteryPct: res.batteryPct,
            sys: res.sys,
            dia: res.dia,
            map: res.map,
            pulse: res.pulse,
          },
          onDeviceUpdated
        );
      }

      if (b05Dev) {
        try {
          const updated = await apiRequest<EquipmentDevice>(`/api/equipment/${b05Dev.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              connected: true,
              streaming: true,
              connectionMode: res.mode,
              ...(res.batteryPct !== undefined ? { batteryPct: res.batteryPct } : {}),
              lastReadingText: `${bpStr} мм рт. ст.${res.pulse ? ` · ${res.pulse} уд/мин` : ''}`,
              lastError: '',
            }),
          });
          onDeviceUpdated(updated);
        } catch {
          // Non-fatal if offline; UI already captured real BP reading
        }
      }
    } finally {
      setBpMeasuringPhase(null);
    }
  };

  const parseBpPair = (val: string) => {
    const m = val.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
    return m ? { sys: Number(m[1]), dia: Number(m[2]) } : null;
  };
  const bpBeforeParsed = parseBpPair(bpBefore);
  const bpAfterParsed = parseBpPair(bpAfter);
  const latestBpParsed = bpAfterParsed || bpBeforeParsed;
  const bpElevated =
    latestBpParsed !== null && (latestBpParsed.sys >= 140 || latestBpParsed.dia >= 90);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const deviceIcon = (type: EquipmentDevice['type']) => {
    switch (type) {
      case 'esp32_limbs':
        return <Cpu className="w-4 h-4" />;
      case 'myoblue_emg':
        return <Activity className="w-4 h-4" />;
      case 'wahoo_tickr':
        return <HeartPulse className="w-4 h-4" />;
      case 'xiaomi_scale':
        return <Scale className="w-4 h-4" />;
      case 'bp_b05':
        return <Gauge className="w-4 h-4" />;
    }
  };

  // Build SVG polyline points for Winch Tension + Heart Rate Chart
  const chartPoints = useMemo(() => {
    const pts = history.length > 1 ? history : [telemetry, telemetry];
    const w = 640;
    const h = 150;
    const maxW = Math.max(100, safeTargetWinchKg * 1.15, ...pts.map((p) => p.totalWinchKg));
    const targetY = h - 12 - Math.min(1, safeTargetWinchKg / maxW) * (h - 24);
    const winchPath = pts
      .map((p, i) => {
        const x = (i / Math.max(1, pts.length - 1)) * w;
        const y = h - 12 - (p.totalWinchKg / maxW) * (h - 24);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const validHrPts = pts
      .map((p, i) => ({ hr: p.heartRateBpm, i }))
      .filter((item) => item.hr > 0);
    const hrPath =
      validHrPts.length >= 2
        ? validHrPts
            .map(({ hr, i }) => {
              const x = (i / Math.max(1, pts.length - 1)) * w;
              const norm = Math.max(0, Math.min(1, (hr - 40) / 160)); // 40..200 bpm range
              const y = h - 12 - norm * (h - 24);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ')
        : '';
    return { winchPath, hrPath, targetY };
  }, [history, telemetry, safeTargetWinchKg]);

  const currentExerciseLimbMatrix = useMemo(
    () => (currentExercise ? normalizeLimbMatrix(currentExercise.limbAngleMatrix) : null),
    [currentExercise]
  );

  const clientCollapsed = isBlockCollapsed('client');
  const timerCollapsed = isBlockCollapsed('timer');
  const exerciseCollapsed = isBlockCollapsed('exercise');
  const notesCollapsed = isBlockCollapsed('notes');
  const silhouetteCollapsed = isBlockCollapsed('silhouette');
  const sensorsCollapsed = isBlockCollapsed('sensors');
  const winchTargetCollapsed = isBlockCollapsed('winchTarget');
  const winchControlCollapsed = isBlockCollapsed('winchControl');
  const chartCollapsed = isBlockCollapsed('chart');
  const measurementsCollapsed = isBlockCollapsed('measurements');
  const myobluePanelCollapsed = layoutPrefs.collapsedBlocks?.myobluePanel ?? true;

  const leftExpandedCount = layoutPrefs.leftOrder.filter((k) => !isBlockCollapsed(k)).length;
  const rightExpandedCount = layoutPrefs.rightOrder.filter((k) => !isBlockCollapsed(k)).length;
  const bothLowerCollapsed = chartCollapsed && measurementsCollapsed;
  const isLayoutCustomized =
    layoutPrefs.leftOrder.join(',') !== DEFAULT_LEFT_ORDER.join(',') ||
    layoutPrefs.rightOrder.join(',') !== DEFAULT_RIGHT_ORDER.join(',') ||
    layoutPrefs.upperZones.join(',') !== DEFAULT_UPPER_ZONES.join(',') ||
    layoutPrefs.lowerOrder.join(',') !== DEFAULT_LOWER_ORDER.join(',') ||
    layoutPrefs.leftWidthPx !== DEFAULT_LAYOUT_PREFS.leftWidthPx ||
    layoutPrefs.rightWidthPx !== DEFAULT_LAYOUT_PREFS.rightWidthPx ||
    layoutPrefs.lowerHeightPx !== DEFAULT_LAYOUT_PREFS.lowerHeightPx ||
    layoutPrefs.bottomLeftPct !== DEFAULT_LAYOUT_PREFS.bottomLeftPct;
  const connectedSensorsCount = equipment.filter((d) => {
    const st = getHardwareConnectionStatus(d, liveSensors).state;
    return st === 'connected' || st === 'standby';
  }).length;

  const winchStatusMeta = (() => {
    switch (winchStatus) {
      case 'UP':
        return { label: 'Набор тяги', cls: 'bg-cyan-600 text-white' };
      case 'DOWN':
        return { label: 'Спуск', cls: 'bg-sky-600 text-white' };
      case 'HOLD':
        return { label: 'Автокоррекция', cls: 'bg-emerald-600 text-white' };
      case 'LOCKED_WEIGHT':
        return { label: 'Автоблок (вес)', cls: 'bg-amber-500 text-slate-950' };
      case 'FAST_DOWN':
        return { label: 'Быстр. спуск', cls: 'bg-orange-600 text-white animate-pulse' };
      case 'ESTOP':
        return { label: 'АВАРИЯ E-STOP', cls: 'bg-red-600 text-white animate-pulse' };
      default:
        return {
          label: 'Тормоз',
          cls: 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
        };
    }
  })();

  const sessionCssVars = {
    '--ls-left-w': `${layoutPrefs.leftWidthPx}px`,
    '--ls-right-w': `${layoutPrefs.rightWidthPx}px`,
    '--ls-lower-h': `${layoutPrefs.lowerHeightPx}px`,
    '--ls-bottom-left-w': `${layoutPrefs.bottomLeftPct}%`,
    '--ls-font-scale': String(effectiveFontScale),
    '--ls-left-client-h': `${layoutPrefs.leftClientHeightPx}px`,
    '--ls-left-timer-h': `${layoutPrefs.leftTimerHeightPx}px`,
    '--ls-left-ex-h': `${layoutPrefs.leftExerciseHeightPx}px`,
    '--ls-left-notes-h': `${layoutPrefs.leftNotesHeightPx}px`,
  } as React.CSSProperties;

  const renderDragHandle = (
    item: NonNullable<DragState>,
    title: string,
    cardKey: SessionBlockKey
  ) => (
    <div
      draggable
      role="button"
      tabIndex={0}
      aria-label={title}
      title={title}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', `${item.kind}:${item.key}`);
        const cardEl = cardRefs.current[cardKey];
        if (cardEl && e.dataTransfer.setDragImage) {
          e.dataTransfer.setDragImage(cardEl, 24, 18);
        }
        setDragItem(item);
      }}
      onDragEnd={() => {
        setDragItem(null);
        setSidebarDropHint(null);
        setZoneDropHint(null);
        setLowerDropHint(null);
      }}
      onTouchStart={(e) => {
        e.stopPropagation();
        setDragItem(item);
      }}
      onTouchMove={(e) => {
        const t = e.touches[0];
        if (!t) return;
        const hit = document.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null;
        if (!hit) return;
        if (item.kind === 'sidebar') {
          const cardEl = hit.closest('[data-sidebar-card]') as HTMLElement | null;
          if (cardEl) {
            const targetKey = cardEl.dataset.sidebarCard as UpperSidebarBlockKey | undefined;
            const col = cardEl.dataset.sidebarCol as 'left' | 'right' | undefined;
            if (targetKey && col && targetKey !== item.key) {
              const rect = cardEl.getBoundingClientRect();
              const pos: 'before' | 'after' = t.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
              setSidebarDropHint({ column: col, targetKey, position: pos });
              return;
            }
          }
          const colEndEl = hit.closest('[data-sidebar-col-end]') as HTMLElement | null;
          if (colEndEl) {
            const col = colEndEl.dataset.sidebarColEnd as 'left' | 'right' | undefined;
            if (col) setSidebarDropHint({ column: col, targetKey: '__end__', position: 'after' });
          }
        } else if (item.kind === 'lower') {
          const lowerEl = hit.closest('[data-lower-card]') as HTMLElement | null;
          const targetKey = lowerEl?.dataset.lowerCard as LowerBlockKey | undefined;
          setLowerDropHint(targetKey && targetKey !== item.key ? targetKey : null);
        } else if (item.kind === 'zone') {
          const zoneEl = hit.closest('[data-upper-zone]') as HTMLElement | null;
          const targetZone = zoneEl?.dataset.upperZone as UpperZoneKey | undefined;
          setZoneDropHint(targetZone && targetZone !== item.key ? targetZone : null);
        }
      }}
      onTouchEnd={() => {
        if (item.kind === 'sidebar' && sidebarDropHint) {
          moveSidebarBlock(
            item.key,
            sidebarDropHint.column,
            sidebarDropHint.targetKey,
            sidebarDropHint.position
          );
        } else if (item.kind === 'lower' && lowerDropHint) {
          swapLowerBlocks(item.key, lowerDropHint);
        } else if (item.kind === 'zone' && zoneDropHint) {
          swapUpperZones(item.key, zoneDropHint);
        }
        setDragItem(null);
        setSidebarDropHint(null);
        setZoneDropHint(null);
        setLowerDropHint(null);
      }}
      className="p-0.5 -ml-0.5 rounded text-slate-300 hover:text-cyan-600 dark:text-slate-600 dark:hover:text-cyan-400 cursor-grab active:cursor-grabbing shrink-0 touch-none"
    >
      <GripVertical className="w-3.5 h-3.5" />
    </div>
  );

  const renderSidebarCard = (
    key: UpperSidebarBlockKey,
    column: 'left' | 'right',
    expandedCountInCol: number,
    isLastInCol: boolean
  ): React.ReactNode => {
    const isHeightManaged =
      key === 'client' || key === 'timer' || key === 'exercise' || key === 'notes';
    const collapsed = isBlockCollapsed(key);
    const isSingleExpanded = isHeightManaged && !collapsed && expandedCountInCol === 1;
    const isBeingDragged = dragItem?.kind === 'sidebar' && dragItem.key === key;
    const showBefore =
      sidebarDropHint?.column === column &&
      sidebarDropHint.targetKey === key &&
      sidebarDropHint.position === 'before';
    const showAfter =
      sidebarDropHint?.column === column &&
      sidebarDropHint.targetKey === key &&
      sidebarDropHint.position === 'after';

    const heightClass =
      key === 'client'
        ? collapsed
          ? 'shrink-0'
          : expandedCountInCol === 1
          ? 'lg:flex-1 lg:min-h-[var(--ls-left-client-h)]'
          : 'lg:h-[var(--ls-left-client-h)] lg:shrink-0'
        : key === 'timer'
        ? collapsed
          ? 'shrink-0'
          : expandedCountInCol === 1
          ? 'lg:flex-1 lg:min-h-[var(--ls-left-timer-h)]'
          : 'lg:h-[var(--ls-left-timer-h)] lg:shrink-0'
        : key === 'exercise'
        ? collapsed
          ? 'shrink-0'
          : expandedCountInCol === 1
          ? 'lg:flex-1 lg:min-h-[var(--ls-left-ex-h)]'
          : 'lg:h-[var(--ls-left-ex-h)] lg:shrink-0'
        : key === 'notes'
        ? collapsed
          ? 'shrink-0'
          : expandedCountInCol === 1
          ? 'lg:flex-1 lg:min-h-[var(--ls-left-notes-h)]'
          : 'lg:h-[var(--ls-left-notes-h)] lg:shrink-0'
        : 'shrink-0';

    const dragProps = {
      'data-sidebar-card': key,
      'data-sidebar-col': column,
      onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
        if (dragItem?.kind !== 'sidebar' || dragItem.key === key) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        const rect = e.currentTarget.getBoundingClientRect();
        const pos: 'before' | 'after' =
          e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        if (
          sidebarDropHint?.column !== column ||
          sidebarDropHint.targetKey !== key ||
          sidebarDropHint.position !== pos
        ) {
          setSidebarDropHint({ column, targetKey: key, position: pos });
        }
      },
      onDrop: (e: React.DragEvent<HTMLDivElement>) => {
        if (dragItem?.kind !== 'sidebar' || dragItem.key === key) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const pos: 'before' | 'after' =
          e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        moveSidebarBlock(dragItem.key, column, key, pos);
        setDragItem(null);
        setSidebarDropHint(null);
      },
    };

    const resizeHandleMeta: Record<
      'client' | 'timer' | 'exercise' | 'notes',
      {
        mode: 'leftClient' | 'leftTimer' | 'leftExercise' | 'leftNotes';
        prefKey:
          | 'leftClientHeightPx'
          | 'leftTimerHeightPx'
          | 'leftExerciseHeightPx'
          | 'leftNotesHeightPx';
        title: string;
      }
    > = {
      client: {
        mode: 'leftClient',
        prefKey: 'leftClientHeightPx',
        title: 'Потяните границу, чтобы изменить высоту блока «Клиент сессии» (двойной клик — сброс)',
      },
      timer: {
        mode: 'leftTimer',
        prefKey: 'leftTimerHeightPx',
        title: 'Потяните границу, чтобы изменить высоту блока «Управление таймером» (двойной клик — сброс)',
      },
      exercise: {
        mode: 'leftExercise',
        prefKey: 'leftExerciseHeightPx',
        title: 'Потяните границу, чтобы изменить высоту блока «Упражнение (программа)» (двойной клик — сброс)',
      },
      notes: {
        mode: 'leftNotes',
        prefKey: 'leftNotesHeightPx',
        title: 'Потяните границу, чтобы изменить высоту блока «Заметки» (двойной клик — сброс)',
      },
    };

    let cardInner: React.ReactNode = null;

    if (key === 'client') {
      cardInner = (
        <div
          ref={(el) => {
            cardRefs.current.client = el;
          }}
          className={`${heightClass} rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 space-y-2 overflow-y-auto ${
            isBeingDragged ? 'opacity-50 ring-1 ring-cyan-500/60' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0">
              {renderDragHandle(
                { kind: 'sidebar', key: 'client' },
                'Перетащить блок «Клиент сессии»',
                'client'
              )}
              <button
                type="button"
                onClick={() => toggleBlockCollapsed('client')}
                className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer group"
                title={clientCollapsed ? 'Развернуть блок «Клиент сессии»' : 'Свернуть блок «Клиент сессии»'}
              >
                {clientCollapsed ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                )}
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                  {clientCollapsed && activeClient
                    ? `Клиент: ${activeClient.name}`
                    : 'Клиент сессии'}
                </span>
              </button>
            </div>
            {!clientCollapsed && (
              <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 p-0.5 text-[11px] shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleClientGender('male')}
                  className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                    activeClient?.gender !== 'female'
                      ? 'bg-slate-900 dark:bg-cyan-600 text-white'
                      : 'text-slate-500'
                  }`}
                >
                  Муж
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleClientGender('female')}
                  className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                    activeClient?.gender === 'female'
                      ? 'bg-slate-900 dark:bg-cyan-600 text-white'
                      : 'text-slate-500'
                  }`}
                >
                  Жен
                </button>
              </div>
            )}
          </div>

          {!clientCollapsed && (
            <>
              <div className="flex items-center gap-2">
                {activeClient && (
                  <ClientAvatar
                    name={activeClient.name}
                    avatarUrl={activeClient.avatarUrl}
                    size="xs"
                  />
                )}
                <select
                  value={selectedClientId}
                  disabled={sessionActive}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedClientId(nextId);
                    const cl = clients.find((c) => c.id === nextId);
                    if (cl) {
                      setSessionStudioId(cl.studioId || currentUser.studioId || studios[0]?.id || '');
                      if (currentUser.role !== 'trainer') {
                        setSessionTrainerId(
                          cl.assignedTrainerId ||
                            activeTrainers.find((t) => t.studioId === cl.studioId)?.id ||
                            currentUser.id
                        );
                      }
                    }
                    setAssignTrainerAndStudio(false);
                  }}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="block text-[10px] font-medium text-slate-500 mb-0.5">Студия</label>
                  <select
                    value={sessionStudioId}
                    disabled={sessionActive}
                    onChange={(e) => {
                      const nextStId = e.target.value;
                      setSessionStudioId(nextStId);
                      if (currentUser.role !== 'trainer') {
                        const curT = activeTrainers.find((t) => t.id === sessionTrainerId);
                        if (!curT || curT.studioId !== nextStId) {
                          const studioTrainer = activeTrainers.find((t) => t.studioId === nextStId);
                          if (studioTrainer) setSessionTrainerId(studioTrainer.id);
                        }
                      }
                    }}
                    className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                  >
                    {studios.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-slate-500 mb-0.5">Тренер</label>
                  {currentUser.role === 'trainer' ? (
                    <div className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 truncate">
                      {currentUser.name}
                    </div>
                  ) : (
                    <select
                      value={sessionTrainerId}
                      disabled={sessionActive}
                      onChange={(e) => setSessionTrainerId(e.target.value)}
                      className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                    >
                      {!activeTrainers.some((t) => t.id === sessionTrainerId) && (
                        <option value={currentUser.id}>{currentUser.name}</option>
                      )}
                      {activeTrainers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {isCrossStudioOrNewTrainer && (
                <div className="p-2 rounded-lg bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/60 text-[10px] space-y-1">
                  <div className="font-semibold text-cyan-800 dark:text-cyan-200">
                    Занятие с новым тренером / в другой студии
                  </div>
                  {sessionTrainer.role === 'trainer' && (
                    <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={sessionActive}
                        checked={assignTrainerAndStudio}
                        onChange={(e) => setAssignTrainerAndStudio(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>Закрепить клиента за тренером и студией</span>
                    </label>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      );
    } else if (key === 'timer') {
      cardInner = (
        <div
          ref={(el) => {
            cardRefs.current.timer = el;
          }}
          className={`${heightClass} rounded-2xl bg-gradient-to-br from-white/75 via-sky-50/40 to-cyan-50/30 dark:from-slate-900/70 dark:via-slate-900/50 dark:to-cyan-950/25 backdrop-blur-xl border border-white/75 dark:border-white/15 shadow-[0_8px_24px_-12px_rgba(14,116,144,0.22),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.12)] p-2.5 flex flex-col justify-between gap-2 overflow-y-auto ${
            isBeingDragged ? 'opacity-50 ring-1 ring-cyan-500/60' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-start gap-1 min-w-0">
              {renderDragHandle(
                { kind: 'sidebar', key: 'timer' },
                'Перетащить блок «Управление таймером»',
                'timer'
              )}
              <button
                type="button"
                onClick={() => toggleBlockCollapsed('timer')}
                className="flex items-start gap-1.5 min-w-0 text-left cursor-pointer group"
                title={
                  timerCollapsed ? 'Развернуть блок «Управление таймером»' : 'Свернуть блок «Управление таймером»'
                }
              >
                {timerCollapsed ? (
                  <ChevronDown className="w-3.5 h-3.5 mt-0.5 text-slate-500 dark:text-slate-400 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 shrink-0" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 mt-0.5 text-slate-500 dark:text-slate-400 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 truncate">
                    Управление таймером
                  </div>
                  {!timerCollapsed && (
                    <div className="text-[10px] font-mono text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                      Прошло: {formatTimer(exerciseElapsedSec)} · Цель: {formatTimer(exerciseTargetSec)}
                    </div>
                  )}
                </div>
              </button>
            </div>
            <div
              className={`font-mono ${
                timerCollapsed ? 'text-sm' : 'text-2xl'
              } font-bold tabular-nums leading-none shrink-0 ${
                timerExpired
                  ? 'text-rose-600 dark:text-rose-400 animate-pulse'
                  : exerciseRemainingSec <= 10 && exerciseState === 'running'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-cyan-700 dark:text-cyan-300'
              }`}
            >
              {formatTimer(exerciseRemainingSec)}
            </div>
          </div>

          {!timerCollapsed && (
            <>
              {/* Liquid Glass iPod-style Timer Wheel */}
              <div className="pt-1.5 pb-1 border-t border-white/60 dark:border-white/10 flex flex-col items-center">
                <IpodRotaryWheel
                  appearance="liquid_glass"
                  ariaLabel="Круглый регулятор таймера"
                  size={186}
                  stepAngleDeg={18}
                  progressPct={
                    exerciseTargetSec > 0
                      ? Math.round((exerciseRemainingSec / exerciseTargetSec) * 100)
                      : 0
                  }
                  accentTone={
                    timerExpired
                      ? 'rose'
                      : exerciseRemainingSec <= 10 && exerciseState === 'running'
                      ? 'amber'
                      : 'cyan'
                  }
                  onStep={(steps) => applyTimerDuration(exerciseTargetSec + steps * 15)}
                  ringHint="Поверните кольцо: ±15с"
                  centerButton={
                    exerciseState === 'idle'
                      ? {
                          label: 'Пуск',
                          icon: <Play className="w-4 h-4 fill-current" />,
                          tone: 'emerald',
                          title: 'Пуск — начать отсчёт упражнения',
                          onClick: handleStartExercise,
                        }
                      : exerciseState === 'running'
                      ? {
                          label: 'Пауза',
                          icon: <Pause className="w-4 h-4" />,
                          tone: 'amber',
                          active: true,
                          title: 'Пауза — приостановить таймер',
                          onClick: handlePauseToggle,
                        }
                      : {
                          label: 'Пуск',
                          subLabel: 'далее',
                          icon: <Play className="w-4 h-4 fill-current" />,
                          tone: 'emerald',
                          title: 'Продолжить упражнение',
                          onClick: handlePauseToggle,
                        }
                  }
                  topButton={{
                    label: 'Завершить',
                    subLabel: 'стоп',
                    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />,
                    tone: 'emerald',
                    title: 'Стоп — завершить текущее упражнение',
                    onClick: handleCompleteExercise,
                  }}
                  bottomButton={{
                    label: 'Окончить',
                    subLabel: 'тренировку',
                    icon: <Flag className="w-3.5 h-3.5" />,
                    tone: 'primary',
                    title: 'Окончить тренировку',
                    onClick: handleFinishSessionClick,
                  }}
                  leftButton={{
                    label: 'Сброс',
                    icon: <RotateCcw className="w-3.5 h-3.5" />,
                    tone: 'neutral',
                    title: 'Сбросить отсчёт к выставленному времени',
                    onClick: () => {
                      setExerciseState('idle');
                      setExerciseElapsedSec(0);
                      setExerciseRemainingSec(exerciseTargetSec);
                      setTimerExpired(false);
                    },
                  }}
                  rightButton={{
                    label: 'След.',
                    icon: <SkipForward className="w-3.5 h-3.5" />,
                    tone: 'neutral',
                    title: 'Следующее упражнение',
                    onClick: handleNextExercise,
                  }}
                />
              </div>

              {timerExpired && (
                <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-rose-50/75 dark:bg-rose-950/40 backdrop-blur-md border border-rose-200/80 dark:border-rose-500/30 text-[10px] font-medium text-rose-700 dark:text-rose-300">
                  <span>Время вышло (00:00)</span>
                  <button
                    type="button"
                    onClick={() => applyTimerDuration(exerciseTargetSec + 30)}
                    className="px-1.5 py-0.5 rounded bg-rose-600/90 hover:bg-rose-600 text-white font-mono text-[10px] cursor-pointer"
                  >
                    +30с
                  </button>
                </div>
              )}

              {/* Timer Audio Signal & Volume Controls */}
              <div className="px-2 py-1.5 rounded-xl border border-white/65 dark:border-white/12 bg-white/45 dark:bg-white/[0.04] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] space-y-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      ensureTimerAudioContext();
                      setTimerAudioPrefs((prev) => {
                        const nextEnabled = !prev.enabled;
                        const next: TimerAudioPrefs = {
                          ...prev,
                          enabled: nextEnabled,
                          volumePct: nextEnabled && prev.volumePct === 0 ? 75 : prev.volumePct,
                        };
                        saveTimerAudioPrefs(currentUser.id, next);
                        return next;
                      });
                    }}
                    title={
                      timerAudioPrefs.enabled && timerAudioPrefs.volumePct > 0
                        ? 'Выключить звуковой сигнал таймера'
                        : 'Включить звуковой сигнал таймера'
                    }
                    className={`p-1 rounded-md border backdrop-blur-sm cursor-pointer shrink-0 transition-colors ${
                      timerAudioPrefs.enabled && timerAudioPrefs.volumePct > 0
                        ? 'border-cyan-400/50 bg-cyan-500/15 dark:bg-cyan-400/15 text-cyan-700 dark:text-cyan-300'
                        : 'border-white/70 dark:border-white/15 bg-white/50 dark:bg-white/[0.05] text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {timerAudioPrefs.enabled && timerAudioPrefs.volumePct > 0 ? (
                      <Volume2 className="w-3.5 h-3.5" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <input
                    type="range"
                    aria-label="Громкость звукового сигнала таймера"
                    min={0}
                    max={100}
                    step={5}
                    value={timerAudioPrefs.enabled ? timerAudioPrefs.volumePct : 0}
                    onChange={(e) => {
                      ensureTimerAudioContext();
                      const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                      setTimerAudioPrefs((prev) => {
                        const next: TimerAudioPrefs = {
                          ...prev,
                          enabled: val > 0,
                          volumePct: val,
                        };
                        saveTimerAudioPrefs(currentUser.id, next);
                        return next;
                      });
                    }}
                    className="flex-1 min-w-0 cursor-pointer accent-cyan-600"
                  />

                  <span className="w-8 text-right font-mono text-[10px] font-semibold tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
                    {timerAudioPrefs.enabled && timerAudioPrefs.volumePct > 0
                      ? `${timerAudioPrefs.volumePct}%`
                      : 'Выкл'}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      ensureTimerAudioContext();
                      const testVol =
                        timerAudioPrefs.enabled && timerAudioPrefs.volumePct > 0
                          ? timerAudioPrefs.volumePct
                          : 75;
                      playCountdownDoneTone(testVol);
                    }}
                    title="Проверить громкость сигнала таймера"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-white/75 dark:border-white/15 bg-white/60 dark:bg-white/[0.06] text-[10px] font-medium text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/15 cursor-pointer shrink-0 transition-colors"
                  >
                    <Bell className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                    <span>Тест</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      );
    } else if (key === 'exercise') {
      cardInner = (
        <div
          ref={(el) => {
            cardRefs.current.exercise = el;
          }}
          className={`${heightClass} rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 space-y-2 overflow-y-auto ${
            isBeingDragged ? 'opacity-50 ring-1 ring-cyan-500/60' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              {renderDragHandle(
                { kind: 'sidebar', key: 'exercise' },
                'Перетащить блок «Упражнение (программа)»',
                'exercise'
              )}
              <button
                type="button"
                onClick={() => toggleBlockCollapsed('exercise')}
                className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer group"
                title={
                  exerciseCollapsed
                    ? 'Развернуть блок «Упражнение (программа)»'
                    : 'Свернуть блок «Упражнение (программа)»'
                }
              >
                {exerciseCollapsed ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                )}
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 truncate">
                  {exerciseCollapsed && currentExercise
                    ? `Упр: ${currentExercise.title}`
                    : 'Упражнение (программа)'}
                </span>
              </button>
            </div>
            {exerciseCollapsed && currentExercise && (
              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                {exerciseIndex + 1}/{queueExercises.length}
              </span>
            )}
          </div>

          {!exerciseCollapsed && (
            <>
              <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode('program');
                    setExerciseIndex(0);
                  }}
                  className={`py-1 text-[11px] font-medium rounded-md cursor-pointer truncate px-1 ${
                    selectionMode === 'program'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  Программа
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode('exercise');
                    setExerciseIndex(0);
                  }}
                  className={`py-1 text-[11px] font-medium rounded-md cursor-pointer truncate px-1 ${
                    selectionMode === 'exercise'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  Упражнение
                </button>
              </div>

              {selectionMode === 'program' ? (
                <div className="space-y-1.5">
                  <select
                    value={selectedProgramId}
                    onChange={(e) => {
                      setSelectedProgramId(e.target.value);
                      setExerciseIndex(0);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {programs.map((p) => {
                      const pExs = p.exerciseIds
                        .map((id) => exercises.find((ex) => ex.id === id))
                        .filter((ex): ex is Exercise => Boolean(ex));
                      const pDiff = computeProgramDifficulty(pExs);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.exerciseIds.length} упр. · {pDiff.avg.toFixed(1)}★)
                        </option>
                      );
                    })}
                  </select>
                  {queueExercises.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-1.5 px-1">
                      <DifficultyStars
                        value={computeProgramDifficulty(queueExercises).avg}
                        size="xs"
                        showNumeric
                        showLabel
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        {queueExercises.map((ex, idx) => (
                          <button
                            key={`${ex.id}-${idx}`}
                            type="button"
                            onClick={() => {
                              resetForExerciseAtIndex(idx);
                              setExerciseState('idle');
                            }}
                            title={`${ex.title} · ${inferExerciseDifficulty(ex)}/5★`}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border cursor-pointer ${
                              idx === exerciseIndex
                                ? 'border-cyan-500 bg-cyan-500/10 font-semibold text-cyan-700 dark:text-cyan-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:opacity-80'
                            }`}
                          >
                            <span>{idx + 1}</span>
                            <span>·</span>
                            <span>{inferExerciseDifficulty(ex)}★</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <select
                  value={selectedExerciseId}
                  onChange={(e) => {
                    setSelectedExerciseId(e.target.value);
                    setExerciseIndex(0);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {exercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} ({ex.category} · {inferExerciseDifficulty(ex)}★)
                    </option>
                  ))}
                </select>
              )}

              {currentExercise && (
                <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                        <span className="truncate font-medium">
                          Упр. {exerciseIndex + 1}/{queueExercises.length} · {currentExercise.category}
                        </span>
                        <DifficultyStars
                          value={inferExerciseDifficulty(currentExercise)}
                          size="xs"
                        />
                      </div>
                      <div className="font-display text-sm font-semibold mt-0.5 leading-snug">
                        {currentExercise.title}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowExerciseOverview((v) => !v)}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <span>{showExerciseOverview ? 'Свернуть' : 'Обзор'}</span>
                      {showExerciseOverview ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                  </div>

                  {showExerciseOverview && (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-2 text-[11px]">
                      <p className="text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        {currentExercise.instructions}
                      </p>

                      {currentExercise.targetMuscles?.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {currentExercise.targetMuscles.map((m) => (
                            <span
                              key={m}
                              className="px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200/70 dark:border-cyan-800/60 text-[10px] text-cyan-800 dark:text-cyan-300"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* 5x3 Таблица по углам и стойкам конечностей (как в базе упражнений) */}
                      {currentExerciseLimbMatrix && (
                        <div className="space-y-1">
                          <div className="font-semibold text-[10px] text-slate-600 dark:text-slate-300">
                            Углы конечности (стойки и углы):
                          </div>
                          <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                            <table className="w-full text-[10px] border-collapse">
                              <thead>
                                <tr className="bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-left">
                                  <th className="px-2 py-1 font-semibold">Конечность</th>
                                  <th className="px-2 py-1 font-semibold text-center">Стойка</th>
                                  <th className="px-2 py-1 font-semibold text-center">Угол</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                                {EXERCISE_LIMB_ROWS.map((row) => {
                                  const cell = currentExerciseLimbMatrix[row.key];
                                  return (
                                    <tr key={row.key}>
                                      <td className="px-2 py-1 font-medium text-slate-700 dark:text-slate-200">
                                        {row.label}
                                      </td>
                                      <td className="px-2 py-1 text-center font-mono tabular-nums font-semibold">
                                        {cell.stand}
                                      </td>
                                      <td className="px-2 py-1 text-center font-mono tabular-nums font-semibold">
                                        {cell.angle}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {currentExercise.exerciseType && (
                        <div className="text-[10px] text-slate-600 dark:text-slate-300">
                          <span className="font-semibold">Тип:</span> {currentExercise.exerciseType} · Реком. нагрузка{' '}
                          {currentExercise.recommendedLoadPct}%
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      );
    } else if (key === 'notes') {
      cardInner = (
        <div
          ref={(el) => {
            cardRefs.current.notes = el;
          }}
          className={`${heightClass} rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 flex flex-col gap-1.5 min-h-0 ${
            isBeingDragged ? 'opacity-50 ring-1 ring-cyan-500/60' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 w-full shrink-0">
            <div className="flex items-center gap-1 min-w-0">
              {renderDragHandle(
                { kind: 'sidebar', key: 'notes' },
                'Перетащить блок «Заметки в отчёт»',
                'notes'
              )}
              <button
                type="button"
                onClick={() => toggleBlockCollapsed('notes')}
                className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer group"
                title={notesCollapsed ? 'Развернуть блок «Заметки»' : 'Свернуть блок «Заметки»'}
              >
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 truncate">
                  {notesCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                  )}
                  <span className="truncate">
                    Заметки в отчёт ({completedExercises.length} упр. оценено)
                  </span>
                </span>
              </button>
            </div>
            {notesCollapsed && sessionNotes.trim() && (
              <span className="text-[10px] text-cyan-600 dark:text-cyan-400 shrink-0">есть</span>
            )}
          </div>
          {!notesCollapsed && (
            <textarea
              placeholder="Самочувствие клиента, акценты по тяге..."
              value={sessionNotes}
              onChange={(e) => setSessionNotes(e.target.value)}
              className="flex-1 min-h-[44px] w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 resize-none"
            />
          )}
        </div>
      );
    } else if (key === 'sensors') {
      cardInner = (
        <div
          ref={(el) => {
            cardRefs.current.sensors = el;
          }}
          className={`shrink-0 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 space-y-2 ${
            isBeingDragged ? 'opacity-50 ring-1 ring-cyan-500/60' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              {renderDragHandle(
                { kind: 'sidebar', key: 'sensors' },
                'Перетащить блок «Датчики»',
                'sensors'
              )}
              <button
                type="button"
                onClick={() => toggleBlockCollapsed('sensors')}
                className="flex items-center gap-1.5 text-left cursor-pointer group min-w-0"
                title={sensorsCollapsed ? 'Развернуть датчики' : 'Свернуть датчики'}
              >
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {sensorsCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                  )}
                  <span>Датчики</span>
                </span>
              </button>
            </div>
            <span className="text-[10px] font-mono text-slate-500 tabular-nums shrink-0">
              {connectedSensorsCount}/{equipment.length} подкл.
            </span>
          </div>

          {!sensorsCollapsed && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-1.5">
                {equipment.map((dev, idx) => {
                  const isBusy = sensorBusyId === dev.id;
                  const statusInfo = getHardwareConnectionStatus(dev, liveSensors);
                  const isStandby = statusInfo.state === 'standby';
                  const isReconnecting =
                    statusInfo.state === 'reconnecting' || statusInfo.state === 'connecting';
                  const isError = statusInfo.state === 'error';
                  const chMeta =
                    dev.type === 'esp32_limbs'
                      ? liveSensors.esp32
                      : dev.type === 'myoblue_emg'
                      ? liveSensors.myoblue
                      : dev.type === 'wahoo_tickr'
                      ? liveSensors.wahoo
                      : dev.type === 'xiaomi_scale'
                      ? liveSensors.scale
                      : liveSensors.bp;
                  const active = statusInfo.state === 'connected' || isStandby || isReconnecting;
                  const isReady = !active && !isError && Boolean(chMeta.ready);
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      disabled={isBusy}
                      title={
                        statusInfo.detail ||
                        (isReady
                          ? `Готов к работе (${chMeta.cachedDeviceName || dev.name}) — нажмите для подключения в 1 клик`
                          : dev.lastError || dev.lastReadingText)
                      }
                      onClick={() => toggleEquipmentConnect(dev)}
                      className={`text-left px-2 py-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-60 ${
                        idx === equipment.length - 1 && equipment.length % 2 === 1
                          ? 'col-span-2 sm:col-span-1 lg:col-span-2'
                          : ''
                      } ${
                        statusInfo.state === 'connected' || isStandby
                          ? 'border-emerald-500/60 bg-emerald-50/50 dark:bg-emerald-950/20'
                          : isReconnecting
                          ? 'border-sky-500/60 bg-sky-50/50 dark:bg-sky-950/25'
                          : isError
                          ? 'border-rose-500/60 bg-rose-50/40 dark:bg-rose-950/20'
                          : isReady
                          ? 'border-sky-500/60 bg-sky-50/40 dark:bg-sky-950/20 hover:border-cyan-500'
                          : 'border-dashed border-slate-300 dark:border-slate-700 hover:border-cyan-500/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0 text-slate-900 dark:text-slate-100">
                          <span
                            className={
                              statusInfo.state === 'connected' || isStandby
                                ? 'text-emerald-600 dark:text-emerald-400 shrink-0'
                                : isReconnecting
                                ? 'text-sky-600 dark:text-sky-400 shrink-0'
                                : isError
                                ? 'text-rose-600 dark:text-rose-400 shrink-0'
                                : isReady
                                ? 'text-sky-600 dark:text-sky-400 shrink-0'
                                : 'text-slate-400 shrink-0'
                            }
                          >
                            {isBusy || isReconnecting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isError ? (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            ) : (
                              deviceIcon(dev.type)
                            )}
                          </span>
                          <span className="text-[11px] font-semibold truncate">{dev.name}</span>
                        </div>
                        <span
                          className={`text-[10px] font-mono shrink-0 ${
                            statusInfo.state === 'connected'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isStandby
                              ? 'text-cyan-600 dark:text-cyan-400'
                              : isReconnecting
                              ? 'text-sky-600 dark:text-sky-400'
                              : isError
                              ? 'text-rose-600 dark:text-rose-400'
                              : isReady
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {statusInfo.state === 'connected'
                            ? '● Подкл.'
                            : isStandby
                            ? '● Ожид.'
                            : statusInfo.state === 'reconnecting'
                            ? 'Переподкл...'
                            : statusInfo.state === 'connecting'
                            ? 'Подкл...'
                            : isError
                            ? 'Ошибка'
                            : isReady
                            ? 'Готов'
                            : 'Откл.'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums gap-2">
                        {active ? (
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-0.5">
                              <BatteryCharging className="w-2.5 h-2.5" />
                              {dev.batteryPct ? `${dev.batteryPct}%` : '—'}
                            </span>
                            <span className="inline-flex items-center gap-0.5">
                              <Wifi className="w-2.5 h-2.5" />
                              {dev.connectionMode === 'native_bluetooth'
                                ? 'Штатн. BT'
                                : dev.connectionMode === 'web_serial'
                                ? 'USB'
                                : dev.connectionMode === 'websocket_bridge'
                                ? 'WS'
                                : 'BLE'}
                            </span>
                          </div>
                        ) : isReady ? (
                          <span className="text-[10px] truncate text-sky-700 dark:text-sky-300">
                            {chMeta.cachedDeviceName
                              ? `Готов (${chMeta.cachedDeviceName})`
                              : 'Готов к работе (1 клик)'}
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] truncate ${
                              isError || dev.lastError ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'
                            }`}
                          >
                            {statusInfo.detail || dev.lastError || 'Нажмите для реального BLE'}
                          </span>
                        )}
                        {dev.type === 'bp_b05' && active && (
                          <span className="text-[10px] font-mono text-cyan-700 dark:text-cyan-400 truncate">
                            {liveSensors.bp.sys && liveSensors.bp.dia
                              ? `${liveSensors.bp.sys}/${liveSensors.bp.dia}`
                              : liveSensors.bp.lastStatus || dev.lastReadingText}
                          </span>
                        )}
                        {dev.type === 'xiaomi_scale' && active && (
                          <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 truncate">
                            {liveSensors.scale.rawWeightKg !== null
                              ? `${liveSensors.scale.rawWeightKg.toFixed(1)} кг`
                              : liveSensors.scale.lastStatus || dev.lastReadingText}
                          </span>
                        )}
                        {dev.type === 'wahoo_tickr' && active && (
                          <span className="text-[10px] font-mono text-rose-600 dark:text-rose-400 truncate">
                            {liveSensors.wahoo.heartRateBpm > 0
                              ? `${liveSensors.wahoo.heartRateBpm} уд/мин`
                              : liveSensors.wahoo.sensorContact === false
                              ? 'нет контакта'
                              : 'поиск...'}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              {sensorStatusMsg && (
                <div className="px-2 py-1 rounded bg-slate-50 dark:bg-slate-800/70 text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
                  {sensorStatusMsg}
                </div>
              )}
            </>
          )}
        </div>
      );
    } else if (key === 'winchTarget') {
      cardInner = (
        <div
          ref={(el) => {
            cardRefs.current.winchTarget = el;
          }}
          className={`shrink-0 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 space-y-2 ${
            isBeingDragged ? 'opacity-50 ring-1 ring-cyan-500/60' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              {renderDragHandle(
                { kind: 'sidebar', key: 'winchTarget' },
                'Перетащить блок «Целевая тяга и ограничения»',
                'winchTarget'
              )}
              <button
                type="button"
                onClick={() => toggleBlockCollapsed('winchTarget')}
                className="flex items-center gap-1.5 text-left cursor-pointer group min-w-0"
                title={winchTargetCollapsed ? 'Развернуть «Целевая тяга»' : 'Свернуть «Целевая тяга»'}
              >
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-0">
                  {winchTargetCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                  )}
                  <span className="truncate">Целевая тяга и ограничения</span>
                </span>
              </button>
            </div>
            <span
              className={`text-[10px] font-mono font-semibold tabular-nums shrink-0 ${
                loadStatus === 'danger'
                  ? 'text-red-600 dark:text-red-400'
                  : loadStatus === 'warning'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-cyan-700 dark:text-cyan-300'
              }`}
            >
              {telemetry.totalWinchKg.toFixed(1)} / {safeTargetWinchKg} кг
            </span>
          </div>

          {!winchTargetCollapsed && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1 truncate">
                    Целевая тяга, кг
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={5000}
                    step={5}
                    value={targetWinchKg}
                    onChange={(e) =>
                      setTargetWinchKg(Math.max(10, Math.min(5000, Number(e.target.value) || 10)))
                    }
                    className="w-full px-2.5 py-1.5 text-sm font-mono font-semibold rounded-lg border border-cyan-500/70 dark:border-cyan-600 bg-white dark:bg-slate-950 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1 truncate">
                    Тензодатчики, кг
                  </label>
                  <div
                    className={`w-full px-2.5 py-1.5 text-sm font-mono font-semibold rounded-lg border bg-slate-50 dark:bg-slate-950/70 tabular-nums flex items-center justify-between ${
                      loadStatus === 'danger'
                        ? 'border-red-500 text-red-600 dark:text-red-400'
                        : loadStatus === 'warning'
                        ? 'border-amber-400 text-amber-600 dark:text-amber-400'
                        : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span>{telemetry.totalWinchKg.toFixed(1)}</span>
                    <span className="text-[10px] font-normal text-slate-400">
                      {esp32Connected ? 'LIVE' : 'нет сигнала'}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                  <span>Ползунок целевой тяги (порог предупреждения)</span>
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {targetWinchKg} кг
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Целевая тяга ползунок"
                  min={10}
                  max={sliderMaxKg}
                  step={5}
                  value={Math.min(sliderMaxKg, targetWinchKg)}
                  onChange={(e) => setTargetWinchKg(Number(e.target.value))}
                  className={`w-full cursor-pointer ${
                    loadStatus === 'danger'
                      ? 'accent-red-600'
                      : loadStatus === 'warning'
                      ? 'accent-amber-500'
                      : 'accent-cyan-600'
                  }`}
                />
              </div>

              <div className="space-y-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-slate-500 mr-0.5">Цель:</span>
                  {[60, 120, 300, 600, 1000, 1500, 2000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTargetWinchKg(preset)}
                      className={`px-1.5 py-0.5 rounded border font-mono cursor-pointer transition-colors ${
                        targetWinchKg === preset
                          ? 'border-cyan-600 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-1.5 text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    {!esp32Connected && <Unplug className="w-3 h-3 text-amber-500" />}
                    {esp32Connected
                      ? `Порог: жёлтый ≥ ${Math.round(effectiveMaxThresholdKg * 0.85)} кг · красный ≥ ${effectiveMaxThresholdKg} кг`
                      : 'Подключите тензодатчики конечностей (BLE / USB / Wi-Fi)'}
                  </span>
                </div>
              </div>

              {/* Exercise Restrictions & Safety Limit */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Ограничения при упражнениях</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-500">Макс. кг:</span>
                    <input
                      type="number"
                      min={10}
                      max={5000}
                      step={5}
                      placeholder="—"
                      value={exerciseMaxLimitKg}
                      onChange={(e) => setExerciseMaxLimitKg(e.target.value)}
                      title="Жёсткое ограничение тяги на текущее упражнение (кг)"
                      className={`w-16 px-1.5 py-0.5 text-[11px] font-mono rounded border bg-white dark:bg-slate-950 tabular-nums ${
                        limitExceeded
                          ? 'border-red-500 text-red-600 dark:text-red-400 font-bold'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                  </div>
                </div>

                {limitExceeded && (
                  <div className="px-2 py-1 rounded bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-[10px] font-semibold text-red-700 dark:text-red-300">
                    Внимание: превышено ограничение тяги ({parsedExerciseLimitKg} кг)!
                  </div>
                )}

                {bpElevated && (
                  <div className="px-2 py-1 rounded bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-[10px] font-medium text-red-700 dark:text-red-300">
                    Повышенное АД ({latestBpParsed?.sys}/{latestBpParsed?.dia}): снизьте интенсивность и длительность тяги.
                  </div>
                )}

                <div className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 space-y-1 text-[10px] text-slate-700 dark:text-slate-200 leading-snug">
                  <div>
                    <span className="font-semibold text-amber-800 dark:text-amber-300">По карте клиента:</span>{' '}
                    {activeClient?.contraindications?.trim() || 'особых ограничений не указано'}
                  </div>
                  {currentExercise?.safetyNotes && (
                    <div>
                      <span className="font-semibold text-amber-800 dark:text-amber-300">По упражнению:</span>{' '}
                      {currentExercise.safetyNotes}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      );
    } else if (key === 'winchControl') {
      cardInner = (
        <div
          ref={(el) => {
            cardRefs.current.winchControl = el;
          }}
          className={`shrink-0 rounded-2xl bg-gradient-to-br from-white/75 via-sky-50/40 to-cyan-50/30 dark:from-slate-900/70 dark:via-slate-900/50 dark:to-cyan-950/25 backdrop-blur-xl border border-white/75 dark:border-white/15 shadow-[0_8px_24px_-12px_rgba(14,116,144,0.22),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.12)] p-2.5 space-y-2 ${
            isBeingDragged ? 'opacity-50 ring-1 ring-cyan-500/60' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              {renderDragHandle(
                { kind: 'sidebar', key: 'winchControl' },
                'Перетащить блок «Лебёдка 220 В (ПЧ)»',
                'winchControl'
              )}
              <button
                type="button"
                onClick={() => toggleBlockCollapsed('winchControl')}
                className="flex items-center gap-1.5 text-left cursor-pointer group min-w-0"
                title={
                  winchControlCollapsed
                    ? 'Развернуть панель управления лебёдкой 220 В'
                    : 'Свернуть панель управления лебёдкой 220 В'
                }
              >
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 min-w-0">
                  {winchControlCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 shrink-0" />
                  )}
                  <Zap className="w-3 h-3 text-amber-500 shrink-0" />
                  <span className="truncate">Лебёдка 220 В (ПЧ)</span>
                </span>
              </button>
            </div>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[9px] font-semibold shrink-0 backdrop-blur-sm ${winchStatusMeta.cls}`}
            >
              {winchStatusMeta.label}
            </span>
          </div>

          {!winchControlCollapsed && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl border border-white/65 dark:border-white/12 bg-white/45 dark:bg-white/[0.04] backdrop-blur-md text-[10px]">
                <span className="text-slate-700 dark:text-slate-300 truncate">
                  Отсечка: <strong className="font-mono">{effectiveMaxThresholdKg} кг</strong>
                </span>
                <span
                  className={`font-mono shrink-0 ${
                    winchControllerConnected
                      ? liveSensors.winch.virtualMode
                        ? 'text-cyan-700 dark:text-cyan-300'
                        : 'text-emerald-700 dark:text-emerald-300'
                      : esp32Connected
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {winchControllerConnected
                    ? liveSensors.winch.virtualMode
                      ? 'Вирт. тест готов'
                      : 'Проводной USB готов'
                    : esp32Connected
                    ? 'ESP32 готов'
                    : 'Нет связи'}
                </span>
              </div>

              {/* Liquid Glass VFD Frequency & Speed Digital Readout */}
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-white/80 dark:border-white/15 bg-white/60 dark:bg-white/[0.06] backdrop-blur-md text-cyan-800 dark:text-cyan-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] font-mono tabular-nums">
                <span className="text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Частотник ПЧ
                </span>
                <span className="text-xs font-bold">
                  {winchSpeedPct}% · ~{(10 + winchSpeedPct * 0.4).toFixed(0)} Гц
                </span>
              </div>

              {/* Liquid Glass iPod-style VFD & Winch Wheel */}
              <div className="py-0.5 flex flex-col items-center">
                <IpodRotaryWheel
                  appearance="liquid_glass"
                  ariaLabel="Регулятор частотника лебёдки 220 В"
                  size={192}
                  stepAngleDeg={18}
                  progressPct={winchSpeedPct}
                  accentTone={
                    winchStatus === 'ESTOP'
                      ? 'rose'
                      : winchStatus === 'UP' || winchStatus === 'DOWN'
                      ? 'cyan'
                      : winchStatus === 'FAST_DOWN'
                      ? 'amber'
                      : 'emerald'
                  }
                  onStep={(steps) =>
                    setWinchSpeedPct((prev) => Math.max(10, Math.min(100, prev + steps * 5)))
                  }
                  ringHint="Кольцо ПЧ: 10–100% (шаг 5%)"
                  centerButton={{
                    label: 'Стоп',
                    subLabel: 'тормоз',
                    icon: <Square className="w-3.5 h-3.5 fill-current" />,
                    tone: 'neutral',
                    title: 'Остановить движение и зафиксировать электромагнитный тормоз',
                    onClick: () => {
                      setWinchAutoHold(false);
                      void dispatchWinchMove('STOP');
                    },
                  }}
                  topButton={{
                    label: 'Вверх',
                    icon: <ArrowUp className="w-4 h-4" />,
                    tone: 'primary',
                    active: winchStatus === 'UP',
                    disabled:
                      winchStatus === 'ESTOP' ||
                      (winchAutoLock && telemetry.totalWinchKg >= effectiveMaxThresholdKg),
                    title: 'Удерживайте для набора тяги (отпустите — автоматический тормоз)',
                    onHoldStart: () => void dispatchWinchMove('UP'),
                    onHoldEnd: () => {
                      void dispatchWinchMove('STOP');
                    },
                  }}
                  bottomButton={{
                    label: 'Вниз',
                    icon: <ArrowDown className="w-4 h-4" />,
                    tone: 'primary',
                    active: winchStatus === 'DOWN',
                    disabled: winchStatus === 'ESTOP',
                    title: 'Удерживайте для плавного стравливания троса',
                    onHoldStart: () => void dispatchWinchMove('DOWN'),
                    onHoldEnd: () => {
                      void dispatchWinchMove('STOP');
                    },
                  }}
                  leftButton={{
                    label: winchStatus === 'FAST_DOWN' ? 'Стоп' : 'Быстр.',
                    subLabel: 'спуск',
                    icon: <ChevronsDown className="w-3.5 h-3.5" />,
                    tone: 'orange',
                    active: winchStatus === 'FAST_DOWN',
                    disabled: winchStatus === 'ESTOP',
                    title:
                      winchStatus === 'FAST_DOWN'
                        ? 'Остановить быстрый спуск'
                        : 'Быстрый спуск троса',
                    onClick: () =>
                      winchStatus === 'FAST_DOWN'
                        ? void dispatchWinchMove('STOP')
                        : void dispatchWinchMove('FAST_DOWN'),
                  }}
                  rightButton={
                    winchStatus === 'ESTOP'
                      ? {
                          label: 'Сброс',
                          subLabel: 'аварии',
                          icon: <RotateCcw className="w-3.5 h-3.5" />,
                          tone: 'emerald',
                          active: true,
                          title: 'Сбросить аварию 220В',
                          onClick: () => void dispatchWinchMove('RESET_ESTOP'),
                        }
                      : {
                          label: 'СТОП',
                          subLabel: '220В',
                          icon: <ShieldAlert className="w-3.5 h-3.5" />,
                          tone: 'danger',
                          title: 'Аварийная остановка 220В (E-STOP)',
                          onClick: () => void dispatchWinchMove('ESTOP'),
                        }
                  }
                />
              </div>

              {/* Safety toggles tied to Target Weight */}
              <div className="space-y-1 text-[11px] pt-1.5 border-t border-white/60 dark:border-white/10">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-slate-700 dark:text-slate-200">
                    Автоблок при целевой тяге ({effectiveMaxThresholdKg} кг)
                  </span>
                  <input
                    type="checkbox"
                    checked={winchAutoLock}
                    onChange={(e) => setWinchAutoLock(e.target.checked)}
                    className="rounded border-slate-300 accent-cyan-600"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-slate-700 dark:text-slate-200">
                    Автокоррекция веса ({safeTargetWinchKg} ±2 кг)
                  </span>
                  <input
                    type="checkbox"
                    disabled={winchStatus === 'ESTOP'}
                    checked={winchAutoHold}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setWinchAutoHold(next);
                      void dispatchWinchMove(next ? 'HOLD' : 'STOP');
                    }}
                    className="rounded border-slate-300 accent-emerald-600"
                  />
                </label>
              </div>

              {winchLastCmdMsg && (
                <div className="px-2.5 py-1 rounded-xl border border-white/65 dark:border-white/12 bg-white/45 dark:bg-white/[0.04] backdrop-blur-md text-[10px] text-slate-700 dark:text-slate-300 leading-snug">
                  {winchLastCmdMsg}
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    const rMeta =
      key === 'client' || key === 'timer' || key === 'exercise' || key === 'notes'
        ? resizeHandleMeta[key]
        : null;

    return (
      <div
        key={key}
        {...dragProps}
        className={`flex flex-col ${isSingleExpanded ? 'lg:flex-1 min-h-0' : 'shrink-0'}`}
      >
        {showBefore && <div className="h-1 rounded-full bg-cyan-500 my-0.5 shrink-0" />}
        {cardInner}
        {showAfter && <div className="h-1 rounded-full bg-cyan-500 my-0.5 shrink-0" />}
        {rMeta && !collapsed ? (
          <div
            role="separator"
            aria-orientation="horizontal"
            title={rMeta.title}
            onPointerDown={(e) => startPanelResize(rMeta.mode, e)}
            onDoubleClick={() =>
              setLayoutPrefs((prev) => ({
                ...prev,
                [rMeta.prefKey]: DEFAULT_LAYOUT_PREFS[rMeta.prefKey],
              }))
            }
            className="hidden lg:flex h-2 shrink-0 cursor-row-resize items-center justify-center group select-none touch-none"
          >
            <div
              className={`h-0.5 w-12 rounded-full transition-colors ${
                activeResize === rMeta.mode
                  ? 'bg-cyan-500'
                  : 'bg-slate-300/70 dark:bg-slate-700/80 group-hover:bg-cyan-500/80'
              }`}
            />
          </div>
        ) : !isLastInCol ? (
          <div className="hidden lg:block h-1.5 shrink-0" />
        ) : null}
      </div>
    );
  };

  const renderSidebarColumn = (column: 'left' | 'right'): React.ReactNode => {
    const order = column === 'left' ? layoutPrefs.leftOrder : layoutPrefs.rightOrder;
    const expandedCountInCol = column === 'left' ? leftExpandedCount : rightExpandedCount;
    const widthCssVar = column === 'left' ? 'lg:w-[var(--ls-left-w)]' : 'lg:w-[var(--ls-right-w)]';
    const isZoneHovered = dragItem?.kind === 'zone' && zoneDropHint === column;
    const showEndDropZone =
      dragItem?.kind === 'sidebar' &&
      (order.length === 0 ||
        (sidebarDropHint?.column === column && sidebarDropHint.targetKey === '__end__'));

    return (
      <div
        key={`zone-${column}`}
        data-upper-zone={column}
        onDragOver={(e) => {
          if (dragItem?.kind === 'zone' && dragItem.key !== column) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (zoneDropHint !== column) setZoneDropHint(column);
            return;
          }
          if (dragItem?.kind === 'sidebar') {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (
              sidebarDropHint?.column !== column ||
              sidebarDropHint.targetKey !== '__end__'
            ) {
              setSidebarDropHint({ column, targetKey: '__end__', position: 'after' });
            }
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            if (zoneDropHint === column) setZoneDropHint(null);
            if (sidebarDropHint?.column === column && sidebarDropHint.targetKey === '__end__') {
              setSidebarDropHint(null);
            }
          }
        }}
        onDrop={(e) => {
          if (dragItem?.kind === 'zone' && dragItem.key !== column) {
            e.preventDefault();
            swapUpperZones(dragItem.key, column);
            setDragItem(null);
            setZoneDropHint(null);
            return;
          }
          if (dragItem?.kind === 'sidebar') {
            e.preventDefault();
            moveSidebarBlock(dragItem.key, column, '__end__', 'after');
            setDragItem(null);
            setSidebarDropHint(null);
          }
        }}
        className={`w-full ${
          order.length === 0 && dragItem?.kind !== 'sidebar'
            ? 'lg:w-[160px]'
            : expandedCountInCol === 0
            ? 'lg:w-[220px]'
            : widthCssVar
        } lg:shrink-0 flex flex-col gap-2 lg:gap-0 min-h-0 lg:overflow-y-auto pr-0.5 rounded-xl transition-shadow ${
          isZoneHovered ? 'ring-2 ring-cyan-500/80 bg-cyan-50/20 dark:bg-cyan-950/20' : ''
        }`}
      >
        {order.map((key, idx) =>
          renderSidebarCard(key, column, expandedCountInCol, idx === order.length - 1)
        )}
        {(order.length === 0 || showEndDropZone) && (
          <div
            data-sidebar-col-end={column}
            className={`mt-1 rounded-xl border-2 border-dashed px-3 py-4 text-center text-[11px] transition-colors ${
              showEndDropZone
                ? 'border-cyan-500 bg-cyan-50/40 dark:bg-cyan-950/30 text-cyan-700 dark:text-cyan-300 font-medium'
                : 'border-slate-300/70 dark:border-slate-700/70 text-slate-400'
            }`}
          >
            Перетащите блок сюда
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={rootContainerRef}
      style={sessionCssVars}
      className={`live-session-scalable lg:h-full flex flex-col gap-1.5 ${
        myobluePanelCollapsed ? 'lg:overflow-hidden' : 'lg:overflow-y-auto'
      }`}
    >
      <div
        className={`ls-scale-area ${
          myobluePanelCollapsed ? 'flex-1 min-h-0' : 'lg:min-h-full'
        } flex flex-col gap-2.5 lg:gap-0`}
      >
      {/* UPPER BAND: Draggable Columns & Blocks · Silhouette · Sensors & 220V Winch */}
      <div
        ref={upperBandRef}
        className={`flex-1 min-h-0 ${
          myobluePanelCollapsed ? '' : 'lg:min-h-[460px]'
        } flex flex-col lg:flex-row gap-2.5 lg:gap-0 items-stretch`}
      >
        {layoutPrefs.upperZones.map((zone, zoneIdx) => {
          const prevZone = zoneIdx > 0 ? layoutPrefs.upperZones[zoneIdx - 1] : null;
          let separatorNode: React.ReactNode = null;
          if (prevZone) {
            const resizeMode: 'left' | 'leftInv' | 'right' | 'rightInv' =
              prevZone === 'left'
                ? 'left'
                : zone === 'left'
                ? 'leftInv'
                : zone === 'right'
                ? 'right'
                : 'rightInv';
            const resetField: 'leftWidthPx' | 'rightWidthPx' =
              resizeMode === 'left' || resizeMode === 'leftInv'
                ? 'leftWidthPx'
                : 'rightWidthPx';
            const sepTitle =
              resetField === 'leftWidthPx'
                ? 'Потяните границу, чтобы изменить ширину колонки (двойной клик — сброс)'
                : 'Потяните границу, чтобы изменить ширину колонки (двойной клик — сброс)';
            separatorNode = (
              <div
                key={`sep-${prevZone}-${zone}`}
                role="separator"
                aria-orientation="vertical"
                title={sepTitle}
                onPointerDown={(e) => startPanelResize(resizeMode, e)}
                onDoubleClick={() =>
                  setLayoutPrefs((prev) => ({
                    ...prev,
                    [resetField]: DEFAULT_LAYOUT_PREFS[resetField],
                  }))
                }
                className="hidden lg:flex w-2.5 shrink-0 cursor-col-resize items-center justify-center group select-none touch-none"
              >
                <div
                  className={`w-1 h-14 rounded-full transition-colors ${
                    activeResize === resizeMode
                      ? 'bg-cyan-500'
                      : 'bg-slate-300/70 dark:bg-slate-700/80 group-hover:bg-cyan-500/80'
                  }`}
                />
              </div>
            );
          }

          if (zone === 'left' || zone === 'right') {
            return (
              <React.Fragment key={zone}>
                {separatorNode}
                {renderSidebarColumn(zone)}
              </React.Fragment>
            );
          }

          const isCenterHovered = dragItem?.kind === 'zone' && zoneDropHint === 'center';

          return (
            <React.Fragment key={zone}>
              {separatorNode}
              {/* CENTER UPPER STAGE: Anatomical Silhouette Centered in Upper Screen */}
              <div
                ref={(el) => {
                  cardRefs.current.silhouette = el;
                }}
                data-upper-zone="center"
                onDragOver={(e) => {
                  if (dragItem?.kind === 'zone' && dragItem.key !== 'center') {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (zoneDropHint !== 'center') setZoneDropHint('center');
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    if (zoneDropHint === 'center') setZoneDropHint(null);
                  }
                }}
                onDrop={(e) => {
                  if (dragItem?.kind === 'zone' && dragItem.key !== 'center') {
                    e.preventDefault();
                    swapUpperZones(dragItem.key, 'center');
                    setDragItem(null);
                    setZoneDropHint(null);
                  }
                }}
                className={`flex-1 min-w-0 lg:min-w-[260px] rounded-xl bg-white dark:bg-slate-900 border p-2.5 flex flex-col justify-between min-h-0 relative transition-shadow ${
                  isCenterHovered
                    ? 'border-cyan-500 ring-2 ring-cyan-500/60'
                    : 'border-slate-200 dark:border-slate-800'
                } ${dragItem?.kind === 'zone' && dragItem.key === 'center' ? 'opacity-60' : ''}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <div className="inline-flex items-center gap-1">
                      {renderDragHandle(
                        { kind: 'zone', key: 'center' },
                        'Перетащить панель силуэта влево, в центр или вправо',
                        'silhouette'
                      )}
                      <button
                        type="button"
                        onClick={() => toggleBlockCollapsed('silhouette')}
                        className="inline-flex items-center gap-1.5 text-left cursor-pointer group"
                        title={
                          silhouetteCollapsed
                            ? 'Развернуть силуэт нагрузки'
                            : 'Свернуть силуэт нагрузки'
                        }
                      >
                        {silhouetteCollapsed ? (
                          <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                        ) : (
                          <ChevronUp className="w-4 h-4 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                        )}
                        <h3 className="font-display text-sm sm:text-base font-semibold">
                          Тензодатчики конечностей
                        </h3>
                      </button>
                    </div>
              <span className="text-xs text-slate-500">
                Симметрия: <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">{symmetryPct}%</span>
              </span>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                Сессия: {formatTimer(sessionElapsedSec)}
              </span>
            </div>
            {!silhouetteCollapsed ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {isLayoutCustomized && (
                  <button
                    type="button"
                    onClick={resetBlockLayout}
                    title="Сбросить расположение и размеры всех блоков по умолчанию"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-cyan-500/50 bg-cyan-50/70 dark:bg-cyan-950/30 text-[11px] font-medium text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100/80 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Сброс блоков</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetSilhouetteMinMax}
                  title="Сбросить минимальные и максимальные показания датчиков на силуэте"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Сброс мин/макс</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHeartLocked((v) => !v)}
                  title={
                    heartLocked
                      ? 'Передвинуть сердечко на схеме'
                      : 'Зафиксировать позицию сердечка'
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    heartLocked
                      ? 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      : 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {heartLocked ? <Unlock className="w-3 h-3 text-rose-500" /> : <Lock className="w-3 h-3" />}
                  <span>{heartLocked ? 'Сердце' : 'Зафиксировать'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPinTuner((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Подровнять</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                  {telemetry.totalWinchKg.toFixed(1)} / {safeTargetWinchKg} кг ({loadPct}%)
                </span>
                {telemetry.heartRateBpm > 0 && (
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                    ♥ {telemetry.heartRateBpm} уд/м
                  </span>
                )}
              </div>
            )}
          </div>

          {!silhouetteCollapsed && showPinTuner && (
            <div className="lg:absolute lg:top-11 lg:right-3 lg:z-20 lg:w-76 my-2 lg:my-0 p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs space-y-2 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">Позиция меток (%) · сохраняется</span>
                <button
                  type="button"
                  onClick={() => setPins(DEFAULT_PINS)}
                  className="text-cyan-700 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  Сбросить
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['rh', 'lh', 'rf', 'lf', 'heart'] as const).map((k) => (
                  <div key={k} className="flex items-center gap-1">
                    <span className="font-mono w-14 text-slate-500 truncate">{PIN_LABELS[k]}</span>
                    <input
                      type="number"
                      min={3}
                      max={97}
                      value={pins[k].x}
                      onChange={(e) =>
                        setPins((p) => ({
                          ...p,
                          [k]: { ...p[k], x: Number(clampNum(e.target.value, 3, 97, p[k].x).toFixed(1)) },
                        }))
                      }
                      className="w-12 px-1 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono"
                    />
                    <input
                      type="number"
                      min={3}
                      max={97}
                      value={pins[k].y}
                      onChange={(e) =>
                        setPins((p) => ({
                          ...p,
                          [k]: { ...p[k], y: Number(clampNum(e.target.value, 3, 97, p[k].y).toFixed(1)) },
                        }))
                      }
                      className="w-12 px-1 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {!silhouetteCollapsed && (
            <>
              {/* Centered Anatomical Diagram Canvas (mirror-swapped limbs + Heart Pulse + Min/Max) */}
              <div className="flex-1 min-h-[260px] sm:min-h-[340px] lg:min-h-0 w-full flex items-center justify-center py-0.5 lg:[container-type:size]">
            <div
              ref={silhouetteBoxRef}
              className={`relative w-full aspect-[16/10] lg:w-[min(100cqw,calc(100cqh*1.6))] lg:h-[min(100cqh,calc(100cqw/1.6))] mx-auto rounded-lg overflow-hidden bg-white border transition-colors ${
                loadStatus === 'danger'
                  ? 'border-red-500 ring-2 ring-red-500/30'
                  : loadStatus === 'warning'
                  ? 'border-amber-400 ring-2 ring-amber-400/30'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <img
                src={silhouetteSrc}
                alt={
                  activeClient?.gender === 'female'
                    ? 'Женский силуэт распределения нагрузки по конечностям'
                    : 'Мужской силуэт распределения нагрузки по конечностям'
                }
                draggable={false}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain select-none pointer-events-none"
              />

              {/* Volumetric Beating Red Heart with Live BPM directly on the Silhouette (Draggable & Lockable) */}
              <div
                style={{ left: `${pins.heart.x}%`, top: `${pins.heart.y}%` }}
                onPointerDown={startHeartDrag}
                title={
                  heartLocked
                    ? 'Позиция зафиксирована. Нажмите иконку замка или «Переместить сердце», чтобы изменить.'
                    : 'Перетащите сердечко мышкой или трекпадом в нужное место и нажмите «Зафиксировать».'
                }
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 group rounded-xl transition-shadow ${
                  heartLocked
                    ? ''
                    : `ring-2 ring-dashed ring-rose-500 shadow-xl touch-none select-none ${
                        isDraggingHeart ? 'cursor-grabbing scale-[1.03]' : 'cursor-grab'
                      }`
                }`}
              >
                {!heartLocked && (
                  <div className="flex items-center justify-center gap-1 mb-0.5 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-semibold shadow whitespace-nowrap">
                    <Move className="w-2.5 h-2.5 shrink-0" />
                    <span>Перетащите</span>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setHeartLocked(true);
                      }}
                      className="ml-1 px-1.5 py-0.5 rounded bg-white text-rose-700 font-bold hover:bg-rose-50 cursor-pointer"
                    >
                      OK
                    </button>
                  </div>
                )}
                {heartLocked && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setHeartLocked(false)}
                    title="Переместить сердечко на другое место"
                    className="absolute -top-1.5 -right-1.5 z-30 w-5 h-5 rounded-full bg-slate-900/90 border border-rose-400/70 text-rose-300 flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shadow"
                  >
                    <Unlock className="w-2.5 h-2.5" />
                  </button>
                )}
                <VolumetricPulseHeart
                  bpm={telemetry.heartRateBpm}
                  connected={wahooConnected}
                  sensorContact={liveSensors.wahoo.sensorContact}
                  overlay
                  minBpm={
                    activeSilhouetteAcc.hasHr && Number.isFinite(activeSilhouetteAcc.minHr)
                      ? Math.round(activeSilhouetteAcc.minHr)
                      : undefined
                  }
                  maxBpm={
                    activeSilhouetteAcc.hasHr && activeSilhouetteAcc.maxHr > 0
                      ? Math.round(activeSilhouetteAcc.maxHr)
                      : undefined
                  }
                  exerciseMinBpm={
                    exAccRef.current.hasHr && Number.isFinite(exAccRef.current.minHr)
                      ? Math.round(exAccRef.current.minHr)
                      : undefined
                  }
                  exerciseMaxBpm={
                    exAccRef.current.hasHr && exAccRef.current.maxHr > 0
                      ? Math.round(exAccRef.current.maxHr)
                      : undefined
                  }
                />
              </div>

              {/* Right Hand (Client's right side -> Left side of image) */}
              <div
                style={{ left: `${pins.rh.x}%`, top: `${pins.rh.y}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-lg border shadow-md text-center transition-colors ${
                  loadStatus === 'danger'
                    ? 'bg-red-950/95 text-white border-red-500'
                    : loadStatus === 'warning'
                    ? 'bg-amber-950/95 text-white border-amber-400'
                    : 'bg-slate-900/90 text-white border-cyan-500/70'
                }`}
              >
                <div className="text-[10px] text-slate-200 leading-none whitespace-nowrap">Прав. рука</div>
                <div
                  className={`font-mono text-xs sm:text-sm font-bold tabular-nums mt-0.5 whitespace-nowrap ${
                    loadStatus === 'danger'
                      ? 'text-red-300'
                      : loadStatus === 'warning'
                      ? 'text-amber-300'
                      : 'text-cyan-300'
                  }`}
                >
                  {telemetry.rightHandKg.toFixed(1)} кг
                </div>
                <div className="text-[9px] font-mono text-slate-300 tabular-nums mt-0.5 whitespace-nowrap">
                  {activeSilhouetteAcc.hasLoad && Number.isFinite(activeSilhouetteAcc.minLimbLoads.rh)
                    ? `мин ${activeSilhouetteAcc.minLimbLoads.rh.toFixed(1)} · макс ${activeSilhouetteAcc.maxLimbLoads.rh.toFixed(1)}`
                    : 'мин — · макс —'}
                </div>
              </div>

              {/* Left Hand (Client's left side -> Right side of image) */}
              <div
                style={{ left: `${pins.lh.x}%`, top: `${pins.lh.y}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-lg border shadow-md text-center transition-colors ${
                  loadStatus === 'danger'
                    ? 'bg-red-950/95 text-white border-red-500'
                    : loadStatus === 'warning'
                    ? 'bg-amber-950/95 text-white border-amber-400'
                    : 'bg-slate-900/90 text-white border-cyan-500/70'
                }`}
              >
                <div className="text-[10px] text-slate-200 leading-none whitespace-nowrap">Лев. рука</div>
                <div
                  className={`font-mono text-xs sm:text-sm font-bold tabular-nums mt-0.5 whitespace-nowrap ${
                    loadStatus === 'danger'
                      ? 'text-red-300'
                      : loadStatus === 'warning'
                      ? 'text-amber-300'
                      : 'text-cyan-300'
                  }`}
                >
                  {telemetry.leftHandKg.toFixed(1)} кг
                </div>
                <div className="text-[9px] font-mono text-slate-300 tabular-nums mt-0.5 whitespace-nowrap">
                  {activeSilhouetteAcc.hasLoad && Number.isFinite(activeSilhouetteAcc.minLimbLoads.lh)
                    ? `мин ${activeSilhouetteAcc.minLimbLoads.lh.toFixed(1)} · макс ${activeSilhouetteAcc.maxLimbLoads.lh.toFixed(1)}`
                    : 'мин — · макс —'}
                </div>
              </div>

              {/* Right Foot (Client's right side -> Left side of image) */}
              <div
                style={{ left: `${pins.rf.x}%`, top: `${pins.rf.y}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-lg border shadow-md text-center transition-colors ${
                  loadStatus === 'danger'
                    ? 'bg-red-950/95 text-white border-red-500'
                    : loadStatus === 'warning'
                    ? 'bg-amber-950/95 text-white border-amber-400'
                    : 'bg-slate-900/90 text-white border-emerald-500/70'
                }`}
              >
                <div className="text-[10px] text-slate-200 leading-none whitespace-nowrap">Прав. нога</div>
                <div
                  className={`font-mono text-xs sm:text-sm font-bold tabular-nums mt-0.5 whitespace-nowrap ${
                    loadStatus === 'danger'
                      ? 'text-red-300'
                      : loadStatus === 'warning'
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {telemetry.rightFootKg.toFixed(1)} кг
                </div>
                <div className="text-[9px] font-mono text-slate-300 tabular-nums mt-0.5 whitespace-nowrap">
                  {activeSilhouetteAcc.hasLoad && Number.isFinite(activeSilhouetteAcc.minLimbLoads.rf)
                    ? `мин ${activeSilhouetteAcc.minLimbLoads.rf.toFixed(1)} · макс ${activeSilhouetteAcc.maxLimbLoads.rf.toFixed(1)}`
                    : 'мин — · макс —'}
                </div>
              </div>

              {/* Left Foot (Client's left side -> Right side of image) */}
              <div
                style={{ left: `${pins.lf.x}%`, top: `${pins.lf.y}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-lg border shadow-md text-center transition-colors ${
                  loadStatus === 'danger'
                    ? 'bg-red-950/95 text-white border-red-500'
                    : loadStatus === 'warning'
                    ? 'bg-amber-950/95 text-white border-amber-400'
                    : 'bg-slate-900/90 text-white border-emerald-500/70'
                }`}
              >
                <div className="text-[10px] text-slate-200 leading-none whitespace-nowrap">Лев. нога</div>
                <div
                  className={`font-mono text-xs sm:text-sm font-bold tabular-nums mt-0.5 whitespace-nowrap ${
                    loadStatus === 'danger'
                      ? 'text-red-300'
                      : loadStatus === 'warning'
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {telemetry.leftFootKg.toFixed(1)} кг
                </div>
                <div className="text-[9px] font-mono text-slate-300 tabular-nums mt-0.5 whitespace-nowrap">
                  {activeSilhouetteAcc.hasLoad && Number.isFinite(activeSilhouetteAcc.minLimbLoads.lf)
                    ? `мин ${activeSilhouetteAcc.minLimbLoads.lf.toFixed(1)} · макс ${activeSilhouetteAcc.maxLimbLoads.lf.toFixed(1)}`
                    : 'мин — · макс —'}
                </div>
              </div>
            </div>
          </div>

          {/* Total Winch Readout Centered Below Silhouette */}
          <div
            className={`shrink-0 mt-1 p-2.5 rounded-lg border transition-colors ${
              loadStatus === 'danger'
                ? 'bg-red-50 dark:bg-red-950/40 border-red-500 text-red-900 dark:text-red-100'
                : loadStatus === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 text-amber-950 dark:text-amber-100'
                : 'bg-slate-950 text-white border-slate-800'
            }`}
          >
            <div className="flex flex-col items-center justify-center text-center gap-1">
              <div className="flex flex-wrap items-baseline justify-center gap-x-2.5 gap-y-0.5">
                <span
                  className={`text-[10px] uppercase tracking-wider font-medium ${
                    loadStatus === 'danger'
                      ? 'text-red-700 dark:text-red-300'
                      : loadStatus === 'warning'
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-slate-400'
                  }`}
                >
                  Общий вес на лебёдке
                </span>
                <span
                  className={`font-mono text-xl sm:text-2xl font-bold tabular-nums ${
                    loadStatus === 'danger'
                      ? 'text-red-600 dark:text-red-400'
                      : loadStatus === 'warning'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-white'
                  }`}
                >
                  {telemetry.totalWinchKg.toFixed(1)} кг
                </span>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    loadStatus === 'normal' ? 'text-cyan-400' : 'opacity-85'
                  }`}
                >
                  / {safeTargetWinchKg} кг ({loadPct}%)
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 text-[10px] font-mono tabular-nums opacity-85">
                <span>
                  {activeSilhouetteAcc.hasLoad && Number.isFinite(activeSilhouetteAcc.minWinchKg)
                    ? `Мин: ${activeSilhouetteAcc.minWinchKg.toFixed(1)} кг · Макс: ${activeSilhouetteAcc.maxWinchKg.toFixed(1)} кг`
                    : 'Мин: — · Макс: —'}
                </span>
                {loadStatus !== 'normal' && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-sans text-[11px] font-semibold ${
                      loadStatus === 'danger'
                        ? 'bg-red-600 text-white'
                        : 'bg-amber-400 text-slate-950'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>
                      {limitExceeded
                        ? `Достигнут лимит (${parsedExerciseLimitKg} кг)!`
                        : loadStatus === 'danger'
                        ? 'Целевая тяга достигнута!'
                        : 'Приближение к целевой тяге'}
                    </span>
                  </span>
                )}
              </div>
            </div>

            <div className="mt-1.5 h-1.5 w-full rounded-full bg-black/15 dark:bg-white/10 overflow-hidden">
              <div
                style={{ width: `${Math.min(100, Math.max(0, loadPct))}%` }}
                className={`h-full transition-all duration-300 ${
                  loadStatus === 'danger'
                    ? 'bg-red-600'
                    : loadStatus === 'warning'
                    ? 'bg-amber-400'
                    : 'bg-cyan-500'
                }`}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </React.Fragment>
    );
  })}
      </div>

      {/* HORIZONTAL RESIZE HANDLE: Upper Band <-> Lower Band */}
      {!bothLowerCollapsed ? (
        <div
          role="separator"
          aria-orientation="horizontal"
          title="Потяните границу вверх или вниз, чтобы изменить высоту нижней панели (двойной клик — сброс)"
          onPointerDown={(e) => startPanelResize('lower', e)}
          onDoubleClick={() =>
            setLayoutPrefs((prev) => ({ ...prev, lowerHeightPx: DEFAULT_LAYOUT_PREFS.lowerHeightPx }))
          }
          className="hidden lg:flex h-2.5 shrink-0 cursor-row-resize items-center justify-center group select-none touch-none"
        >
          <div
            className={`h-1 w-20 rounded-full transition-colors ${
              activeResize === 'lower'
                ? 'bg-cyan-500'
                : 'bg-slate-300/70 dark:bg-slate-700/80 group-hover:bg-cyan-500/80'
            }`}
          />
        </div>
      ) : (
        <div className="hidden lg:block h-1.5 shrink-0" />
      )}

      {/* LOWER BAND: Draggable & Collapsible Real-Time Chart + Pre/Post Measurements */}
      <div
        ref={lowerBandRef}
        className={`shrink-0 ${
          bothLowerCollapsed ? 'lg:h-auto' : 'lg:h-[var(--ls-lower-h)]'
        } flex flex-col lg:flex-row gap-2.5 lg:gap-0 items-stretch min-h-0`}
      >
        {layoutPrefs.lowerOrder.map((lowerKey, slotIdx) => {
          const isChart = lowerKey === 'chart';
          const thisCollapsed = isChart ? chartCollapsed : measurementsCollapsed;
          const otherCollapsed = isChart ? measurementsCollapsed : chartCollapsed;
          const widthClass = thisCollapsed
            ? otherCollapsed
              ? 'w-full lg:flex-1'
              : 'w-full lg:w-[230px] lg:shrink-0'
            : otherCollapsed
            ? 'w-full lg:flex-1'
            : slotIdx === 0
            ? 'w-full lg:w-[var(--ls-bottom-left-w)] lg:shrink-0'
            : 'flex-1 min-w-0';

          const isDropHover = dragItem?.kind === 'lower' && lowerDropHint === lowerKey;
          const isBeingDragged = dragItem?.kind === 'lower' && dragItem.key === lowerKey;

          const lowerDragProps = {
            'data-lower-card': lowerKey,
            onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
              if (dragItem?.kind !== 'lower' || dragItem.key === lowerKey) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (lowerDropHint !== lowerKey) setLowerDropHint(lowerKey);
            },
            onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                if (lowerDropHint === lowerKey) setLowerDropHint(null);
              }
            },
            onDrop: (e: React.DragEvent<HTMLDivElement>) => {
              if (dragItem?.kind !== 'lower' || dragItem.key === lowerKey) return;
              e.preventDefault();
              swapLowerBlocks(dragItem.key, lowerKey);
              setDragItem(null);
              setLowerDropHint(null);
            },
          };

          const separatorNode =
            slotIdx === 1 ? (
              !chartCollapsed && !measurementsCollapsed ? (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  title="Потяните границу, чтобы изменить соотношение ширины левого и правого нижних блоков (двойной клик — сброс)"
                  onPointerDown={(e) => startPanelResize('bottomSplit', e)}
                  onDoubleClick={() =>
                    setLayoutPrefs((prev) => ({
                      ...prev,
                      bottomLeftPct: DEFAULT_LAYOUT_PREFS.bottomLeftPct,
                    }))
                  }
                  className="hidden lg:flex w-2.5 shrink-0 cursor-col-resize items-center justify-center group select-none touch-none"
                >
                  <div
                    className={`w-1 h-14 rounded-full transition-colors ${
                      activeResize === 'bottomSplit'
                        ? 'bg-cyan-500'
                        : 'bg-slate-300/70 dark:bg-slate-700/80 group-hover:bg-cyan-500/80'
                    }`}
                  />
                </div>
              ) : (
                <div className="hidden lg:block w-2 shrink-0" />
              )
            ) : null;

          if (isChart) {
            return (
              <React.Fragment key="chart">
                {separatorNode}
                <div
                  ref={(el) => {
                    cardRefs.current.chart = el;
                  }}
                  {...lowerDragProps}
                  className={`${widthClass} min-w-0 min-h-0 rounded-xl bg-white dark:bg-slate-900 border p-2.5 sm:p-3 flex flex-col justify-between gap-2 overflow-y-auto transition-shadow ${
                    isDropHover
                      ? 'border-cyan-500 ring-2 ring-cyan-500/70'
                      : 'border-slate-200 dark:border-slate-800'
                  } ${isBeingDragged ? 'opacity-50' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                      <div className="inline-flex items-center gap-1 min-w-0">
                        {renderDragHandle(
                          { kind: 'lower', key: 'chart' },
                          'Перетащить блок графика (поменять местами с замерами)',
                          'chart'
                        )}
                        <button
                          type="button"
                          onClick={() => toggleBlockCollapsed('chart')}
                          className="inline-flex items-center gap-1.5 text-left cursor-pointer group min-w-0"
                          title={chartCollapsed ? 'Развернуть график' : 'Свернуть график'}
                        >
                          {chartCollapsed ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                          ) : (
                            <ChevronUp className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                          )}
                          <h3 className="font-display text-xs sm:text-sm font-semibold truncate">
                            {chartCollapsed ? 'График' : 'График тяги и пульса'}
                          </h3>
                        </button>
                      </div>
                      <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Тяга {minWinchKg.toFixed(1)}–{peakWinchKg.toFixed(1)} кг
                        {(activeSilhouetteAcc.hasHr || exAccRef.current.hasHr || telemetry.heartRateBpm > 0) && (
                          <>
                            {' '}
                            · <span className="text-rose-600 dark:text-rose-400 font-semibold">Пульс</span>{' '}
                            {telemetry.heartRateBpm > 0 ? `${Math.round(telemetry.heartRateBpm)} · ` : ''}
                            {exAccRef.current.hasHr && Number.isFinite(exAccRef.current.minHr)
                              ? `Упр ${Math.round(exAccRef.current.minHr)}–${Math.round(exAccRef.current.maxHr)}`
                              : ''}
                            {exAccRef.current.hasHr && activeSilhouetteAcc.hasHr ? ' / ' : ''}
                            {activeSilhouetteAcc.hasHr && Number.isFinite(activeSilhouetteAcc.minHr)
                              ? `Сез ${Math.round(activeSilhouetteAcc.minHr)}–${Math.round(activeSilhouetteAcc.maxHr)}`
                              : ''}
                          </>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {lastSavedReport && (
                        <button
                          type="button"
                          onClick={() => setShowSavedReportModal(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600 text-white text-xs font-medium hover:bg-cyan-500 cursor-pointer whitespace-nowrap"
                        >
                          <span>Отчёт</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleExportPdf}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        <FileDown className="w-3.5 h-3.5 text-cyan-600" />
                        <span>{chartCollapsed ? 'PDF' : 'Экспорт PDF'}</span>
                      </button>
                    </div>
                  </div>

                  {!chartCollapsed && (
                    <>
                      <div className="w-full flex-1 min-h-[86px] rounded-lg bg-slate-950 p-2 border border-slate-800">
                        <svg viewBox="0 0 640 150" preserveAspectRatio="none" className="w-full h-full overflow-visible">
                          <line x1="0" y1="37" x2="640" y2="37" stroke="#1e293b" strokeWidth="1" />
                          <line x1="0" y1="75" x2="640" y2="75" stroke="#1e293b" strokeWidth="1" />
                          <line x1="0" y1="112" x2="640" y2="112" stroke="#1e293b" strokeWidth="1" />
                          <line
                            x1="0"
                            y1={chartPoints.targetY}
                            x2="640"
                            y2={chartPoints.targetY}
                            stroke="#f59e0b"
                            strokeWidth="1.2"
                            strokeDasharray="6 4"
                          />
                          <polyline
                            fill="none"
                            stroke={
                              loadStatus === 'danger'
                                ? '#ef4444'
                                : loadStatus === 'warning'
                                ? '#f59e0b'
                                : '#06b6d4'
                            }
                            strokeWidth="2.4"
                            points={chartPoints.winchPath}
                          />
                          {chartPoints.hrPath && (
                            <polyline
                              fill="none"
                              stroke="#f43f5e"
                              strokeWidth="1.8"
                              points={chartPoints.hrPath}
                            />
                          )}
                        </svg>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className={`w-3 h-0.5 inline-block ${
                              loadStatus === 'danger'
                                ? 'bg-red-500'
                                : loadStatus === 'warning'
                                ? 'bg-amber-500'
                                : 'bg-cyan-500'
                            }`}
                          />
                          Тяга лебёдки (кг)
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-3 h-0.5 border-t border-dashed border-amber-500 inline-block" /> Порог ({safeTargetWinchKg} кг)
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-3 h-0.5 bg-rose-500 inline-block" /> Пульс (уд/мин)
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </React.Fragment>
            );
          }

          return (
            <React.Fragment key="measurements">
              {separatorNode}
              <div
                ref={(el) => {
                  cardRefs.current.measurements = el;
                }}
                {...lowerDragProps}
                className={`${widthClass} min-h-0 rounded-xl bg-white dark:bg-slate-900 border p-2.5 sm:p-3 flex flex-col justify-between gap-1.5 overflow-y-auto transition-shadow ${
                  isDropHover
                    ? 'border-cyan-500 ring-2 ring-cyan-500/70'
                    : 'border-slate-200 dark:border-slate-800'
                } ${isBeingDragged ? 'opacity-50' : ''}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {renderDragHandle(
                      { kind: 'lower', key: 'measurements' },
                      'Перетащить блок замеров (поменять местами с графиком)',
                      'measurements'
                    )}
                    <button
                      type="button"
                      onClick={() => toggleBlockCollapsed('measurements')}
                      className="inline-flex items-center gap-1.5 text-left cursor-pointer group min-w-0"
                      title={measurementsCollapsed ? 'Развернуть блок замеров' : 'Свернуть блок замеров'}
                    >
                      {measurementsCollapsed ? (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-500 shrink-0" />
                      )}
                      <h3 className="font-display text-xs sm:text-sm font-semibold truncate">
                        {measurementsCollapsed
                          ? 'Замеры'
                          : 'Замеры (Рост / Вес / Тонометр / Осанка)'}
                      </h3>
                    </button>
                    {!measurementsCollapsed && (
                      <button
                        type="button"
                        onClick={handleFillBaselineFromCard}
                        title="Подставить рост, вес и оценку осанки из карты клиента (АД всегда замеряется заново)"
                        className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        Из карты
                      </button>
                    )}
                  </div>
                  {measurementsCollapsed ? (
                    <span className="text-[10px] font-mono text-slate-500 truncate">
                      {bpBefore || bpAfter ? `АД ${bpAfter || bpBefore}` : 'нет замеров'}
                    </span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {equipment.some((e) => e.type === 'bp_b05') && (
                        <button
                          type="button"
                          disabled={bpMeasuringPhase !== null}
                          onClick={() => {
                            const b05 = equipment.find((e) => e.type === 'bp_b05');
                            if (b05) setNativePickerTarget({ device: b05, bpPhase: 'before' });
                          }}
                          title="Замер АД через штатный Bluetooth ПК или смартфона Android"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:opacity-85 cursor-pointer whitespace-nowrap disabled:opacity-60"
                        >
                          <Bluetooth className="w-3 h-3 text-emerald-600" />
                          <span>Штатн. BT</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={bpMeasuringPhase !== null}
                        onClick={() => handleMeasureBpBle('before')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-cyan-600/70 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300 text-[11px] font-medium hover:bg-cyan-100/70 dark:hover:bg-cyan-900/50 cursor-pointer whitespace-nowrap disabled:opacity-60"
                      >
                        {bpMeasuringPhase === 'before' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Bluetooth className="w-3 h-3" />
                        )}
                        <span>{bpMeasuringPhase === 'before' ? 'Замер...' : 'BLE АД до'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={bpMeasuringPhase !== null}
                        onClick={() => handleMeasureBpBle('after')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-600/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-[11px] font-medium hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 cursor-pointer whitespace-nowrap disabled:opacity-60"
                      >
                        {bpMeasuringPhase === 'after' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Bluetooth className="w-3 h-3" />
                        )}
                        <span>{bpMeasuringPhase === 'after' ? 'Замер...' : 'BLE АД после'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {!measurementsCollapsed && (
                  <>
                    {/* Live BLE Cuff & Scale Quick-Apply Strip */}
                    {(bpMeasuringPhase || bpBleStatus || bpElevated || (bpBeforeParsed && bpAfterParsed) || liveSensors.scale.rawWeightKg !== null) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 text-[11px]">
                        {bpMeasuringPhase ? (
                          <span className="inline-flex items-center gap-1.5 text-cyan-700 dark:text-cyan-300 font-medium">
                            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                            <span>
                              {bpBleStatus?.progressMsg ||
                                `Тонометр (0x1810): накачка манжеты (${bpMeasuringPhase === 'before' ? 'до' : 'после'})...`}
                            </span>
                          </span>
                        ) : bpBleStatus?.error ? (
                          <div className="flex items-center justify-between w-full gap-2">
                            <span className="text-amber-700 dark:text-amber-300 truncate" title={bpBleStatus.error}>
                              {bpBleStatus.error}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={bpMeasuringPhase !== null}
                                onClick={() => {
                                  const b05 = equipment.find((e) => e.type === 'bp_b05');
                                  if (b05) setNativePickerTarget({ device: b05, bpPhase: bpBleStatus.phase });
                                }}
                                className="px-2 py-0.5 rounded border border-emerald-500/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium cursor-pointer whitespace-nowrap"
                              >
                                Штатный BT
                              </button>
                              <button
                                type="button"
                                disabled={bpMeasuringPhase !== null}
                                onClick={() => handleMeasureBpBle(bpBleStatus.phase, true)}
                                className="px-2 py-0.5 rounded border border-cyan-500/70 text-cyan-700 dark:text-cyan-300 text-[10px] font-medium cursor-pointer whitespace-nowrap"
                              >
                                Все BLE
                              </button>
                              <button
                                type="button"
                                onClick={() => setBpBleStatus(null)}
                                className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-medium cursor-pointer whitespace-nowrap"
                              >
                                Скрыть
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between w-full gap-2">
                            <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums truncate">
                              {bpBleStatus?.sys
                                ? `Тонометр (${bpBleStatus.phase === 'before' ? 'До' : 'После'}): ${bpBleStatus.sys}/${bpBleStatus.dia} · Пульс ${bpBleStatus.pulse} · MAP ${bpBleStatus.map}`
                                : bpBeforeParsed && bpAfterParsed
                                ? 'АД до/после зафиксировано'
                                : 'Готово к синхронизации'}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              {liveSensors.scale.rawWeightKg !== null && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300/70 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 font-mono text-[10px]">
                                  <Scale className="w-3 h-3 shrink-0" />
                                  <span>{liveSensors.scale.rawWeightKg.toFixed(1)} кг</span>
                                  <button
                                    type="button"
                                    onClick={() => setWeightBeforeKg(liveSensors.scale.rawWeightKg!.toFixed(1))}
                                    className="px-1 rounded bg-white/80 dark:bg-slate-900 border border-emerald-400/60 hover:opacity-80 cursor-pointer"
                                  >
                                    До
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setWeightAfterKg(liveSensors.scale.rawWeightKg!.toFixed(1))}
                                    className="px-1 rounded bg-white/80 dark:bg-slate-900 border border-emerald-400/60 hover:opacity-80 cursor-pointer"
                                  >
                                    После
                                  </button>
                                </span>
                              )}
                              {bpBeforeParsed && bpAfterParsed && (
                                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  Δ {bpAfterParsed.sys - bpBeforeParsed.sys >= 0 ? '+' : ''}
                                  {bpAfterParsed.sys - bpBeforeParsed.sys}/
                                  {bpAfterParsed.dia - bpBeforeParsed.dia >= 0 ? '+' : ''}
                                  {bpAfterParsed.dia - bpBeforeParsed.dia}
                                </span>
                              )}
                              {bpElevated && (
                                <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  <span>Повышенное АД</span>
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5 truncate">
                          {activeClient && activeClient.anthropometry.length === 0
                            ? 'Первое посещение (см)'
                            : 'Последующие замеры (до, см)'}
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          placeholder={
                            activeClient && activeClient.anthropometry.length === 0
                              ? 'Первое посещение'
                              : 'Замер до'
                          }
                          value={heightBeforeCm}
                          onChange={(e) => setHeightBeforeCm(e.target.value)}
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5 truncate">
                          Последующие (после)
                          {Number(heightBeforeCm) > 0 && Number(heightAfterCm) > 0 && (
                            <span className="ml-1 font-mono text-emerald-600 dark:text-emerald-400">
                              ({Number(heightAfterCm) - Number(heightBeforeCm) >= 0 ? '+' : ''}
                              {(Number(heightAfterCm) - Number(heightBeforeCm)).toFixed(1)})
                            </span>
                          )}
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          placeholder="Замер после"
                          value={heightAfterCm}
                          onChange={(e) => setHeightAfterCm(e.target.value)}
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5 truncate">
                          Вес до (кг)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          placeholder="Замер"
                          value={weightBeforeKg}
                          onChange={(e) => setWeightBeforeKg(e.target.value)}
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5 truncate">
                          Вес после
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          placeholder="После"
                          value={weightAfterKg}
                          onChange={(e) => setWeightAfterKg(e.target.value)}
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5 truncate">
                          АД до (тоном.)
                        </label>
                        <input
                          type="text"
                          placeholder="Замерить"
                          value={bpBefore}
                          onChange={(e) => setBpBefore(e.target.value)}
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5 truncate">
                          АД после
                        </label>
                        <input
                          type="text"
                          placeholder="После"
                          value={bpAfter}
                          onChange={(e) => setBpAfter(e.target.value)}
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        placeholder="Осанка до тренировки (наклон головы/плеч/таза)..."
                        value={postureBeforeSummary}
                        onChange={(e) => setPostureBeforeSummary(e.target.value)}
                        className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder="Осанка после тренировки..."
                        value={postureAfterSummary}
                        onChange={(e) => setPostureAfterSummary(e.target.value)}
                        className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {/* Collapsible Developer MYOblue-GUI Control Panel */}
      <div className="shrink-0 mt-1.5">
        <MyoBlueControlPanel
          device={equipment.find((d) => d.type === 'myoblue_emg')}
          onDeviceUpdated={onDeviceUpdated}
          collapsed={myobluePanelCollapsed}
          onToggleCollapse={() => toggleBlockCollapsed('myobluePanel')}
          compact
        />
      </div>
      </div>

      {/* Exercise Rating & Trainer Notes Modal */}
      {pendingFeedback && activeClient && (
        <ExerciseFeedbackModal
          stats={pendingFeedback.stats}
          clientName={activeClient.name}
          onSave={handleSaveExerciseFeedback}
          onCancel={() => setPendingFeedback(null)}
        />
      )}

      {/* Full Session Report Modal after finishing */}
      {showSavedReportModal && lastSavedReport && (
        <SessionReportModal
          session={lastSavedReport}
          studio={studios.find((s) => s.id === lastSavedReport.studioId) || studios[0]}
          onClose={() => setShowSavedReportModal(false)}
        />
      )}

      {/* Payment Modal on Finish Workout */}
      {showPaymentModal && activeClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-cyan-600" />
                <h3 className="font-display text-lg font-semibold">Завершение и оплата тренировки</h3>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {formatTimer(Math.max(60, sessionElapsedSec))}
              </span>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="font-semibold text-sm">{activeClient.name}</div>
              <div className="text-slate-500">
                Тяга: {minWinchKg.toFixed(1)}–{peakWinchKg.toFixed(1)} кг · Симметрия: {symmetryPct}% · Упражнений: {completedExercises.length}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Способ расчёта
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['paid_card', 'Банковская карта'],
                    ['paid_cash', 'Наличные'],
                    ['paid_subscription', 'Списать с абонемента'],
                    ['paid_certificate', 'Сертификат'],
                  ] as const
                ).map(([method, label]) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`p-2.5 text-left rounded-lg border text-xs font-medium cursor-pointer ${
                      paymentMethod === method
                        ? 'border-cyan-600 bg-cyan-50/70 dark:bg-cyan-950/30 text-cyan-800 dark:text-cyan-300'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {(paymentMethod === 'paid_subscription' || paymentMethod === 'paid_certificate') && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Активные абонементы / сертификаты клиента
                </label>
                {clientSubs.length > 0 ? (
                  <select
                    value={selectedSubId}
                    onChange={(e) => setSelectedSubId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {clientSubs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.planName} ({s.code}) — осталось {s.remainingSessions} из {s.totalSessions}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="text-xs text-amber-600">
                    У клиента нет активных абонементов или сертификатов. Выберите оплату картой или наличными.
                  </div>
                )}
              </div>
            )}

            {(paymentMethod === 'paid_card' || paymentMethod === 'paid_cash') && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Базовая стоимость (₽)
                  </label>
                  <input
                    type="number"
                    value={baseAmountRub}
                    onChange={(e) => setBaseAmountRub(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Промокод
                  </label>
                  <input
                    type="text"
                    placeholder="FIRST20"
                    value={promoCodeInput}
                    onChange={(e) => setPromoCodeInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">Итого к оплате</div>
                <div className="font-mono text-xl font-bold tabular-nums">
                  {finalPayAmount.toLocaleString('ru-RU')} ₽
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Назад
                </button>
                <button
                  type="button"
                  disabled={savingSession}
                  onClick={handleConfirmPaymentAndSave}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-cyan-600 text-white hover:bg-slate-800 dark:hover:bg-cyan-500 cursor-pointer"
                >
                  {savingSession ? 'Сохранение...' : 'Провести оплату и сохранить'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {nativePickerTarget && (
        <NativeBluetoothModal
          device={nativePickerTarget.device}
          titleOverride={
            nativePickerTarget.bpPhase
              ? `Тонометр (${nativePickerTarget.bpPhase === 'before' ? 'до' : 'после'}) — Штатный Bluetooth`
              : undefined
          }
          onClose={() => setNativePickerTarget(null)}
          onSelectDevice={async (sel) => {
            const target = nativePickerTarget;
            setNativePickerTarget(null);
            if (target.bpPhase) {
              await handleMeasureBpBle(target.bpPhase, false, sel);
            } else {
              await toggleEquipmentConnect(target.device, 'native_bluetooth', false, sel);
            }
          }}
        />
      )}
    </div>
  );
};
