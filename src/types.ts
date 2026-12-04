export type UserRole = 'owner' | 'admin' | 'trainer' | 'client';
export type EmploymentStatus = 'working' | 'fired';
export type ClientActivityStatus = 'active' | 'inactive';

export interface TrainerSocialLinks {
  telegram?: string;
  vk?: string;
  instagram?: string;
  youtube?: string;
  website?: string;
}

export interface TrainerPublicProfile {
  photoUrl?: string;
  experienceYears?: number;
  specialization?: string;
  bio?: string;
  workStyle?: string;
  skills?: string[];
  highlights?: string[];
  socials?: TrainerSocialLinks;
}

export interface UserAccount {
  id: string;
  login: string;
  name: string;
  role: UserRole;
  studioId: string | null;
  phone: string;
  phones?: string[];
  email: string;
  emailVerified?: boolean;
  employmentStatus?: EmploymentStatus;
  tokenVersion?: number;
  lastLoginAt?: string;
  telegramHandle: string;
  avatarInitials: string;
  avatarUrl?: string;
  active: boolean;
  ownerApproved?: boolean;
  ownerApprovedAt?: string;
  ownerApprovedBy?: string;
  trainerProfile?: TrainerPublicProfile;
  legalAcceptedAt?: string;
  legalAgreementsVersion?: string;
}

export interface LegalAgreementAcceptanceItem {
  agreementId: string;
  title: string;
  version: string;
  acceptedAt: string;
}

export interface LegalAcceptanceRecord {
  id: string;
  userId: string;
  userName: string;
  userLogin: string;
  userRole: UserRole;
  studioId: string | null;
  studioName?: string;
  appFlavor?: 'admin' | 'trainer' | 'client' | 'web';
  agreementsVersion: string;
  acceptedItems: LegalAgreementAcceptanceItem[];
  acceptedAt: string;
  readConfirmedAt: string;
  userAgent?: string;
  ownerNotifiedAt?: string;
  ownerNotificationStatus?: 'sent' | 'logged' | 'read_by_owner';
  ownerEmailDispatched?: boolean;
  ownerReadAt?: string;
}

export type LegalAgreementCategory =
  | 'Конфиденциальность'
  | 'Персональные данные'
  | 'Оферта и правила'
  | 'Безопасность и здоровье'
  | 'Телеметрия и фото'
  | 'Уведомления'
  | 'Конфиденциальность сотрудника (NDA)';

export interface LegalAgreementSection {
  heading: string;
  paragraphs: string[];
}

export interface LegalAgreementDoc {
  id: string;
  title: string;
  shortTitle: string;
  category: LegalAgreementCategory;
  version: string;
  updatedAt: string;
  requiredFor: UserRole[];
  summary: string;
  sections: LegalAgreementSection[];
}

export interface StoredUserAccount extends UserAccount {
  passwordHash: string;
}

export interface StudioSocialLinks {
  website?: string;
  telegram?: string;
  vk?: string;
  instagram?: string;
  youtube?: string;
  whatsapp?: string;
}

export interface BrandApproachCard {
  id: string;
  title: string;
  description: string;
}

export interface MethodologySlideCard {
  id: string;
  heading: string;
  text: string;
}

export interface MethodologyProgramBlock {
  id: string;
  slug: string;
  badge: string;
  title: string;
  subtitle: string;
  quoteOrMotto?: string;
  promoBadge?: string;
  heroImageUrl?: string;
  accentTone?: 'cyan' | 'amber' | 'emerald' | 'violet' | 'rose';
  recommendedServiceCategory?: ServiceCategory;
  recommendedServiceHint?: string;
  summary: string;
  reasonsTitle?: string;
  reasons: string[];
  featureCards: MethodologySlideCard[];
  contraindicationsNote?: string;
  active?: boolean;
}

export interface BrandAboutInfo {
  brandName: string;
  tagline: string;
  logoUrl?: string;
  logoIconUrl?: string;
  homeBadge?: string;
  homeTitle?: string;
  homeSubtitle?: string;
  homeHeroImageUrl?: string;
  homeHighlights?: Array<{ value: string; label: string }>;
  aboutNetwork: string;
  methodologyTitle: string;
  methodologyDescription: string;
  whyUsTitle: string;
  whyUsPoints: string[];
  approaches: BrandApproachCard[];
  methodologyBlocks?: MethodologyProgramBlock[];
  equipmentAndSafety: string;
  networkPhone?: string;
  networkEmail?: string;
  socials?: StudioSocialLinks;
  updatedAt?: string;
}

export type WeekendWorkMode = 'both' | 'sat_only' | 'sun_only';

export interface StudioHolidayEntry {
  date: string; // YYYY-MM-DD
  title?: string;
  closed?: boolean; // true or undefined = studio closed; false = custom holiday hours
  start?: string; // HH:MM when closed === false
  end?: string; // HH:MM when closed === false
}

export interface Studio {
  id: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  phones?: string[];
  email?: string;
  routeHint?: string;
  socials?: StudioSocialLinks;
  openHours: string;
  weekdayOpenHours?: string;
  weekendOpenHours?: string;
  weekendMode?: WeekendWorkMode;
  holidays?: StudioHolidayEntry[];
  framesCount: number;
  active: boolean;
  monthlyTargetRevenue: number;
  description?: string;
  photos?: string[];
}

export type ReviewTargetType = 'studio' | 'trainer';

export interface RatingReview {
  id: string;
  targetType: ReviewTargetType;
  targetId: string;
  clientId?: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt?: string;
}

export type TrainerSchedulePattern =
  | 'weekly_template'
  | '2_2'
  | '5_2'
  | '3_1'
  | 'custom_days';

export interface TrainerSchedule {
  id: string;
  trainerId: string;
  studioId: string;
  dayOfWeek: number; // 0 (Mon) - 6 (Sun)
  specificDate?: string; // YYYY-MM-DD for date-specific / monthly schedule
  isDayOff?: boolean; // true when explicitly marked as non-working day on specificDate
  startTime: string;
  endTime: string;
  active: boolean;
}

export type ServiceCategory = 'relax' | 'fitness' | 'sport' | 'wellness';

export interface ServiceItem {
  id: string;
  studioId: string; // 'all' or studioId
  name: string;
  category?: ServiceCategory;
  description: string;
  durationMin: number;
  priceRub: number;
  sortOrder?: number;
  active: boolean;
}

export interface PromoCode {
  id: string;
  code: string;
  title: string;
  discountPercent: number;
  validUntil: string;
  studioId: string;
  active: boolean;
  usageCount: number;
}

export type CertificateFontFamily =
  | 'playfair'
  | 'cormorant'
  | 'manrope'
  | 'oswald'
  | 'exo2'
  | 'jetbrains';

export type CertificateTextLayout =
  | 'center'
  | 'top_left'
  | 'bottom_left'
  | 'split_edges'
  | 'bottom_banner';

export type CertificateTextTone = 'light' | 'dark';

export interface CertificateDesignConfig {
  imageUrl?: string;
  fontFamily: CertificateFontFamily;
  textLayout: CertificateTextLayout;
  textTone: CertificateTextTone;
  accentColor?: string;
  overlayOpacity?: number; // 0..85
  subtitleText?: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  type: 'subscription' | 'certificate';
  sessionsCount: number;
  priceRub: number;
  validityDays: number;
  description: string;
  active: boolean;
  certificateDesign?: CertificateDesignConfig;
}

export interface ClientSubscription {
  id: string;
  clientId: string;
  clientName: string;
  planId: string;
  planName: string;
  type: 'subscription' | 'certificate';
  code: string;
  totalSessions: number;
  remainingSessions: number;
  purchasedAt: string;
  expiresAt: string;
  studioId: string;
  status: 'pending' | 'active' | 'used' | 'expired' | 'archived';
  archivedAt?: string;
  priceRub?: number;
  purchasedByClient?: boolean;
  requestNote?: string;
  activatedAt?: string;
  activatedBy?: string;
  recipientName?: string;
  giftMessage?: string;
  certificateDesign?: CertificateDesignConfig;
}

export interface SubscriptionUsage {
  id: string;
  clientSubscriptionId: string;
  clientId: string;
  clientName: string;
  planName: string;
  bookingId?: string;
  sessionId?: string;
  usedAt: string;
  delta: number;
  note: string;
  studioId: string;
}

export type ExerciseVisibility = 'public' | 'hidden';
export type ExerciseType =
  | 'Декомпрессия'
  | 'Нейро-мышечный фитнес'
  | 'Баланс бревно'
  | 'Силовое удержание'
  | 'Релакс и дыхание'
  | 'Оздоровительная практика';

export type ExerciseLimbKey = 'ln' | 'pn' | 'lr' | 'pr' | 'sh';

export interface ExerciseLimbSetting {
  stand: number; // Стойка от 1 до 7
  angle: number; // Угол от 0 до 6
}

export type ExerciseLimbAngleMatrix = Record<ExerciseLimbKey, ExerciseLimbSetting>;

export interface Exercise {
  id: string;
  title: string;
  category: 'Базовое вытяжение' | 'Ротация' | 'Грудной отдел' | 'Силовое удержание' | 'Восстановление';
  exerciseType?: ExerciseType;
  imageUrl: string;
  instructions: string;
  targetMuscles: string[];
  limbAngles: {
    wrists: string;
    ankles: string;
    torsoAngle: string;
  };
  limbAngleMatrix?: ExerciseLimbAngleMatrix;
  safetyNotes: string;
  defaultDurationSec: number;
  recommendedLoadPct: number;
  difficulty?: number; // 1..5 шкала сложности
  visibility?: ExerciseVisibility;
  createdByUserId?: string;
  createdBy?: string;
  studioId?: string;
}

export interface ExerciseTransferPackage {
  format: 'etalon-pravilo-exercises';
  version: 1;
  exportedAt: string;
  exportedByName: string;
  exportedByRole: UserRole;
  visibilitySummary?: {
    total: number;
    publicCount: number;
    hiddenCount: number;
  };
  exercises: Exercise[];
}

export interface WorkoutProgram {
  id: string;
  title: string;
  level: 'Первая тренировка' | 'Вторая тренировка' | 'Продвинутая' | 'Индивидуальная';
  clientId?: string;
  description: string;
  exerciseIds: string[];
  createdBy: string;
  createdByUserId?: string;
  createdAt: string;
}

export interface MiScale2Metrics {
  weightKg: number;
  bmi: number;
  bodyFatPct: number;
  muscleMassKg: number;
  waterPct: number;
  proteinPct: number;
  visceralFatLevel: number;
  boneMassKg: number;
  bmrKcal: number;
  idealWeightKg: number;
  bodyAgeYears: number;
  bodyScore: number;
  bodyType: string;
  impedanceOhm: number;
  balanceTestSec?: number;
}

export interface AnthropometryRecord extends MiScale2Metrics {
  id: string;
  date: string;
  phase: 'before' | 'after' | 'paired';
  heightCm: number;
  heightBeforeCm: number;
  heightAfterCm?: number;
  heightDeltaCm?: number;
  bpSys: number;
  bpDia: number;
  pulseRest: number;
  flexibilityScore: number;
  painIndex: number;
  calibratedScale?: boolean;
  notes: string;
}

export interface PosturePoint {
  xPct: number;
  yPct: number;
}

export type PostureMeasurementType = 'tilt' | 'joint';

export type PostureBodyRegion = 'head' | 'shoulders' | 'pelvis' | 'legs' | 'spine';

export type PostureTiltDirection =
  | 'left_higher'
  | 'right_higher'
  | 'shift_left'
  | 'shift_right'
  | 'forward'
  | 'backward'
  | 'valgus'
  | 'varus'
  | 'neutral';

export interface PostureAngleMeasurement {
  id: string;
  presetId?: string;
  region?: PostureBodyRegion;
  label: string;
  type: PostureMeasurementType;
  points: PosturePoint[];
  angleDeg: number;
  deviationDeg?: number;
  direction?: PostureTiltDirection;
  directionLabel?: string;
  color?: string;
}

export type PostureViewProjection = 'front' | 'back' | 'side_left' | 'side_right';

export type MmtPriority = 'primary' | 'secondary';
export type MmtSuspectedState = 'hypotonic' | 'hypertonic' | 'check_both';
export type MmtResultStatus = 'untested' | 'normotonic' | 'hypotonic' | 'hypertonic';

export interface MmtMuscleRecommendation {
  id: string;
  muscleName: string;
  side: string;
  suspectedState: MmtSuspectedState;
  priority: MmtPriority;
  region: PostureBodyRegion;
  clinicalRationale: string;
  testProcedure: string;
  mmtResult?: MmtResultStatus;
}

export interface KinesiologyDeviationFinding {
  id: string;
  region: PostureBodyRegion;
  regionLabel: string;
  measurementLabel: string;
  angleDeg: number;
  deviationDeg: number;
  severity: 'normal' | 'mild' | 'moderate' | 'marked';
  directionLabel: string;
  fallingRegionHint?: string;
  possibleCauses: string[];
  likelyHypotonic: string[];
  likelyHypertonic: string[];
}

export interface PostureKinesiologyReport {
  generatedAt: string;
  projection?: PostureViewProjection;
  projectionLabel?: string;
  visualLandmarks?: string[];
  summaryPattern?: string;
  primaryFallingRegion?: string;
  findings: KinesiologyDeviationFinding[];
  mmtChecklist: MmtMuscleRecommendation[];
}

export interface PostureAssessmentRecord {
  id: string;
  date: string;
  projection: PostureViewProjection;
  beforePhotoUrl: string;
  afterPhotoUrl?: string;
  laserEnabled: boolean;
  laserPlumbXPct: number;
  laserHorizonsPct: number[];
  laserTiltDeg?: number;
  fineGrid?: boolean;
  gridDensity?: number;
  beforeMeasurements: PostureAngleMeasurement[];
  afterMeasurements: PostureAngleMeasurement[];
  kinesiologyReport?: PostureKinesiologyReport;
  notes: string;
  recordedBy?: string;
}

export interface ClientProgressNote {
  id: string;
  date: string;
  authorName: string;
  text: string;
}

export type ClientHandoverMode = 'permanent' | 'guest_visit';

export interface ClientHandoverRecord {
  id: string;
  date: string;
  mode: ClientHandoverMode;
  fromTrainerId?: string;
  fromTrainerName?: string;
  toTrainerId: string;
  toTrainerName: string;
  fromStudioId?: string;
  toStudioId: string;
  byUserId: string;
  byUserName: string;
  note?: string;
  revokedPreviousAccess?: boolean;
  transferredBookingsCount?: number;
}

export type ClientMedicalFileCategory =
  | 'doctor_conclusion'
  | 'mri_scan'
  | 'xray'
  | 'ultrasound'
  | 'analysis'
  | 'other';

export interface ClientAnamnesisFile {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: ClientMedicalFileCategory;
  title?: string;
  documentDate?: string;
  notes?: string;
  storedFileName: string;
  uploadedAt: string;
  uploadedByName: string;
  uploadedByRole?: UserRole;
}

export interface ClientAnamnesis {
  complaints?: string;
  medicalHistory?: string;
  doctorRecommendations?: string;
  updatedAt?: string;
  updatedByName?: string;
}

export interface ClientProfile {
  id: string;
  userId?: string;
  name: string;
  avatarUrl?: string;
  gender: 'male' | 'female';
  clientStatus?: ClientActivityStatus;
  phone: string;
  phones?: string[];
  email: string;
  telegram: string;
  telegramChatId?: string;
  max?: string;
  maxUserId?: string;
  maxChatId?: string;
  vk?: string;
  vkUserId?: string;
  studioId: string;
  assignedTrainerId?: string;
  assignedTrainerName?: string;
  guestTrainerIds?: string[];
  revokedTrainerIds?: string[];
  handoverHistory?: ClientHandoverRecord[];
  birthYear: number;
  birthDate: string; // YYYY-MM-DD
  lastBirthdayGreetingYear?: number;
  goal: string;
  contraindications: string;
  anamnesis?: ClientAnamnesis;
  anamnesisFiles?: ClientAnamnesisFile[];
  anthropometry: AnthropometryRecord[];
  postureAssessments?: PostureAssessmentRecord[];
  notes: ClientProgressNote[];
  npsScore: number;
  totalSessions: number;
  lastVisitDate: string;
}

export type BookingStatus = 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'paid_cash' | 'paid_card' | 'paid_subscription' | 'paid_certificate';

export interface Booking {
  id: string;
  studioId: string;
  clientId: string;
  clientName: string;
  trainerId: string;
  trainerName: string;
  serviceId: string;
  serviceName: string;
  priceRub: number;
  date: string;
  time: string;
  durationMin: number;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  promoCode?: string;
  finalAmountRub: number;
  createdAt: string;
  createdByUserId?: string;
}

export type EquipmentType =
  | 'xiaomi_scale'
  | 'wahoo_tickr'
  | 'myoblue_emg'
  | 'esp32_limbs'
  | 'bp_b05'
  | 'winch_controller';

export interface ScaleCalibrationConfig {
  tareOffsetKg: number;
  gainFactor: number;
  impedanceOffsetOhm: number;
  referenceWeightKg: number;
  calibrated: boolean;
  lastCalibratedAt: string;
}

export type HardwareTransportMode =
  | 'web_bluetooth'
  | 'native_bluetooth'
  | 'web_serial'
  | 'websocket_bridge'
  | 'virtual_test'
  | 'disconnected';

export type WinchDriveState =
  | 'IDLE'
  | 'UP'
  | 'DOWN'
  | 'HOLD'
  | 'LOCKED_WEIGHT'
  | 'FAST_DOWN'
  | 'ESTOP';

export interface WinchControllerConfig {
  testMode: boolean;
  voltage: 220;
  baudRate: number;
  comPortHint?: string;
  defaultMaxKg: number;
  defaultSpeedPct: number;
  rampRateKgPerSec: number;
  autoLock: boolean;
  autoHold: boolean;
  hardwareSafetyCutoutKg: number;
}

export type NativeBluetoothProtocol = 'auto' | 'gatt' | 'spp';

export interface NativeBluetoothDeviceInfo {
  id: string;
  name: string;
  address: string;
  addressType?: 'public' | 'random' | 'unspecified';
  transport: 'gatt' | 'spp' | 'dual';
  paired: boolean;
  connected?: boolean;
  port?: string;
  rssi?: number;
  platform: 'android' | 'windows' | 'macos' | 'linux' | 'pc_bridge';
  sourceBackend: 'android_bridge' | 'desktop_ipc' | 'server_local' | 'pc_local_agent';
  recommendedFor?: EquipmentType[];
}

export interface MyoBlueGuiConfig {
  sampleRateHz: number;
  sensorsNumber: number; // 1..8
  rawEmg: boolean;
  rectification: boolean;
  envelope: boolean;
  envelopeSmoothingCoefficient: number; // 0..1 (default 0.95)
  rms: boolean;
  rmsIntervalSec: number; // 0.01..10 (default 0.5)
  bandStopFilter: boolean;
  bandStopFreqHz: 50 | 60;
  bandPassFilter: boolean;
  bandPassLowHz: number; // 1..450 (default 2)
  bandPassHighHz: number; // 10..490 (default 480)
  yRangeUv: number; // 500..2500 (default 2000 -> -2000..2000 uV)
  timeWindowSec: number; // 1..10 (default 4)
  selectedFftSensor: number; // 0..7
  triggerValuesUv: number[]; // length 8, default 100 uV each
}

export interface HardwareDeviceConfig {
  transport:
    | 'web_bluetooth'
    | 'native_bluetooth'
    | 'web_serial'
    | 'websocket_bridge'
    | 'virtual_test';
  deviceNameFilter?: string;
  nativeAddress?: string;
  nativeProtocol?: NativeBluetoothProtocol;
  bridgeUrl?: string;
  serialBaudRate?: number;
  autoSyncToCard?: boolean;
  emgGain?: number;
  emgBaselineMv?: number;
  myoblueConfig?: Partial<MyoBlueGuiConfig>;
  esp32ZeroOffsets?: { lh: number; rh: number; lf: number; rf: number };
  esp32ScaleFactors?: { lh: number; rh: number; lf: number; rf: number };
  winchConfig?: Partial<WinchControllerConfig>;
  lastDeviceName?: string;
}

export interface LiveHardwarePacket {
  type: EquipmentType;
  source:
    | 'web_bluetooth'
    | 'native_bluetooth'
    | 'web_serial'
    | 'websocket_bridge'
    | 'http_bridge'
    | 'virtual_test';
  timestamp: string;
  batteryPct?: number;
  deviceName?: string;
  // ESP32 4xHX711 limbs (kg)
  lh?: number;
  rh?: number;
  lf?: number;
  rf?: number;
  // MYOblue 2-ch / 8-ch EMG (mV + optional 1000Hz burst samples in uV)
  emgCh1Mv?: number;
  emgCh2Mv?: number;
  myoblueSensorIndex?: number; // 0..7 (Sensor 1..8)
  myoblueMsgNum?: number;
  myoblueBatteryV?: number;
  myoblueSamplesUv?: number[];
  myoblueRawAdc?: number[];
  // Wahoo TICKR FIT HR (bpm)
  heartRateBpm?: number;
  sensorContact?: boolean;
  // Mi Body Composition Scale 2
  weightKg?: number;
  impedanceOhm?: number;
  stabilized?: boolean;
  // Blood Pressure B05
  sys?: number;
  dia?: number;
  map?: number;
  pulse?: number;
  // 220V Wired / Virtual Winch Controller
  winchState?: WinchDriveState;
  winchTensionKg?: number;
  winchSpeedPct?: number;
  winchMotorHz?: number;
  winchRopeTravelCm?: number;
  winchTargetKg?: number;
  winchMaxKg?: number;
}

export interface EquipmentDevice {
  id: string;
  type: EquipmentType;
  name: string;
  model: string;
  protocol: string;
  connected: boolean;
  connectionMode?: HardwareTransportMode;
  batteryPct: number;
  signalQualityPct: number;
  lastReadingText: string;
  lastSyncAt: string;
  streaming: boolean;
  lastError?: string;
  calibration?: ScaleCalibrationConfig;
  hardwareConfig?: HardwareDeviceConfig;
}

export interface TelemetryPoint {
  t: number;
  leftHandKg: number;
  rightHandKg: number;
  leftFootKg: number;
  rightFootKg: number;
  totalWinchKg: number;
  heartRateBpm: number;
  emgCh1Mv: number;
  emgCh2Mv: number;
}

export interface SessionEmgStats {
  ch1MinMv: number;
  ch1MaxMv: number;
  ch1AvgMv: number;
  ch2MinMv: number;
  ch2MaxMv: number;
  ch2AvgMv: number;
}

export interface CompletedExerciseLog {
  exerciseId: string;
  title: string;
  durationSec: number;
  minWinchKg?: number;
  maxWinchKg: number;
  minLimbLoads?: {
    lh: number;
    rh: number;
    lf: number;
    rf: number;
  };
  maxLimbLoads?: {
    lh: number;
    rh: number;
    lf: number;
    rf: number;
  };
  minEmgMv?: number;
  maxEmgMv?: number;
  avgEmgMv: number;
  minEmgCh2Mv?: number;
  maxEmgCh2Mv?: number;
  avgEmgCh2Mv?: number;
  minHrBpm?: number;
  avgHrBpm?: number;
  maxHrBpm?: number;
  clientRating?: number; // 1..5 звёзд
  discomfortLevel?: number; // 0..10
  clientFeeling?: string;
  trainerNote?: string;
}

export interface TrainingSessionRecord {
  id: string;
  bookingId?: string;
  studioId: string;
  studioName?: string;
  isGuestStudioSession?: boolean;
  clientId: string;
  clientName: string;
  trainerId: string;
  trainerName: string;
  programId?: string;
  programTitle: string;
  startedAt: string;
  endedAt: string;
  durationSec: number;
  completedExercises: CompletedExerciseLog[];
  minWinchKg?: number;
  peakWinchKg: number;
  avgSymmetryPct: number;
  minLimbLoads?: {
    lh: number;
    rh: number;
    lf: number;
    rf: number;
  };
  maxLimbLoads: {
    lh: number;
    rh: number;
    lf: number;
    rf: number;
  };
  emgStats?: SessionEmgStats;
  minHrBpm?: number;
  maxHrBpm?: number;
  avgHrBpm: number;
  bpBefore: string;
  bpAfter: string;
  heightBeforeCm?: number;
  heightAfterCm?: number;
  weightBeforeKg?: number;
  weightAfterKg?: number;
  postureBeforeSummary?: string;
  postureAfterSummary?: string;
  telemetrySeries?: TelemetryPoint[];
  notes: string;
  paymentMethod: PaymentStatus;
  amountPaidRub: number;
}

export type NotificationChannel = 'email' | 'telegram' | 'whatsapp' | 'max' | 'vk' | 'push';

export interface NotificationTemplate {
  id: string;
  name: string;
  channel: NotificationChannel;
  trigger: 'manual' | 'booking_created' | 'reminder_24h' | 'reminder_2h' | 'payment_due' | 'session_completed' | 'birthday';
  subject: string;
  body: string;
}

export interface NotificationLog {
  id: string;
  templateId?: string;
  channel: NotificationChannel;
  recipientName: string;
  recipientContact: string;
  clientId?: string;
  subject: string;
  messagePreview: string;
  cabinetLink: string;
  status: 'sent' | 'delivered' | 'read';
  sentAt: string;
}

export type StudioStyleTheme =
  | 'apple_liquid_glass'
  | 'apple_site'
  | 'gta_vi'
  | 'hyperminimal'
  | 'digital_folklore'
  | 'visual_tofu'
  | 'modern';

export interface EmailSmtpConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password?: string;
  hasPassword?: boolean;
  fromName: string;
  fromEmail: string;
  lastVerifiedAt?: string;
  lastError?: string;
}

export interface TelegramIntegrationConfig {
  enabled: boolean;
  botUsername: string;
  botToken?: string;
  hasBotToken?: boolean;
  webhookSecret?: string;
  autoConfirmBooking: boolean;
  lastVerifiedAt?: string;
  lastError?: string;
}

export interface WhatsAppIntegrationConfig {
  enabled: boolean;
  provider: 'cloud_api' | 'green_api' | 'custom_webhook';
  phoneNumberId: string;
  accessToken?: string;
  hasAccessToken?: boolean;
  webhookUrl: string;
  businessPhone: string;
  lastVerifiedAt?: string;
  lastError?: string;
}

export interface MaxIntegrationConfig {
  enabled: boolean;
  botUsername: string;
  botToken?: string;
  hasBotToken?: boolean;
  webhookSecret?: string;
  lastVerifiedAt?: string;
  lastError?: string;
}

export interface VkIntegrationConfig {
  enabled: boolean;
  groupId: string;
  groupName: string;
  accessToken?: string;
  hasAccessToken?: boolean;
  confirmationCode: string;
  secret?: string;
  lastVerifiedAt?: string;
  lastError?: string;
}

export interface MessagingSettings {
  email: EmailSmtpConfig;
  telegram: TelegramIntegrationConfig;
  whatsapp: WhatsAppIntegrationConfig;
  max?: MaxIntegrationConfig;
  vk?: VkIntegrationConfig;
}

export type MessengerChannel = 'telegram' | 'whatsapp' | 'max' | 'vk' | 'web_chat';

export interface MessengerMessage {
  id: string;
  clientId: string;
  clientName: string;
  channel: MessengerChannel;
  direction: 'inbound' | 'outbound';
  senderName: string;
  contactHandle: string;
  text: string;
  sentAt: string;
  readByAdmin: boolean;
  deliveryStatus: 'delivered' | 'sent' | 'queued' | 'failed';
  deliveryNote?: string;
}

export interface PublicBookingInfo {
  studios: Pick<
    Studio,
    | 'id'
    | 'name'
    | 'city'
    | 'address'
    | 'phone'
    | 'phones'
    | 'email'
    | 'routeHint'
    | 'socials'
    | 'openHours'
    | 'weekdayOpenHours'
    | 'weekendOpenHours'
    | 'weekendMode'
    | 'holidays'
    | 'framesCount'
    | 'description'
    | 'photos'
  >[];
  services: ServiceItem[];
  trainers: Pick<UserAccount, 'id' | 'name' | 'studioId' | 'avatarInitials' | 'trainerProfile'>[];
  promos: Pick<PromoCode, 'code' | 'title' | 'discountPercent' | 'studioId' | 'validUntil'>[];
  reviews: RatingReview[];
  brandAbout?: BrandAboutInfo;
  prefillClient?: {
    id: string;
    name: string;
    phone: string;
    phones?: string[];
    email: string;
    telegram: string;
    studioId: string;
  };
}

export type TrainerBlogPlatform = 'telegram' | 'vk' | 'instagram' | 'dzen' | 'all';

export interface TrainerBlogPost {
  id: string;
  trainerId: string;
  trainerName: string;
  studioId: string;
  platform: TrainerBlogPlatform;
  category: 'Методика ПравИло' | 'Кейс без ПДн' | 'Биомеханика' | 'Анонс и запись';
  title: string;
  content: string;
  hashtags: string[];
  includeBookingLink: boolean;
  status: 'draft' | 'published';
  publishedAt: string;
  updatedAt?: string;
}

export interface SystemSecuritySettings {
  requireEmailVerificationOnLogin?: boolean;
  domainUrl?: string;
  publicDomainUrl?: string;
  tunnelMode?: 'cloudflare' | 'nginx' | 'caddy' | 'direct' | 'local';
  autoCheckUpdates?: boolean;
  releaseChannel?: 'stable' | 'beta';
  githubRepo?: string;
  githubBranch?: string;
  lastUpdatedCommit?: string;
  latestAvailableVersion?: string;
  latestReleaseTag?: string;
  latestReleaseUrl?: string;
  latestDmgUrl?: string;
  latestExeUrl?: string;
  appVersion?: string;
  lastUpdateCheckAt?: string;
  lastUpdatedAt?: string;
}

export interface StudioDatabase {
  users: StoredUserAccount[];
  studios: Studio[];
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
  systemSettings?: SystemSecuritySettings;
  hardwareRealModeInitialized?: boolean;
  legalAcceptances?: LegalAcceptanceRecord[];
  legalDocuments?: LegalAgreementDoc[];
  legalBundleVersion?: string;
}
