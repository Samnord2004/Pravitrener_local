import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Ruler,
  MessageSquarePlus,
  Play,
  Scale,
  RefreshCw,
  ArrowUpRight,
  CheckCircle2,
  Cake,
  Bluetooth,
  BluetoothOff,
  Pencil,
  Trash2,
  X,
  GitCompare,
  FileText,
  ArrowRightLeft,
  CalendarPlus,
  Phone,
  Mail,
  MessageCircle,
  Ticket,
  Gift,
  Eye,
  ImagePlus,
  FileSpreadsheet,
  Upload,
  Download,
} from 'lucide-react';
import type {
  AnthropometryRecord,
  ClientActivityStatus,
  ClientProfile,
  ClientSubscription,
  EquipmentDevice,
  Studio,
  TrainingSessionRecord,
  UserAccount,
} from '../types';
import { apiRequest, getAuthToken } from '../utils/api';
import {
  calculateMiScale2Metrics,
  DEFAULT_MI_SCALE_CALIBRATION,
} from '../utils/miScale2';
import {
  connectCachedHardwareDevice,
  connectRealHardwareDevice,
  disconnectRealHardwareDevice,
  forgetCachedBleDevice,
  useHardwareTelemetry,
} from '../utils/hardwareManager';
import { getHardwareCapabilities } from '../utils/bluetooth';
import { compressImageFile } from '../utils/trainerProfile';
import { ClientAvatar } from './ClientAvatar';
import { MiScale2Breakdown } from './MiScale2Breakdown';
import { PostureComparisonSection } from './PostureComparisonSection';
import { SessionComparisonModal } from './SessionComparisonModal';
import { SessionReportModal } from './SessionReportModal';
import { ClientTransferModal, type ClientTransferResult } from './ClientTransferModal';
import { NativeBluetoothModal } from './NativeBluetoothModal';
import { ClientAnamnesisSection } from './ClientAnamnesisSection';
import { GiftCertificateCard } from './GiftCertificateCard';
import { getSubscriptionStatusInfo } from '../utils/certificateDesign';
import { MultiPhoneInput } from './MultiPhoneInput';
import {
  buildPhonePayload,
  doesEntityMatchPhoneQuery,
  formatPhonesInline,
  normalizePhoneList,
} from '../utils/phoneFormat';

interface ClientsDatabaseProps {
  studios: Studio[];
  selectedStudioId: string;
  clients: ClientProfile[];
  sessions: TrainingSessionRecord[];
  clientSubscriptions: ClientSubscription[];
  users?: UserAccount[];
  currentUser?: UserAccount;
  scaleDevice?: EquipmentDevice;
  onDeviceUpdated?: (dev: EquipmentDevice) => void;
  onClientAdded: (c: ClientProfile) => void;
  onClientUpdated: (c: ClientProfile) => void;
  onClientTransferred?: (res: ClientTransferResult) => void;
  onAnthropometryAdded: (clientId: string, rec: AnthropometryRecord) => void;
  onAnthropometryUpdated: (clientId: string, rec: AnthropometryRecord) => void;
  onAnthropometryDeleted?: (clientId: string, recId: string) => void;
  onNoteAdded: (clientId: string, note: { id: string; date: string; authorName: string; text: string }) => void;
  onOpenInSession: (clientId: string) => void;
  onBookClient?: (client: ClientProfile) => void;
  onSubscriptionUpdated?: (sub: ClientSubscription) => void;
  onSubscriptionDeleted?: (id: string) => void;
  onClientsBulkChanged?: () => void;
}

const BODY_TYPES = [
  'Стандартный',
  'Спортивный',
  'Мускулистый',
  'Плотное телосложение',
  'Худощавый',
  'Скрытая полнота',
  'Недостаток мышц',
  'Избыточный вес',
];

export const ClientsDatabaseView: React.FC<ClientsDatabaseProps> = ({
  studios,
  selectedStudioId,
  clients,
  sessions,
  clientSubscriptions,
  users = [],
  currentUser,
  scaleDevice,
  onDeviceUpdated,
  onClientAdded,
  onClientUpdated,
  onClientTransferred,
  onAnthropometryAdded,
  onAnthropometryUpdated,
  onAnthropometryDeleted,
  onNoteAdded,
  onOpenInSession,
  onBookClient,
  onSubscriptionUpdated,
  onSubscriptionDeleted,
  onClientsBulkChanged,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ClientActivityStatus>('all');
  const [selectedClientId, setSelectedClientId] = useState(clients[0]?.id || '');
  const [showAddClient, setShowAddClient] = useState(false);
  const [showEditClient, setShowEditClient] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showAddAnthro, setShowAddAnthro] = useState(false);
  const [editingAnthroId, setEditingAnthroId] = useState<string | null>(null);
  const [confirmDeleteAnthroId, setConfirmDeleteAnthroId] = useState<string | null>(null);
  const [busyDeleteAnthroId, setBusyDeleteAnthroId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [postHeightInput, setPostHeightInput] = useState('');
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [previewCertSub, setPreviewCertSub] = useState<ClientSubscription | null>(null);
  const [busySubId, setBusySubId] = useState<string | null>(null);
  const [reportModalSession, setReportModalSession] = useState<TrainingSessionRecord | null>(null);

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

  // Edit Client Personal Data Form
  const [editName, setEditName] = useState('');
  const [editGender, setEditGender] = useState<'male' | 'female'>('male');
  const [editBirthDate, setEditBirthDate] = useState('1990-05-15');
  const [editPhones, setEditPhones] = useState<string[]>(['']);
  const [editEmail, setEditEmail] = useState('');
  const [editTg, setEditTg] = useState('');
  const [editStudio, setEditStudio] = useState(studios[0]?.id || '');
  const [editTrainerId, setEditTrainerId] = useState('');
  const [editGoal, setEditGoal] = useState('');
  const [editContra, setEditContra] = useState('');
  const [editStatus, setEditStatus] = useState<ClientActivityStatus>('active');
  const [editAvatarUrl, setEditAvatarUrl] = useState('');
  const [editAvatarBusy, setEditAvatarBusy] = useState(false);
  const [headerAvatarBusy, setHeaderAvatarBusy] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  // Live Mi Scale 2 BLE direct measurement state
  const liveSensors = useHardwareTelemetry();
  const hwCaps = useMemo(() => getHardwareCapabilities(), []);
  const [bleBusy, setBleBusy] = useState(false);
  const [showNativeScaleModal, setShowNativeScaleModal] = useState(false);
  const [bleStatusMsg, setBleStatusMsg] = useState('');
  const [bleStatusError, setBleStatusError] = useState(false);
  const [directHeightCm, setDirectHeightCm] = useState<string>('');
  const [savingLiveScale, setSavingLiveScale] = useState(false);

  // New Client Form
  const [cName, setCName] = useState('');
  const [cGender, setCGender] = useState<'male' | 'female'>('male');
  const [cBirthDate, setCBirthDate] = useState('1990-05-15');
  const [cPhones, setCPhones] = useState<string[]>(['']);
  const [cEmail, setCEmail] = useState('');
  const [cTg, setCTg] = useState('');
  const [cStudio, setCStudio] = useState(studios[0]?.id || '');
  const [cTrainerId, setCTrainerId] = useState('');
  const [cGoal, setCGoal] = useState('');
  const [cContra, setCContra] = useState('');
  const [cAvatarUrl, setCAvatarUrl] = useState('');
  const [cAvatarBusy, setCAvatarBusy] = useState(false);

  // Owner Excel / CSV Import-Export
  const isOwner = currentUser?.role === 'owner';
  const [showExcelCsvModal, setShowExcelCsvModal] = useState(false);
  const [exportScope, setExportScope] = useState<'all' | 'current'>('all');
  const [exportBusy, setExportBusy] = useState<'' | 'xlsx' | 'csv' | 'template'>('');
  const [exportError, setExportError] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importDuplicateMode, setImportDuplicateMode] = useState<'skip' | 'update' | 'create'>('skip');
  const [importDefaultStudioId, setImportDefaultStudioId] = useState(
    selectedStudioId !== 'all' ? selectedStudioId : studios[0]?.id || ''
  );
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');
  const [importResult, setImportResult] = useState<{
    totalRows: number;
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    errors: string[];
  } | null>(null);

  // Anthropometry + Mi Body Composition Scale 2 Form
  const [anthroDate, setAnthroDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [phase, setPhase] = useState<'before' | 'paired'>('before');
  const [heightBeforeCm, setHeightBeforeCm] = useState<string>('');
  const [heightAfterCm, setHeightAfterCm] = useState<string>('');
  const [weightKg, setWeightKg] = useState<number>(76.4);
  const [impedanceOhm, setImpedanceOhm] = useState<number>(465);
  const [bodyFatPct, setBodyFatPct] = useState<number>(18.5);
  const [muscleMassKg, setMuscleMassKg] = useState<number>(59.2);
  const [waterPct, setWaterPct] = useState<number>(58.4);
  const [proteinPct, setProteinPct] = useState<number>(17.6);
  const [visceralFatLevel, setVisceralFatLevel] = useState<number>(7);
  const [boneMassKg, setBoneMassKg] = useState<number>(2.9);
  const [bmrKcal, setBmrKcal] = useState<number>(1680);
  const [idealWeightKg, setIdealWeightKg] = useState<number>(68.1);
  const [bodyAgeYears, setBodyAgeYears] = useState<number>(35);
  const [bodyScore, setBodyScore] = useState<number>(86);
  const [bodyType, setBodyType] = useState<string>('Стандартный');
  const [balanceTestSec, setBalanceTestSec] = useState<number>(42);
  const [bpSys, setBpSys] = useState(122);
  const [bpDia, setBpDia] = useState(78);
  const [pulseRest, setPulseRest] = useState(66);
  const [flexibility, setFlexibility] = useState(74);
  const [painIndex, setPainIndex] = useState(2);
  const [anthroNotes, setAnthroNotes] = useState('');
  const [anthroSaving, setAnthroSaving] = useState(false);
  const [anthroError, setAnthroError] = useState('');

  const scaleCalibration = scaleDevice?.calibration || DEFAULT_MI_SCALE_CALIBRATION;

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return clients.filter((c) => {
      const studioOk = selectedStudioId === 'all' || c.studioId === selectedStudioId;
      const clStatus: ClientActivityStatus = c.clientStatus === 'inactive' ? 'inactive' : 'active';
      const statusOk = statusFilter === 'all' || clStatus === statusFilter;
      const searchOk =
        !q ||
        c.name.toLowerCase().includes(q) ||
        doesEntityMatchPhoneQuery(c, q, qDigits) ||
        c.email.toLowerCase().includes(q);
      return studioOk && statusOk && searchOk;
    });
  }, [clients, selectedStudioId, statusFilter, search]);

  const studioClients = useMemo(
    () =>
      selectedStudioId === 'all'
        ? clients
        : clients.filter((c) => c.studioId === selectedStudioId),
    [clients, selectedStudioId]
  );

  const activeClient = useMemo(
    () =>
      filteredClients.find((c) => c.id === selectedClientId) ||
      filteredClients[0] ||
      studioClients.find((c) => c.id === selectedClientId) ||
      studioClients[0],
    [filteredClients, studioClients, selectedClientId]
  );

  const clientSessions = useMemo(
    () => sessions.filter((s) => s.clientId === activeClient?.id),
    [sessions, activeClient]
  );

  const clientSubs = useMemo(
    () => clientSubscriptions.filter((s) => s.clientId === activeClient?.id),
    [clientSubscriptions, activeClient]
  );

  const canManagePasses = currentUser?.role === 'owner' || currentUser?.role === 'admin' || !currentUser;

  const handleActivateClientSub = async (sub: ClientSubscription) => {
    setBusySubId(sub.id);
    try {
      const updated = await apiRequest<ClientSubscription>(
        `/api/client-subscriptions/${sub.id}/activate`,
        { method: 'POST' }
      );
      onSubscriptionUpdated?.(updated);
    } finally {
      setBusySubId(null);
    }
  };

  const handleRejectClientSub = async (sub: ClientSubscription) => {
    setBusySubId(sub.id);
    try {
      await apiRequest(`/api/client-subscriptions/${sub.id}`, { method: 'DELETE' });
      onSubscriptionDeleted?.(sub.id);
    } finally {
      setBusySubId(null);
    }
  };

  const latestAnthro = activeClient?.anthropometry[activeClient.anthropometry.length - 1];
  const firstAnthro = activeClient?.anthropometry[0];

  const openAnthroModal = () => {
    setEditingAnthroId(null);
    setAnthroError('');
    setAnthroDate(new Date().toISOString().slice(0, 10));
    setAnthroNotes('');
    if (activeClient) {
      const last = activeClient.anthropometry[activeClient.anthropometry.length - 1];
      const h =
        last?.heightBeforeCm && last.heightBeforeCm > 0
          ? last.heightBeforeCm
          : last?.heightCm && last.heightCm > 0
          ? last.heightCm
          : 0;
      const w = last?.weightKg || liveSensors.scale.rawWeightKg || 0;
      const imp = last?.impedanceOhm || liveSensors.scale.rawImpedanceOhm || (activeClient.gender === 'female' ? 525 : 460);
      const age = new Date().getFullYear() - (activeClient.birthYear || 1990);
      const calc = calculateMiScale2Metrics({
        rawWeightKg: w > 0 ? w : 70,
        heightCm: h,
        ageYears: age,
        gender: activeClient.gender || 'male',
        rawImpedanceOhm: imp,
        balanceTestSec: last?.balanceTestSec ?? 42,
        calibration: scaleCalibration,
      });

      setPhase('before');
      setHeightBeforeCm(h > 0 ? String(h) : '');
      setHeightAfterCm('');
      setWeightKg(last?.weightKg ?? (w > 0 ? calc.weightKg : 0));
      setImpedanceOhm(last?.impedanceOhm ?? calc.impedanceOhm);
      setBodyFatPct(last?.bodyFatPct ?? calc.bodyFatPct);
      setMuscleMassKg(last?.muscleMassKg ?? calc.muscleMassKg);
      setWaterPct(last?.waterPct ?? calc.waterPct);
      setProteinPct(last?.proteinPct ?? calc.proteinPct);
      setVisceralFatLevel(last?.visceralFatLevel ?? calc.visceralFatLevel);
      setBoneMassKg(last?.boneMassKg ?? calc.boneMassKg);
      setBmrKcal(last?.bmrKcal ?? calc.bmrKcal);
      setIdealWeightKg(last?.idealWeightKg ?? calc.idealWeightKg);
      setBodyAgeYears(last?.bodyAgeYears ?? calc.bodyAgeYears);
      setBodyScore(last?.bodyScore ?? calc.bodyScore);
      setBodyType(last?.bodyType ?? calc.bodyType);
      setBalanceTestSec(last?.balanceTestSec ?? calc.balanceTestSec ?? 42);
      setBpSys(last?.bpSys ?? 120);
      setBpDia(last?.bpDia ?? 78);
      setPulseRest(last?.pulseRest ?? 66);
      setFlexibility(last?.flexibilityScore ?? 72);
      setPainIndex(last?.painIndex ?? 2);
    }
    setShowAddAnthro(true);
  };

  const openEditAnthroModal = (rec: AnthropometryRecord) => {
    setEditingAnthroId(rec.id);
    setAnthroError('');
    setAnthroDate(rec.date || new Date().toISOString().slice(0, 10));
    setPhase(rec.heightAfterCm ? 'paired' : 'before');
    const editH =
      rec.heightBeforeCm && rec.heightBeforeCm > 0
        ? rec.heightBeforeCm
        : rec.heightCm && rec.heightCm > 0
        ? rec.heightCm
        : 0;
    setHeightBeforeCm(editH > 0 ? String(editH) : '');
    setHeightAfterCm(rec.heightAfterCm !== undefined ? String(rec.heightAfterCm) : '');
    setWeightKg(rec.weightKg);
    setImpedanceOhm(rec.impedanceOhm);
    setBodyFatPct(rec.bodyFatPct);
    setMuscleMassKg(rec.muscleMassKg);
    setWaterPct(rec.waterPct);
    setProteinPct(rec.proteinPct);
    setVisceralFatLevel(rec.visceralFatLevel);
    setBoneMassKg(rec.boneMassKg);
    setBmrKcal(rec.bmrKcal);
    setIdealWeightKg(rec.idealWeightKg);
    setBodyAgeYears(rec.bodyAgeYears);
    setBodyScore(rec.bodyScore);
    setBodyType(rec.bodyType || 'Стандартный');
    setBalanceTestSec(rec.balanceTestSec ?? 42);
    setBpSys(rec.bpSys);
    setBpDia(rec.bpDia);
    setPulseRest(rec.pulseRest);
    setFlexibility(rec.flexibilityScore);
    setPainIndex(rec.painIndex);
    setAnthroNotes(rec.notes || '');
    setShowAddAnthro(true);
  };

  const handleRecalculateMiScale2 = () => {
    if (!activeClient) return;
    const age = new Date().getFullYear() - (activeClient.birthYear || 1990);
    const parsedH = Number(heightBeforeCm);
    const calc = calculateMiScale2Metrics({
      rawWeightKg: weightKg,
      heightCm: Number.isFinite(parsedH) && parsedH > 0 ? parsedH : 0,
      ageYears: age,
      gender: activeClient.gender || 'male',
      rawImpedanceOhm: impedanceOhm,
      balanceTestSec,
      calibration: scaleCalibration,
    });
    setWeightKg(calc.weightKg);
    setBodyFatPct(calc.bodyFatPct);
    setMuscleMassKg(calc.muscleMassKg);
    setWaterPct(calc.waterPct);
    setProteinPct(calc.proteinPct);
    setVisceralFatLevel(calc.visceralFatLevel);
    setBoneMassKg(calc.boneMassKg);
    setBmrKcal(calc.bmrKcal);
    setIdealWeightKg(calc.idealWeightKg);
    setBodyAgeYears(calc.bodyAgeYears);
    setBodyScore(calc.bodyScore);
    setBodyType(calc.bodyType);
    setImpedanceOhm(calc.impedanceOhm);
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await apiRequest<ClientProfile>('/api/clients', {
      method: 'POST',
      body: JSON.stringify({
        name: cName,
        gender: cGender,
        birthDate: cBirthDate,
        ...buildPhonePayload(cPhones),
        email: cEmail,
        telegram: cTg,
        studioId: cStudio,
        assignedTrainerId: cTrainerId || undefined,
        goal: cGoal,
        contraindications: cContra,
        ...(cAvatarUrl.trim() ? { avatarUrl: cAvatarUrl.trim() } : {}),
      }),
    });
    onClientAdded(created);
    setSelectedClientId(created.id);
    setShowAddClient(false);
    setCName('');
    setCGender('male');
    setCBirthDate('1990-05-15');
    setCPhones(['']);
    setCEmail('');
    setCTg('');
    setCTrainerId('');
    setCAvatarUrl('');
  };

  const openEditClientModal = () => {
    if (!activeClient) return;
    setEditName(activeClient.name || '');
    setEditGender(activeClient.gender || 'male');
    setEditBirthDate(activeClient.birthDate || `${activeClient.birthYear || 1990}-05-14`);
    const list = normalizePhoneList(activeClient.phone, activeClient.phones);
    setEditPhones(list.length > 0 ? list : ['']);
    setEditEmail(activeClient.email || '');
    setEditTg(activeClient.telegram || '');
    setEditStudio(activeClient.studioId || studios[0]?.id || '');
    setEditTrainerId(activeClient.assignedTrainerId || '');
    setEditGoal(activeClient.goal || '');
    setEditContra(activeClient.contraindications || '');
    setEditStatus(activeClient.clientStatus === 'inactive' ? 'inactive' : 'active');
    setEditAvatarUrl(activeClient.avatarUrl || '');
    setEditError('');
    setShowEditClient(true);
  };

  const handleSaveEditClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient) return;
    setEditError('');
    setEditSaving(true);
    try {
      const updated = await apiRequest<ClientProfile>(`/api/clients/${activeClient.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          gender: editGender,
          birthDate: editBirthDate,
          ...buildPhonePayload(editPhones),
          email: editEmail.trim(),
          telegram: editTg.trim(),
          studioId: editStudio,
          assignedTrainerId: editTrainerId,
          goal: editGoal.trim(),
          contraindications: editContra.trim(),
          clientStatus: editStatus,
          avatarUrl: editAvatarUrl.trim(),
        }),
      });
      onClientUpdated(updated);
      setShowEditClient(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Не удалось сохранить данные клиента');
    } finally {
      setEditSaving(false);
    }
  };

  const handleQuickUploadClientAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeClient) return;
    setHeaderAvatarBusy(true);
    try {
      const dataUrl = await compressImageFile(file, 640, 0.85);
      const updated = await apiRequest<ClientProfile>(`/api/clients/${activeClient.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: dataUrl }),
      });
      onClientUpdated(updated);
    } catch {
      // ignore invalid image
    } finally {
      setHeaderAvatarBusy(false);
    }
  };

  const handleQuickRemoveClientAvatar = async () => {
    if (!activeClient || !activeClient.avatarUrl) return;
    setHeaderAvatarBusy(true);
    try {
      const updated = await apiRequest<ClientProfile>(`/api/clients/${activeClient.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: '' }),
      });
      onClientUpdated(updated);
    } finally {
      setHeaderAvatarBusy(false);
    }
  };

  const handleUploadNewClientAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCAvatarBusy(true);
    try {
      const dataUrl = await compressImageFile(file, 640, 0.85);
      setCAvatarUrl(dataUrl);
    } finally {
      setCAvatarBusy(false);
    }
  };

  const handleUploadEditClientAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setEditAvatarBusy(true);
    try {
      const dataUrl = await compressImageFile(file, 640, 0.85);
      setEditAvatarUrl(dataUrl);
    } finally {
      setEditAvatarBusy(false);
    }
  };

  const handleToggleGender = async (gender: 'male' | 'female') => {
    if (!activeClient || activeClient.gender === gender) return;
    const updated = await apiRequest<ClientProfile>(`/api/clients/${activeClient.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ gender }),
    });
    onClientUpdated(updated);
  };

  const handleToggleClientStatus = async (clientStatus: ClientActivityStatus) => {
    if (!activeClient) return;
    const currentStatus: ClientActivityStatus =
      activeClient.clientStatus === 'inactive' ? 'inactive' : 'active';
    if (currentStatus === clientStatus) return;
    const updated = await apiRequest<ClientProfile>(`/api/clients/${activeClient.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ clientStatus }),
    });
    onClientUpdated(updated);
  };

  const handleUpdateBirthDate = async (birthDate: string) => {
    if (!activeClient || !birthDate || birthDate === activeClient.birthDate) return;
    const updated = await apiRequest<ClientProfile>(`/api/clients/${activeClient.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ birthDate }),
    });
    onClientUpdated(updated);
  };

  useEffect(() => {
    const h =
      latestAnthro?.heightBeforeCm && latestAnthro.heightBeforeCm > 0
        ? latestAnthro.heightBeforeCm
        : latestAnthro?.heightCm && latestAnthro.heightCm > 0
        ? latestAnthro.heightCm
        : 0;
    setDirectHeightCm(h > 0 ? String(h) : '');
  }, [activeClient?.id, latestAnthro?.heightBeforeCm, latestAnthro?.heightCm]);

  const resolvedDirectHeightCm = useMemo(() => {
    const parsed = Number(directHeightCm);
    if (Number.isFinite(parsed) && parsed > 90 && parsed < 240) return Number(parsed.toFixed(1));
    if (latestAnthro?.heightBeforeCm && latestAnthro.heightBeforeCm > 0) return latestAnthro.heightBeforeCm;
    if (latestAnthro?.heightCm && latestAnthro.heightCm > 0) return latestAnthro.heightCm;
    return 0;
  }, [directHeightCm, latestAnthro]);

  const liveScaleMetrics = useMemo(() => {
    if (!activeClient || liveSensors.scale.rawWeightKg === null) return null;
    const age = new Date().getFullYear() - (activeClient.birthYear || 1990);
    return calculateMiScale2Metrics({
      rawWeightKg: liveSensors.scale.rawWeightKg,
      heightCm: resolvedDirectHeightCm,
      ageYears: age,
      gender: activeClient.gender || 'male',
      rawImpedanceOhm: liveSensors.scale.rawImpedanceOhm ?? undefined,
      calibration: scaleCalibration,
    });
  }, [
    activeClient,
    liveSensors.scale.rawWeightKg,
    liveSensors.scale.rawImpedanceOhm,
    resolvedDirectHeightCm,
    scaleCalibration,
  ]);

  const handleConnectScaleNative = async (sel: {
    deviceId: string;
    deviceName: string;
    address: string;
    addressType?: 'public' | 'random' | 'unspecified';
    port?: string;
    protocol: 'auto' | 'gatt' | 'spp';
  }) => {
    if (!scaleDevice) return;
    setBleBusy(true);
    setBleStatusError(false);
    setBleStatusMsg('');
    try {
      const res = await connectRealHardwareDevice({
        device: scaleDevice,
        transportOverride: 'native_bluetooth',
        nativeDeviceId: sel.deviceId,
        nativeDeviceName: sel.deviceName,
        nativeAddress: sel.address,
        nativeAddressType: sel.addressType,
        nativePort: sel.port,
        nativeProtocol: sel.protocol,
        onDeviceUpdated: onDeviceUpdated || (() => undefined),
      });
      setBleStatusError(!res.success);
      setBleStatusMsg(res.message);
    } finally {
      setBleBusy(false);
    }
  };

  const handleConnectScaleBle = async (acceptAll = false) => {
    if (!scaleDevice) {
      setBleStatusError(true);
      setBleStatusMsg('Весы Mi Body Composition Scale 2 не настроены в оборудовании студии.');
      return;
    }
    if (!hwCaps.webBluetooth) {
      setShowNativeScaleModal(true);
      return;
    }
    setBleBusy(true);
    setBleStatusError(false);
    setBleStatusMsg('');
    try {
      const res = await connectRealHardwareDevice({
        device: scaleDevice,
        acceptAllDevices: acceptAll,
        onDeviceUpdated: onDeviceUpdated || (() => undefined),
      });
      setBleStatusError(!res.success);
      setBleStatusMsg(res.message);
    } finally {
      setBleBusy(false);
    }
  };

  const handleDisconnectScaleBle = async () => {
    if (!scaleDevice) return;
    setBleBusy(true);
    try {
      await disconnectRealHardwareDevice({
        device: scaleDevice,
        onDeviceUpdated: onDeviceUpdated || (() => undefined),
      });
      setBleStatusError(false);
      setBleStatusMsg('Весы Mi Scale 2 отключены.');
    } finally {
      setBleBusy(false);
    }
  };

  const handleConnectCachedScaleBle = async () => {
    if (!scaleDevice) return;
    setBleBusy(true);
    setBleStatusError(false);
    setBleStatusMsg('');
    try {
      const res = await connectCachedHardwareDevice({
        device: scaleDevice,
        onDeviceUpdated: onDeviceUpdated || (() => undefined),
      });
      setBleStatusError(!res.success);
      setBleStatusMsg(res.message);
    } finally {
      setBleBusy(false);
    }
  };

  const handleForgetScaleCache = async () => {
    if (!scaleDevice) return;
    await forgetCachedBleDevice('xiaomi_scale', scaleDevice, onDeviceUpdated);
    setBleStatusError(false);
    setBleStatusMsg('Кэш подключения весов Mi Scale 2 очищен.');
  };

  const handleSaveLiveScaleReading = async () => {
    if (!activeClient || !liveScaleMetrics) return;
    setSavingLiveScale(true);
    setBleStatusError(false);
    try {
      const rec = await apiRequest<AnthropometryRecord>(
        `/api/clients/${activeClient.id}/anthropometry`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...liveScaleMetrics,
            phase: 'before',
            heightCm: resolvedDirectHeightCm,
            heightBeforeCm: resolvedDirectHeightCm,
            bpSys: latestAnthro?.bpSys ?? 120,
            bpDia: latestAnthro?.bpDia ?? 78,
            pulseRest: latestAnthro?.pulseRest ?? 68,
            flexibilityScore: latestAnthro?.flexibilityScore ?? 74,
            painIndex: latestAnthro?.painIndex ?? 2,
            calibratedScale: scaleCalibration.calibrated,
            notes:
              resolvedDirectHeightCm > 0
                ? `Прямой замер BLE Mi Body Composition Scale 2: ${liveScaleMetrics.weightKg} кг, импеданс ${liveScaleMetrics.impedanceOhm} Ω, рост ${resolvedDirectHeightCm.toFixed(1)} см`
                : `Прямой замер BLE Mi Body Composition Scale 2: ${liveScaleMetrics.weightKg} кг, импеданс ${liveScaleMetrics.impedanceOhm} Ω`,
          }),
        }
      );
      onAnthropometryAdded(activeClient.id, rec);
      setBleStatusMsg(
        liveScaleMetrics.bmi > 0
          ? `Взвешивание (${liveScaleMetrics.weightKg} кг, жир ${liveScaleMetrics.bodyFatPct}%, мышцы ${liveScaleMetrics.muscleMassKg} кг) записано в карту клиента.`
          : `Взвешивание (${liveScaleMetrics.weightKg} кг) записано в карту клиента.`
      );
    } catch (err) {
      setBleStatusError(true);
      setBleStatusMsg(
        err instanceof Error ? err.message : 'Не удалось сохранить замер весов'
      );
    } finally {
      setSavingLiveScale(false);
    }
  };

  const handlePullLiveScaleToModal = () => {
    if (!activeClient || liveSensors.scale.rawWeightKg === null) return;
    const age = new Date().getFullYear() - (activeClient.birthYear || 1990);
    const parsedH = Number(heightBeforeCm);
    const calc = calculateMiScale2Metrics({
      rawWeightKg: liveSensors.scale.rawWeightKg,
      heightCm: Number.isFinite(parsedH) && parsedH > 0 ? parsedH : 0,
      ageYears: age,
      gender: activeClient.gender || 'male',
      rawImpedanceOhm: liveSensors.scale.rawImpedanceOhm ?? undefined,
      balanceTestSec,
      calibration: scaleCalibration,
    });
    setWeightKg(calc.weightKg);
    setImpedanceOhm(calc.impedanceOhm);
    setBodyFatPct(calc.bodyFatPct);
    setMuscleMassKg(calc.muscleMassKg);
    setWaterPct(calc.waterPct);
    setProteinPct(calc.proteinPct);
    setVisceralFatLevel(calc.visceralFatLevel);
    setBoneMassKg(calc.boneMassKg);
    setBmrKcal(calc.bmrKcal);
    setIdealWeightKg(calc.idealWeightKg);
    setBodyAgeYears(calc.bodyAgeYears);
    setBodyScore(calc.bodyScore);
    setBodyType(calc.bodyType);
  };

  const handleSaveAnthro = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient) return;
    setAnthroError('');
    setAnthroSaving(true);
    try {
      const parsedBefore =
        heightBeforeCm.trim() && Number(heightBeforeCm) > 0
          ? Number(Number(heightBeforeCm).toFixed(1))
          : 0;
      const parsedAfter =
        heightAfterCm.trim() && Number(heightAfterCm) > 0
          ? Number(Number(heightAfterCm).toFixed(1))
          : undefined;
      const hCm = parsedAfter ?? parsedBefore;
      const bmi =
        hCm > 0 && weightKg > 0
          ? Number((weightKg / Math.pow(hCm / 100, 2)).toFixed(1))
          : 0;
      const defaultNotes =
        parsedAfter !== undefined && parsedBefore > 0
          ? `Замер до/после + Mi Body Composition Scale 2 (рост ${parsedBefore.toFixed(1)} → ${parsedAfter.toFixed(1)} см)`
          : parsedBefore > 0
          ? `Замер: рост ${parsedBefore.toFixed(1)} см · Mi Body Composition Scale 2`
          : `Взвешивание Mi Body Composition Scale 2 (${weightKg} кг)`;

      const payload = {
        date: anthroDate || new Date().toISOString().slice(0, 10),
        phase: parsedAfter !== undefined ? 'paired' : 'before',
        heightCm: hCm,
        heightBeforeCm: parsedBefore,
        heightAfterCm: editingAnthroId ? (parsedAfter ?? null) : parsedAfter,
        weightKg,
        bmi,
        bodyFatPct,
        muscleMassKg,
        waterPct,
        proteinPct,
        visceralFatLevel,
        boneMassKg,
        bmrKcal,
        idealWeightKg,
        bodyAgeYears,
        bodyScore,
        bodyType,
        impedanceOhm,
        balanceTestSec,
        bpSys,
        bpDia,
        pulseRest,
        flexibilityScore: flexibility,
        painIndex,
        calibratedScale: scaleCalibration.calibrated,
        notes: anthroNotes.trim() || defaultNotes,
      };

      if (editingAnthroId) {
        const updated = await apiRequest<AnthropometryRecord>(
          `/api/clients/${activeClient.id}/anthropometry/${editingAnthroId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        );
        onAnthropometryUpdated(activeClient.id, updated);
      } else {
        const rec = await apiRequest<AnthropometryRecord>(
          `/api/clients/${activeClient.id}/anthropometry`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        );
        onAnthropometryAdded(activeClient.id, rec);
      }
      setShowAddAnthro(false);
      setEditingAnthroId(null);
    } catch (err) {
      setAnthroError(
        err instanceof Error ? err.message : 'Не удалось сохранить данные замера'
      );
    } finally {
      setAnthroSaving(false);
    }
  };

  const handleDeleteAnthro = async (recId: string) => {
    if (!activeClient) return;
    setBusyDeleteAnthroId(recId);
    try {
      await apiRequest(`/api/clients/${activeClient.id}/anthropometry/${recId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteAnthroId(null);
      onAnthropometryDeleted?.(activeClient.id, recId);
    } finally {
      setBusyDeleteAnthroId(null);
    }
  };

  const handleRecordPostHeight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient || !latestAnthro || !postHeightInput.trim()) return;
    const afterVal = Number(postHeightInput);
    if (!afterVal || afterVal < 100) return;
    const updated = await apiRequest<AnthropometryRecord>(
      `/api/clients/${activeClient.id}/anthropometry/${latestAnthro.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          heightAfterCm: afterVal,
          notes: `${latestAnthro.notes} · Рост после тренировки: ${afterVal.toFixed(1)} см`,
        }),
      }
    );
    onAnthropometryUpdated(activeClient.id, updated);
    setPostHeightInput('');
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient || !noteDraft.trim()) return;
    const note = await apiRequest<{ id: string; date: string; authorName: string; text: string }>(
      `/api/clients/${activeClient.id}/notes`,
      {
        method: 'POST',
        body: JSON.stringify({ text: noteDraft.trim() }),
      }
    );
    onNoteAdded(activeClient.id, note);
    setNoteDraft('');
  };

  const courseHeightDelta = useMemo(() => {
    if (!firstAnthro || !latestAnthro) return null;
    const startH = firstAnthro.heightBeforeCm || firstAnthro.heightCm;
    const currentH = latestAnthro.heightAfterCm ?? latestAnthro.heightBeforeCm ?? latestAnthro.heightCm;
    if (!startH || startH <= 0 || !currentH || currentH <= 0) return null;
    return Number((currentH - startH).toFixed(1));
  }, [firstAnthro, latestAnthro]);

  const modalHeightDelta =
    heightAfterCm.trim() && Number(heightAfterCm) > 0 && Number(heightBeforeCm) > 0
      ? Number((Number(heightAfterCm) - Number(heightBeforeCm)).toFixed(1))
      : null;

  const openExcelCsvModal = () => {
    setExportScope(selectedStudioId !== 'all' ? 'current' : 'all');
    setImportDefaultStudioId(selectedStudioId !== 'all' ? selectedStudioId : studios[0]?.id || '');
    setExportError('');
    setImportError('');
    setImportResult(null);
    setImportFile(null);
    setShowExcelCsvModal(true);
  };

  const handleDownloadClientsSpreadsheet = async (
    format: 'xlsx' | 'csv',
    isTemplate = false
  ) => {
    setExportBusy(isTemplate ? 'template' : format);
    setExportError('');
    try {
      const qs = new URLSearchParams();
      qs.set('format', format);
      if (isTemplate) {
        qs.set('template', '1');
      } else {
        qs.set('studioId', exportScope === 'current' && selectedStudioId !== 'all' ? selectedStudioId : 'all');
      }
      const token = getAuthToken();
      const res = await fetch(`/api/clients/export?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        const msg = await res.text();
        throw new Error(msg || `Ошибка выгрузки (${res.status})`);
      }
      const blob = await res.blob();
      const dateSlug = new Date().toISOString().slice(0, 10);
      const fileName = isTemplate
        ? `etalon-pravilo-clients-template.${format}`
        : `etalon-pravilo-clients-${dateSlug}.${format}`;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Не удалось выгрузить файл');
    } finally {
      setExportBusy('');
    }
  };

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Не удалось прочитать файл'));
        }
      };
      reader.onerror = () => reject(new Error('Ошибка чтения файла'));
      reader.readAsDataURL(file);
    });

  const handleImportClientsSpreadsheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) {
      setImportError('Выберите файл Excel (.xlsx, .xls) или CSV (.csv)');
      return;
    }
    setImportBusy(true);
    setImportError('');
    setImportResult(null);
    try {
      const fileBase64 = await readFileAsBase64(importFile);
      const res = await apiRequest<{
        ok: boolean;
        totalRows: number;
        createdCount: number;
        updatedCount: number;
        skippedCount: number;
        errors: string[];
      }>('/api/clients/import', {
        method: 'POST',
        body: JSON.stringify({
          fileName: importFile.name,
          fileBase64,
          duplicateMode: importDuplicateMode,
          defaultStudioId: importDefaultStudioId || studios[0]?.id,
        }),
      });
      setImportResult({
        totalRows: res.totalRows,
        createdCount: res.createdCount,
        updatedCount: res.updatedCount,
        skippedCount: res.skippedCount,
        errors: res.errors || [],
      });
      onClientsBulkChanged?.();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Ошибка импорта файла');
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Client List */}
      <div className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold">База клиентов ({filteredClients.length})</h3>
            <div className="flex items-center gap-1.5">
              {isOwner && (
                <button
                  type="button"
                  onClick={openExcelCsvModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium hover:opacity-85 cursor-pointer whitespace-nowrap shrink-0"
                  title="Импорт и экспорт базы клиентов в Excel или CSV"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Excel / CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAddClient(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Новый</span>
              </button>
            </div>
          </div>
          <input
            type="search"
            placeholder="Поиск по ФИО, телефону, email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px]">
            {(
              [
                ['all', 'Все'],
                ['active', 'Активные'],
                ['inactive', 'Не ходят'],
              ] as const
            ).map(([sk, sl]) => (
              <button
                key={sk}
                type="button"
                onClick={() => setStatusFilter(sk)}
                className={`py-1 rounded font-medium cursor-pointer ${
                  statusFilter === sk
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                {sl}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[640px] overflow-y-auto">
          {filteredClients.map((cl) => {
            const isSelected = cl.id === activeClient?.id;
            const st = studios.find((s) => s.id === cl.studioId);
            const isInactive = cl.clientStatus === 'inactive';
            const rowActiveSub = clientSubscriptions.find(
              (s) => s.clientId === cl.id && getSubscriptionStatusInfo(s).key === 'active'
            );
            const rowPendingSub = clientSubscriptions.find(
              (s) => s.clientId === cl.id && getSubscriptionStatusInfo(s).key === 'pending'
            );
            return (
              <button
                key={cl.id}
                type="button"
                onClick={() => {
                  setSelectedClientId(cl.id);
                  setPostHeightInput('');
                  setDirectHeightCm('');
                }}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-cyan-50/70 dark:bg-cyan-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-3">
                  <ClientAvatar name={cl.name} avatarUrl={cl.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold truncate">{cl.name}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[10px] font-medium ${
                            isInactive
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {isInactive ? 'Не ходит' : 'Активный'}
                        </span>
                        <span className="text-xs font-mono text-slate-500 tabular-nums">
                          {cl.totalSessions} сес.
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mt-0.5">
                      <span className="truncate">
                        {formatPhonesInline(cl, 'Без тел.')} · {st?.name || 'Студия'}
                      </span>
                      {rowPendingSub ? (
                        <span className="text-[10px] font-mono font-semibold text-amber-600 dark:text-amber-400 shrink-0 tabular-nums">
                          ◷ Запрос ({rowPendingSub.type === 'certificate' ? 'Серт.' : 'Абон.'})
                        </span>
                      ) : rowActiveSub ? (
                        <span className="text-[10px] font-mono font-semibold text-cyan-700 dark:text-cyan-400 shrink-0 tabular-nums">
                          {rowActiveSub.type === 'certificate' ? 'Серт.' : 'Абон.'}{' '}
                          {rowActiveSub.remainingSessions}/{rowActiveSub.totalSessions}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Client Profile Details */}
      {activeClient && (
        <div className="lg:col-span-8 space-y-5">
          {/* Header Card */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            {/* Tier 1: Identity, Contacts & Primary Session Actions */}
            <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <ClientAvatar
                    name={activeClient.name}
                    avatarUrl={activeClient.avatarUrl}
                    size="lg"
                  />
                  <div className="flex items-center gap-1">
                    <label
                      title="Загрузить фото клиента"
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                        headerAvatarBusy ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <ImagePlus className="w-3 h-3 text-cyan-600" />
                      <span>{headerAvatarBusy ? '...' : activeClient.avatarUrl ? 'Фото' : '+ Фото'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleQuickUploadClientAvatar}
                        className="hidden"
                      />
                    </label>
                    {activeClient.avatarUrl && (
                      <button
                        type="button"
                        disabled={headerAvatarBusy}
                        onClick={handleQuickRemoveClientAvatar}
                        title="Удалить фото"
                        className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-500 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                      {activeClient.name}
                    </h2>
                    <span
                      className={`text-xs font-semibold ${
                        activeClient.clientStatus === 'inactive'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {activeClient.clientStatus === 'inactive' ? 'Не ходит' : 'Активный'}
                    </span>
                    <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                    <span className="text-xs text-slate-500">
                      {activeClient.gender === 'female' ? 'Женский профиль' : 'Мужской профиль'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{formatPhonesInline(activeClient, 'Телефон не указан')}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{activeClient.email || 'E-mail не указан'}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MessageCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{activeClient.telegram || 'Telegram не указан'}</span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onBookClient?.(activeClient)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  <CalendarPlus className="w-3.5 h-3.5 text-cyan-600" />
                  <span>Записать на тренировку</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInSession(activeClient.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-cyan-500 whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Начать тренировку</span>
                </button>
              </div>
            </div>

            {/* Tier 2: Personal & Studio Info Grid (Birthdate, Studio, Trainer, Visits) */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 text-xs">
              <div>
                <div className="text-[11px] text-slate-500 mb-1 flex items-center gap-1">
                  <Cake className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
                  <span>Дата рождения</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={activeClient.birthDate || `${activeClient.birthYear || 1990}-05-14`}
                    onChange={(e) => handleUpdateBirthDate(e.target.value)}
                    className="px-2 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  {(() => {
                    const bStr = activeClient.birthDate || `${activeClient.birthYear || 1990}-05-14`;
                    const bYear = Number(bStr.slice(0, 4));
                    const age = bYear > 1900 ? Math.max(0, new Date().getFullYear() - bYear) : null;
                    return age !== null ? (
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        {age} лет
                      </span>
                    ) : null;
                  })()}
                </div>
                {(activeClient.birthDate || '').slice(5, 10) ===
                  `${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}` && (
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                    День рождения сегодня · Push отправлен
                  </div>
                )}
              </div>

              <div>
                <div className="text-[11px] text-slate-500 mb-1">Студия</div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {studios.find((s) => s.id === activeClient.studioId)?.name || 'Не указана'}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 mb-1">Ведущий тренер</div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {activeClient.assignedTrainerName || 'Не закреплён'}
                </div>
                {activeClient.guestTrainerIds && activeClient.guestTrainerIds.length > 0 && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                    Гостевой доступ: {activeClient.guestTrainerIds.length} трен.
                  </div>
                )}
              </div>

              <div>
                <div className="text-[11px] text-slate-500 mb-1">Посещения</div>
                <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {activeClient.totalSessions} сес.
                </div>
                {activeClient.lastVisitDate && (
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    Последний визит: {activeClient.lastVisitDate}
                  </div>
                )}
              </div>
            </div>

            {/* Subscription / Certificate Status Summary (Owner & Admin) */}
            {canManagePasses && (() => {
              const pendingPass = clientSubs.find((s) => getSubscriptionStatusInfo(s).key === 'pending');
              const activePass = clientSubs.find((s) => getSubscriptionStatusInfo(s).key === 'active');
              const displayPass = pendingPass || activePass || clientSubs[0];
              const info = displayPass ? getSubscriptionStatusInfo(displayPass) : null;
              return (
                <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {displayPass?.type === 'certificate' ? (
                      <Gift className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    ) : (
                      <Ticket className="w-4 h-4 text-cyan-600 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 space-y-0.5 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[11px] text-slate-500">Абонемент / сертификат:</span>
                        {displayPass && info ? (
                          <>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {displayPass.type === 'certificate' ? 'Сертификат' : 'Абонемент'} «{displayPass.planName}»
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                info.key === 'active'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : info.key === 'pending'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : info.key === 'expired'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : info.key === 'archived'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500'
                              }`}
                            >
                              · {info.label}
                            </span>
                          </>
                        ) : (
                          <span className="font-medium text-slate-500">Нет оформленного абонемента или сертификата</span>
                        )}
                      </div>
                      {displayPass && info && (
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Код: {displayPass.code} ·{' '}
                          {info.key === 'pending'
                            ? `запрос от ${displayPass.purchasedAt}`
                            : `до ${displayPass.expiresAt}`}
                          {displayPass.recipientName ? ` · Для: ${displayPass.recipientName}` : ''}
                          {clientSubs.length > 1 ? ` · Всего карт у клиента: ${clientSubs.length}` : ''}
                        </div>
                      )}
                      {displayPass?.requestNote && info?.key === 'pending' && (
                        <div className="text-[11px] text-amber-700 dark:text-amber-300">
                          Комментарий клиента: «{displayPass.requestNote}»
                        </div>
                      )}
                    </div>
                  </div>

                  {displayPass && info && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                      <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 font-mono tabular-nums">
                        <span>
                          <span className="text-slate-500">Всего: </span>
                          <strong className="text-slate-900 dark:text-white">{info.totalSessions}</strong>
                        </span>
                        <span>
                          <span className="text-slate-500">Пройдено: </span>
                          <strong className="text-slate-900 dark:text-white">{info.usedSessions}</strong>
                        </span>
                        <span>
                          <span className="text-slate-500">Осталось: </span>
                          <strong className="text-cyan-700 dark:text-cyan-400">{info.remainingSessions}</strong>
                        </span>
                      </div>
                      {info.key === 'pending' && (
                        <button
                          type="button"
                          disabled={busySubId === displayPass.id}
                          onClick={() => handleActivateClientSub(displayPass)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Активировать</span>
                        </button>
                      )}
                      {displayPass.type === 'certificate' && (
                        <button
                          type="button"
                          onClick={() => setPreviewCertSub(displayPass)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 text-xs font-medium hover:opacity-90 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Сертификат</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Tier 3: Profile Controls & Management Toolbar */}
            <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
                  <button
                    type="button"
                    onClick={() => handleToggleClientStatus('active')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      activeClient.clientStatus !== 'inactive'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    Активный
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleClientStatus('inactive')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      activeClient.clientStatus === 'inactive'
                        ? 'bg-amber-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    Не ходит
                  </button>
                </div>

                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
                  <button
                    type="button"
                    onClick={() => handleToggleGender('male')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      activeClient.gender !== 'female'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    Муж
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleGender('female')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      activeClient.gender === 'female'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    Жен
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openEditClientModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-cyan-600" />
                  <span>Редактировать данные</span>
                </button>
                {activeTrainers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowTransferModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-300 dark:border-cyan-800 bg-cyan-50/70 dark:bg-cyan-950/30 text-cyan-800 dark:text-cyan-200 text-xs font-semibold hover:opacity-90 whitespace-nowrap cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>Передать тренеру</span>
                  </button>
                )}
              </div>
            </div>

            {activeClient.handoverHistory && activeClient.handoverHistory.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500">
                  История передач и гостевых занятий в других студиях
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {activeClient.handoverHistory.slice(0, 5).map((h) => {
                    const toSt = studios.find((s) => s.id === h.toStudioId);
                    return (
                      <div
                        key={h.id}
                        className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2"
                      >
                        <span>
                          <strong className={h.mode === 'permanent' ? 'text-cyan-700 dark:text-cyan-300' : 'text-amber-700 dark:text-amber-300'}>
                            {h.mode === 'permanent' ? 'Передача' : 'Гостевое занятие'}
                          </strong>
                          {h.fromTrainerName ? ` от ${h.fromTrainerName}` : ''} →{' '}
                          <strong>{h.toTrainerName}</strong> ({toSt?.name || h.toStudioId})
                          {h.note ? ` · ${h.note}` : ''}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">{h.date}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Anamnesis & Client Medical Documents (MRI, Doctor Conclusions, etc.) */}
          <ClientAnamnesisSection
            client={activeClient}
            editable
            onClientUpdated={onClientUpdated}
          />

          {/* Latest Anthropometry */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Ruler className="w-4 h-4 text-cyan-600" />
                <h3 className="font-display text-base font-semibold">
                  Антропометрия
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono text-slate-500">
                {latestAnthro?.calibratedScale && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Калибровка OK
                  </span>
                )}
                {latestAnthro && <span>Замер: {latestAnthro.date}</span>}
                {latestAnthro && (
                  <button
                    type="button"
                    onClick={() => openEditAnthroModal(latestAnthro)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-sans font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Редактировать последний</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={openAnthroModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-sans font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Plus className="w-3 h-3 text-cyan-600" />
                  <span>Добавить замер</span>
                </button>
              </div>
            </div>

            {/* Direct Scale Capture Inside Anthropometry */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-cyan-600 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold">
                      Прямой замер с весов
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {liveSensors.scale.streaming
                        ? `Сигнал активен (${liveSensors.scale.lastPacketAt || 'live'}) · Встаньте на весы босиком`
                        : liveSensors.scale.standby
                        ? 'Весы в режиме ожидания — встаньте на платформу для автоматического замера'
                        : scaleDevice?.connected
                        ? 'Весы подключены — ожидание пакета взвешивания'
                        : liveSensors.scale.ready
                        ? `● Готов к работе (кэш: ${liveSensors.scale.cachedDeviceName || 'BLE-весы'})`
                        : 'Подключите реальные весы по Bluetooth и взвесьте клиента прямо в карте'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs">
                    <span className="text-slate-500">
                      {latestAnthro ? 'Последующие замеры (рост, см):' : 'Первое посещение (рост, см):'}
                    </span>
                    <input
                      type="number"
                      step="0.1"
                      min={100}
                      max={235}
                      placeholder={latestAnthro ? 'Рост до' : 'Первое посещение'}
                      value={directHeightCm}
                      onChange={(e) => setDirectHeightCm(e.target.value)}
                      className="w-28 px-2 py-1 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  {scaleDevice?.connected || liveSensors.scale.streaming || liveSensors.scale.standby ? (
                    <button
                      type="button"
                      disabled={bleBusy}
                      onClick={handleDisconnectScaleBle}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-white dark:hover:bg-slate-900 cursor-pointer disabled:opacity-50"
                    >
                      <BluetoothOff className="w-3.5 h-3.5" />
                      <span>Отключить</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {liveSensors.scale.ready && (
                        <button
                          type="button"
                          disabled={bleBusy}
                          onClick={handleConnectCachedScaleBle}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-medium hover:opacity-90 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {bleBusy
                              ? 'Подключение...'
                              : `Подключить (${liveSensors.scale.cachedDeviceName || 'кэш'})`}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={bleBusy}
                        onClick={() => scaleDevice && setShowNativeScaleModal(true)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50 ${
                          liveSensors.scale.ready
                            ? 'border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
                            : 'bg-slate-900 dark:bg-cyan-600 text-white hover:opacity-90'
                        }`}
                      >
                        <Bluetooth className="w-3.5 h-3.5" />
                        <span>{bleBusy && !liveSensors.scale.ready ? 'Поиск весов...' : 'Весы (Штатный BT)'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={bleBusy}
                        onClick={() => handleConnectScaleBle(false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-white dark:hover:bg-slate-900 cursor-pointer disabled:opacity-50"
                      >
                        <Bluetooth className="w-3.5 h-3.5" />
                        <span>Web BLE</span>
                      </button>
                      <button
                        type="button"
                        disabled={bleBusy}
                        title="Показать все BLE-устройства без фильтра"
                        onClick={() => handleConnectScaleBle(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-white dark:hover:bg-slate-900 cursor-pointer disabled:opacity-50"
                      >
                        <Bluetooth className="w-3.5 h-3.5" />
                        <span>Все BLE</span>
                      </button>
                      {liveSensors.scale.ready && (
                        <button
                          type="button"
                          disabled={bleBusy}
                          onClick={handleForgetScaleCache}
                          title="Очистить кэш IndexedDB для весов"
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-500 hover:bg-white dark:hover:bg-slate-900 cursor-pointer disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Сбросить</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {(!hwCaps.webBluetooth || hwCaps.inIframe) && !bleStatusMsg && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                  {hwCaps.inIframe
                    ? 'В окне предпросмотра Web BLE ограничен, поэтому используйте кнопку «Весы (Штатный BT)» (для ПК/Android) или откройте приложение в отдельной вкладке.'
                    : 'Для подключения без Web BLE используйте кнопку «Весы (Штатный BT)» в приложении ПК (Windows/macOS) или Android.'}
                </div>
              )}

              {bleStatusMsg && (
                <div
                  className={`p-2.5 rounded-lg text-xs border ${
                    bleStatusError
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                      : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {bleStatusMsg}
                </div>
              )}

              {liveScaleMetrics && (
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-cyan-200 dark:border-cyan-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                    <span className="font-bold text-sm text-cyan-700 dark:text-cyan-400">
                      {liveScaleMetrics.weightKg} кг
                    </span>
                    {liveScaleMetrics.bmi > 0 ? (
                      <>
                        <span>Жир {liveScaleMetrics.bodyFatPct}%</span>
                        <span>Мышцы {liveScaleMetrics.muscleMassKg} кг</span>
                        <span>Вода {liveScaleMetrics.waterPct}%</span>
                        <span>Висц. {liveScaleMetrics.visceralFatLevel}</span>
                        <span>BIA {liveScaleMetrics.impedanceOhm} Ω</span>
                        <span>Оценка {liveScaleMetrics.bodyScore}/100</span>
                      </>
                    ) : (
                      <>
                        <span>BIA {liveScaleMetrics.impedanceOhm} Ω</span>
                        <span className="font-sans text-slate-500">
                          Укажите рост (первое посещение) для ИМТ и состава тела
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={savingLiveScale}
                    onClick={handleSaveLiveScaleReading}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    {savingLiveScale ? 'Запись...' : 'Записать взвешивание в карту'}
                  </button>
                </div>
              )}
            </div>

            {latestAnthro ? (
              <>
                {/* Height Before / After Decompression Dynamics */}
                <div className="p-4 rounded-xl bg-cyan-50/60 dark:bg-cyan-950/20 border border-cyan-200/80 dark:border-cyan-900/50 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-cyan-950 dark:text-cyan-100">
                      Динамика роста (декомпрессия позвоночника до и после тренировок)
                    </div>
                    {courseHeightDelta !== null && (
                      <div className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>
                          Общий сдвиг с 1-го замера: {courseHeightDelta >= 0 ? '+' : ''}
                          {courseHeightDelta.toFixed(1)} см
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/80 border border-cyan-100 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Первое посещение</div>
                      <div className="font-mono text-base font-bold tabular-nums mt-0.5">
                        {(firstAnthro?.heightBeforeCm || firstAnthro?.heightCm || 0) > 0
                          ? `${(firstAnthro?.heightBeforeCm || firstAnthro?.heightCm || 0).toFixed(1)} см`
                          : 'Не указан'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/80 border border-cyan-100 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Последующие замеры (до)</div>
                      <div className="font-mono text-base font-bold tabular-nums mt-0.5">
                        {latestAnthro.heightBeforeCm > 0
                          ? `${latestAnthro.heightBeforeCm.toFixed(1)} см`
                          : 'Не указан'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/80 border border-cyan-100 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Последующие замеры (после)</div>
                      <div className="font-mono text-base font-bold tabular-nums mt-0.5 text-cyan-700 dark:text-cyan-400">
                        {latestAnthro.heightAfterCm ? `${latestAnthro.heightAfterCm.toFixed(1)} см` : 'Ожидает замера'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/80 border border-cyan-100 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Прирост за сессию (Δ)</div>
                      <div
                        className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                          typeof latestAnthro.heightDeltaCm === 'number' && latestAnthro.heightDeltaCm > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {typeof latestAnthro.heightDeltaCm === 'number'
                          ? `${latestAnthro.heightDeltaCm >= 0 ? '+' : ''}${latestAnthro.heightDeltaCm.toFixed(1)} см`
                          : '—'}
                      </div>
                    </div>
                  </div>

                  {latestAnthro.heightAfterCm === undefined && (
                    <form onSubmit={handleRecordPostHeight} className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-slate-600 dark:text-slate-300">
                        Ввести рост после тренировки для расчёта динамики:
                      </span>
                      <input
                        type="number"
                        step="0.1"
                        min={100}
                        max={235}
                        required
                        placeholder="Последующие замеры (см)"
                        value={postHeightInput}
                        onChange={(e) => setPostHeightInput(e.target.value)}
                        className="w-40 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-cyan-500 cursor-pointer"
                      >
                        Зафиксировать рост после
                      </button>
                    </form>
                  )}
                </div>

                {/* All 13+ Mi Body Composition Scale 2 Metrics with Zepp Life Color Scales & Explanations */}
                <MiScale2Breakdown
                  metrics={latestAnthro}
                  gender={activeClient.gender || 'male'}
                  ageYears={new Date().getFullYear() - (activeClient.birthYear || 1990)}
                  heightCm={latestAnthro.heightAfterCm ?? latestAnthro.heightBeforeCm ?? latestAnthro.heightCm ?? 0}
                />

                {/* B05 + Functional Indices */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <div className="text-[11px] text-slate-500">Давление (тонометр)</div>
                    <div className="font-mono text-base font-bold tabular-nums mt-0.5">
                      {latestAnthro.bpSys}/{latestAnthro.bpDia}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <div className="text-[11px] text-slate-500">Пульс покоя</div>
                    <div className="font-mono text-base font-bold tabular-nums mt-0.5">
                      {latestAnthro.pulseRest} уд/мин
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <div className="text-[11px] text-slate-500">Гибкость</div>
                    <div className="font-mono text-base font-bold tabular-nums mt-0.5">
                      {latestAnthro.flexibilityScore}/100
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <div className="text-[11px] text-slate-500">Индекс дискомфорта</div>
                    <div className="font-mono text-base font-bold tabular-nums mt-0.5">
                      {latestAnthro.painIndex}/10
                    </div>
                  </div>
                </div>

                {/* History Table */}
                {activeClient.anthropometry.length > 0 && (
                  <div className="overflow-x-auto pt-2">
                    <table className="w-full text-xs whitespace-nowrap">
                      <thead>
                        <tr className="text-slate-500 border-b border-slate-100 dark:border-slate-800 text-left">
                          <th className="py-1.5 pr-3 font-medium">Дата</th>
                          <th className="py-1.5 pr-3 font-medium">Рост до → после (Δ)</th>
                          <th className="py-1.5 pr-3 font-medium text-right">Вес</th>
                          <th className="py-1.5 pr-3 font-medium text-right">Жир</th>
                          <th className="py-1.5 pr-3 font-medium text-right">Мышцы</th>
                          <th className="py-1.5 pr-3 font-medium text-right">Вода</th>
                          <th className="py-1.5 pr-3 font-medium text-right">Висц.</th>
                          <th className="py-1.5 pr-3 font-medium text-right">BMR</th>
                          <th className="py-1.5 pr-3 font-medium text-right">Оценка</th>
                          <th className="py-1.5 pr-3 font-medium text-right">АД / Пульс</th>
                          <th className="py-1.5 font-medium text-right">Действия</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                        {activeClient.anthropometry
                          .slice()
                          .reverse()
                          .map((a) => {
                            const isConfirming = confirmDeleteAnthroId === a.id;
                            const isBusyDel = busyDeleteAnthroId === a.id;
                            return (
                              <tr key={a.id}>
                                <td className="py-1.5 pr-3">{a.date}</td>
                                <td className="py-1.5 pr-3">
                                  {a.heightBeforeCm > 0
                                    ? `${a.heightBeforeCm.toFixed(1)}${a.heightAfterCm ? ` → ${a.heightAfterCm.toFixed(1)}` : ''} см`
                                    : a.heightAfterCm
                                    ? `${a.heightAfterCm.toFixed(1)} см`
                                    : '—'}
                                  {typeof a.heightDeltaCm === 'number' && (
                                    <span className="ml-1.5 text-emerald-600 dark:text-emerald-400">
                                      ({a.heightDeltaCm >= 0 ? '+' : ''}
                                      {a.heightDeltaCm.toFixed(1)})
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 pr-3 text-right">{a.weightKg} кг</td>
                                <td className="py-1.5 pr-3 text-right">{a.bodyFatPct}%</td>
                                <td className="py-1.5 pr-3 text-right">{a.muscleMassKg} кг</td>
                                <td className="py-1.5 pr-3 text-right">{a.waterPct}%</td>
                                <td className="py-1.5 pr-3 text-right">{a.visceralFatLevel}</td>
                                <td className="py-1.5 pr-3 text-right">{a.bmrKcal}</td>
                                <td className="py-1.5 pr-3 text-right">{a.bodyScore}/100</td>
                                <td className="py-1.5 pr-3 text-right">
                                  {a.bpSys}/{a.bpDia} · {a.pulseRest}
                                </td>
                                <td className="py-1.5 text-right font-sans">
                                  {isConfirming ? (
                                    <span className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isBusyDel}
                                        onClick={() => handleDeleteAnthro(a.id)}
                                        className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-medium hover:opacity-90 cursor-pointer disabled:opacity-50"
                                      >
                                        {isBusyDel ? '...' : 'Удалить'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusyDel}
                                        onClick={() => setConfirmDeleteAnthroId(null)}
                                        className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[11px] cursor-pointer"
                                      >
                                        Отмена
                                      </button>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => openEditAnthroModal(a)}
                                        title="Редактировать замер"
                                        className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteAnthroId(a.id)}
                                        title="Удалить замер"
                                        className="p-1 rounded border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <div className="text-xs text-slate-500">Замеры ещё не добавлены.</div>
            )}
          </div>

          {/* Posture Laser Level & Photo Angle Before/After Assessment */}
          <PostureComparisonSection
            client={activeClient}
            editable
            onClientUpdated={onClientUpdated}
          />

          {/* Subscriptions & Session History */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <h3 className="font-display text-base font-semibold">Дневник прогресса и заметки тренера</h3>
              <form onSubmit={handleAddNote} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Добавить заметку о динамике..."
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-medium cursor-pointer"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Записать</span>
                </button>
              </form>
              <div className="space-y-2.5 max-h-56 overflow-y-auto pt-1">
                {activeClient.notes.map((n) => (
                  <div key={n.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs space-y-1">
                    <div className="text-slate-500 font-mono">
                      {n.date} · {n.authorName}
                    </div>
                    <div className="text-slate-800 dark:text-slate-200">{n.text}</div>
                  </div>
                ))}
                {!activeClient.notes.length && (
                  <div className="text-xs text-slate-500">Заметок пока нет.</div>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold">История тренировок и абонементы</h3>
                {clientSessions.length > 0 && (
                  <button
                    type="button"
                    disabled={clientSessions.length < 2}
                    onClick={() => setShowCompareModal(true)}
                    title={
                      clientSessions.length < 2
                        ? 'Для сравнения требуется минимум 2 сессии клиента'
                        : 'Сравнить графики тензодатчиков и миодатчиков двух сессий'
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-300 dark:border-cyan-800 bg-cyan-50/70 dark:bg-cyan-950/30 text-cyan-800 dark:text-cyan-200 text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <GitCompare className="w-3.5 h-3.5" />
                    <span>Сравнить 2 сессии</span>
                  </button>
                )}
              </div>
              {/* Client Subscriptions & Gift Certificates Breakdown */}
              <div className="space-y-2.5">
                {clientSubs.map((sub) => {
                  const info = getSubscriptionStatusInfo(sub);
                  const stName = studios.find((s) => s.id === sub.studioId)?.name;
                  const pct = Math.round((info.remainingSessions / info.totalSessions) * 100);
                  return (
                    <div
                      key={sub.id}
                      className={`p-3.5 rounded-lg border text-xs space-y-2 ${
                        info.key === 'pending'
                          ? 'border-amber-300 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20'
                          : info.key === 'active'
                          ? 'border-cyan-200 dark:border-cyan-900/60 bg-cyan-50/40 dark:bg-cyan-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              {sub.type === 'certificate' ? 'Подарочный сертификат' : 'Абонемент'}
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                info.key === 'active'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : info.key === 'pending'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : info.key === 'expired'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : info.key === 'archived'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500'
                              }`}
                            >
                              · {info.label}
                            </span>
                          </div>
                          <div className="font-semibold text-sm text-slate-900 dark:text-white mt-0.5">
                            {sub.planName}
                          </div>
                          <div className="text-slate-500 font-mono text-[11px] mt-0.5 tabular-nums">
                            Код: {sub.code} ·{' '}
                            {info.key === 'pending'
                              ? `запрос от ${sub.purchasedAt}`
                              : `${sub.purchasedAt} — ${sub.expiresAt}`}
                            {stName ? ` · ${stName}` : ''}
                          </div>
                          {sub.requestNote && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                              Комментарий клиента: «{sub.requestNote}»
                            </div>
                          )}
                          {sub.recipientName && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                              Получатель: {sub.recipientName}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {canManagePasses && info.key === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={busySubId === sub.id}
                                onClick={() => handleActivateClientSub(sub)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Активировать</span>
                              </button>
                              <button
                                type="button"
                                disabled={busySubId === sub.id}
                                onClick={() => handleRejectClientSub(sub)}
                                className="px-2 py-1 rounded-md border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-[11px] font-medium hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer disabled:opacity-50"
                              >
                                Отклонить
                              </button>
                            </>
                          )}
                          {sub.type === 'certificate' && (
                            <button
                              type="button"
                              onClick={() => setPreviewCertSub(sub)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-200 text-[11px] font-medium hover:opacity-90 cursor-pointer shrink-0"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Сертификат</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 font-mono tabular-nums pt-1">
                        <div className="px-2 py-1 rounded bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/60">
                          <span className="text-[10px] text-slate-500 block">Всего</span>
                          <span className="font-bold text-slate-900 dark:text-white">{info.totalSessions}</span>
                        </div>
                        <div className="px-2 py-1 rounded bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/60">
                          <span className="text-[10px] text-slate-500 block">Пройдено</span>
                          <span className="font-bold text-slate-900 dark:text-white">{info.usedSessions}</span>
                        </div>
                        <div className="px-2 py-1 rounded bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/60">
                          <span className="text-[10px] text-slate-500 block">Осталось</span>
                          <span className="font-bold text-cyan-700 dark:text-cyan-400">
                            {info.remainingSessions}
                          </span>
                        </div>
                      </div>

                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            info.key === 'pending'
                              ? 'bg-amber-500'
                              : 'bg-cyan-600 dark:bg-cyan-400'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {clientSubs.length === 0 && (
                  <div className="p-3 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    Абонементы и подарочные сертификаты клиенту не оформлялись.
                  </div>
                )}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                {clientSessions.map((ses) => (
                  <div key={ses.id} className="py-2.5 text-xs flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{ses.programTitle}</div>
                      <div className="text-slate-500">
                        {ses.startedAt.slice(0, 10)} · {ses.trainerName} · Симметрия {ses.avgSymmetryPct}%
                        {ses.heightBeforeCm && ses.heightAfterCm
                          ? ` · Рост ${ses.heightBeforeCm.toFixed(1)}→${ses.heightAfterCm.toFixed(1)} см`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="font-mono font-semibold tabular-nums text-right">
                        {ses.peakWinchKg.toFixed(1)} кг
                      </div>
                      <button
                        type="button"
                        onClick={() => setReportModalSession(ses)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium cursor-pointer"
                      >
                        <FileText className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                        <span>Отчёт</span>
                      </button>
                    </div>
                  </div>
                ))}
                {!clientSessions.length && (
                  <div className="text-xs text-slate-500 pt-2">История тренировок пока пуста.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Client */}
      {showAddClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateClient}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3.5 shadow-xl my-8"
          >
            <h3 className="font-display text-lg font-semibold">Новый клиент</h3>
            <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <ClientAvatar name={cName || 'Новый клиент'} avatarUrl={cAvatarUrl} size="lg" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5 text-cyan-600" />
                    <span>{cAvatarBusy ? 'Сжатие...' : cAvatarUrl ? 'Заменить фото' : 'Загрузить фото'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadNewClientAvatar}
                      className="hidden"
                    />
                  </label>
                  {cAvatarUrl && (
                    <button
                      type="button"
                      onClick={() => setCAvatarUrl('')}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Убрать</span>
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  placeholder="или ссылка на фото (https://...)"
                  value={cAvatarUrl.startsWith('data:') ? '' : cAvatarUrl}
                  onChange={(e) => setCAvatarUrl(e.target.value)}
                  className="w-full px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
            <input
              type="text"
              required
              placeholder="ФИО клиента"
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <MultiPhoneInput
              required
              phones={cPhones}
              onChange={setCPhones}
              label="Телефоны клиента"
              labelClassName="block text-[11px] font-medium text-slate-500 mb-1"
              inputClassName="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder="Telegram (@username)"
              value={cTg}
              onChange={(e) => setCTg(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="email"
              placeholder="Email"
              value={cEmail}
              onChange={(e) => setCEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Пол</label>
                <select
                  value={cGender}
                  onChange={(e) => setCGender(e.target.value as 'male' | 'female')}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="male">Мужской</option>
                  <option value="female">Женский</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Дата рождения</label>
                <input
                  type="date"
                  value={cBirthDate}
                  onChange={(e) => setCBirthDate(e.target.value)}
                  className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Студия</label>
                <select
                  value={cStudio}
                  onChange={(e) => setCStudio(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {studios.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>
            {activeTrainers.length > 0 && (
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Ведущий тренер</label>
                <select
                  value={cTrainerId}
                  onChange={(e) => setCTrainerId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Не закреплён</option>
                  {activeTrainers.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}
            <input
              type="text"
              placeholder="Цель тренировок"
              value={cGoal}
              onChange={(e) => setCGoal(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder="Противопоказания / особенности"
              value={cContra}
              onChange={(e) => setCContra(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddClient(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-cyan-600 text-white cursor-pointer"
              >
                Создать карту
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Edit Client Personal Data */}
      {showEditClient && activeClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEditClient}
            className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3.5 shadow-xl my-8"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-semibold">
                Редактировать личные данные клиента
              </h3>
              <button
                type="button"
                onClick={() => setShowEditClient(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <ClientAvatar name={editName || activeClient.name} avatarUrl={editAvatarUrl} size="lg" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5 text-cyan-600" />
                    <span>{editAvatarBusy ? 'Сжатие...' : editAvatarUrl ? 'Заменить фото' : 'Загрузить фото'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadEditClientAvatar}
                      className="hidden"
                    />
                  </label>
                  {editAvatarUrl && (
                    <button
                      type="button"
                      onClick={() => setEditAvatarUrl('')}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Удалить фото</span>
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  placeholder="или ссылка на фото (https://...)"
                  value={editAvatarUrl.startsWith('data:') ? '' : editAvatarUrl}
                  onChange={(e) => setEditAvatarUrl(e.target.value)}
                  className="w-full px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">ФИО клиента</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <MultiPhoneInput
              required
              phones={editPhones}
              onChange={setEditPhones}
              label="Телефоны"
              labelClassName="block text-[11px] font-medium text-slate-500 mb-1"
              inputClassName="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Telegram</label>
              <input
                type="text"
                placeholder="@username"
                value={editTg}
                onChange={(e) => setEditTg(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">E-mail</label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Пол</label>
                <select
                  value={editGender}
                  onChange={(e) => setEditGender(e.target.value as 'male' | 'female')}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="male">Мужской</option>
                  <option value="female">Женский</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Дата рождения</label>
                <input
                  type="date"
                  value={editBirthDate}
                  onChange={(e) => setEditBirthDate(e.target.value)}
                  className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Студия</label>
                <select
                  value={editStudio}
                  onChange={(e) => setEditStudio(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {studios.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Статус</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as ClientActivityStatus)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="active">Активный</option>
                  <option value="inactive">Не ходит</option>
                </select>
              </div>
            </div>

            {activeTrainers.length > 0 && (
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Ведущий тренер</label>
                <select
                  value={editTrainerId}
                  onChange={(e) => setEditTrainerId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Не закреплён</option>
                  {activeTrainers.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Цель тренировок</label>
              <input
                type="text"
                value={editGoal}
                onChange={(e) => setEditGoal(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Противопоказания / особенности</label>
              <input
                type="text"
                value={editContra}
                onChange={(e) => setEditContra(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {editError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {editError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEditClient(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-cyan-600 text-white cursor-pointer disabled:opacity-50"
              >
                {editSaving ? 'Сохранение...' : 'Сохранить изменения'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add / Edit Anthropometry (Height Before/After + Full Mi Body Composition Scale 2) */}
      {showAddAnthro && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
          onClick={() => {
            setShowAddAnthro(false);
            setEditingAnthroId(null);
          }}
        >
          <form
            onSubmit={handleSaveAnthro}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl flex flex-col overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h3 className="font-display text-lg font-semibold">
                {editingAnthroId
                  ? 'Редактировать замер антропометрии'
                  : 'Замер роста, веса и давления (тонометр)'}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {liveSensors.scale.rawWeightKg !== null && (
                  <button
                    type="button"
                    onClick={handlePullLiveScaleToModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold cursor-pointer"
                  >
                    <Bluetooth className="w-3.5 h-3.5" />
                    <span>Взять с весов BLE ({liveSensors.scale.rawWeightKg.toFixed(1)} кг)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRecalculateMiScale2}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-300 dark:border-cyan-800 text-cyan-800 dark:text-cyan-300 text-xs font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Калибровка и пересчёт состава тела</span>
                </button>
                <button
                  type="button"
                  aria-label="Закрыть"
                  onClick={() => {
                    setShowAddAnthro(false);
                    setEditingAnthroId(null);
                  }}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {anthroError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {anthroError}
                </div>
              )}

              {/* Date + Height Before / After */}
              <div className="p-3.5 rounded-lg bg-cyan-50/50 dark:bg-cyan-950/20 border border-cyan-200/80 dark:border-cyan-900/50 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold">Дата и замер роста (декомпрессия)</span>
                  <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => {
                        setPhase('before');
                        setHeightAfterCm('');
                      }}
                      className={`px-2.5 py-0.5 rounded font-medium cursor-pointer ${
                        phase === 'before' ? 'bg-slate-900 dark:bg-cyan-600 text-white' : 'text-slate-500'
                      }`}
                    >
                      До начала тренировки
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPhase('paired');
                      }}
                      className={`px-2.5 py-0.5 rounded font-medium cursor-pointer ${
                        phase === 'paired' ? 'bg-slate-900 dark:bg-cyan-600 text-white' : 'text-slate-500'
                      }`}
                    >
                      До + После тренировки
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium mb-1">Дата замера</label>
                    <input
                      type="date"
                      required
                      value={anthroDate}
                      onChange={(e) => setAnthroDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium mb-1">
                      {!activeClient?.anthropometry.length && !editingAnthroId
                        ? 'Первое посещение (рост, см)'
                        : 'Последующие замеры (рост до, см)'}
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder={!activeClient?.anthropometry.length && !editingAnthroId ? 'Первое посещение' : 'Рост до'}
                      value={heightBeforeCm}
                      onChange={(e) => setHeightBeforeCm(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium mb-1">Рост после (см, опц.)</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="После сессии"
                      value={heightAfterCm}
                      onChange={(e) => {
                        setHeightAfterCm(e.target.value);
                        if (e.target.value.trim()) setPhase('paired');
                      }}
                      className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="flex flex-col justify-end pb-1">
                    <span className="text-[11px] text-slate-500">Динамика за сессию</span>
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      {modalHeightDelta !== null
                        ? `${modalHeightDelta >= 0 ? '+' : ''}${modalHeightDelta.toFixed(1)} см`
                        : 'Фиксируется после виса'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Mi Body Composition Scale 2 Full Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium mb-1">Вес (кг)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={weightKg}
                    onChange={(e) => setWeightKg(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Жир (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={bodyFatPct}
                    onChange={(e) => setBodyFatPct(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Мышцы (кг)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={muscleMassKg}
                    onChange={(e) => setMuscleMassKg(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Вода (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={waterPct}
                    onChange={(e) => setWaterPct(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Белок (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={proteinPct}
                    onChange={(e) => setProteinPct(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Висц. жир (ур.)</label>
                  <input
                    type="number"
                    min={1}
                    max={59}
                    value={visceralFatLevel}
                    onChange={(e) => setVisceralFatLevel(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Костная масса (кг)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={boneMassKg}
                    onChange={(e) => setBoneMassKg(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">BMR (ккал)</label>
                  <input
                    type="number"
                    value={bmrKcal}
                    onChange={(e) => setBmrKcal(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Идеальный вес (кг)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={idealWeightKg}
                    onChange={(e) => setIdealWeightKg(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Метаб. возраст</label>
                  <input
                    type="number"
                    value={bodyAgeYears}
                    onChange={(e) => setBodyAgeYears(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Оценка тела (/100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={bodyScore}
                    onChange={(e) => setBodyScore(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Импеданс (Ω)</label>
                  <input
                    type="number"
                    value={impedanceOhm}
                    onChange={(e) => setImpedanceOhm(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div className="col-span-2">
                  <label className="block text-[11px] font-medium mb-1">Тип тела (Mi Scale 2)</label>
                  <select
                    value={bodyType}
                    onChange={(e) => setBodyType(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {BODY_TYPES.map((bt) => (
                      <option key={bt} value={bt}>{bt}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Баланс (сек)</label>
                  <input
                    type="number"
                    value={balanceTestSec}
                    onChange={(e) => setBalanceTestSec(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">АД Верх.</label>
                  <input
                    type="number"
                    value={bpSys}
                    onChange={(e) => setBpSys(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">АД Нижн.</label>
                  <input
                    type="number"
                    value={bpDia}
                    onChange={(e) => setBpDia(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Пульс</label>
                  <input
                    type="number"
                    value={pulseRest}
                    onChange={(e) => setPulseRest(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium mb-1">Индекс гибкости (0–100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={flexibility}
                    onChange={(e) => setFlexibility(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Уровень дискомфорта (0–10)</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={painIndex}
                    onChange={(e) => setPainIndex(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium mb-1">Примечание / комментарий к замеру</label>
                <input
                  type="text"
                  value={anthroNotes}
                  onChange={(e) => setAnthroNotes(e.target.value)}
                  placeholder="Опционально — заполнится автоматически, если оставить пустым"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900">
              <button
                type="button"
                disabled={anthroSaving}
                onClick={() => {
                  setShowAddAnthro(false);
                  setEditingAnthroId(null);
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={anthroSaving}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-cyan-600 text-white cursor-pointer disabled:opacity-50"
              >
                {anthroSaving
                  ? 'Сохранение...'
                  : editingAnthroId
                  ? 'Сохранить изменения'
                  : 'Сохранить замер'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showCompareModal && activeClient && (
        <SessionComparisonModal
          clientName={activeClient.name}
          sessions={clientSessions}
          onClose={() => setShowCompareModal(false)}
        />
      )}

      {reportModalSession && (
        <SessionReportModal
          session={reportModalSession}
          studio={studios.find((s) => s.id === reportModalSession.studioId)}
          onClose={() => setReportModalSession(null)}
        />
      )}

      {showTransferModal && activeClient && (
        <ClientTransferModal
          client={activeClient}
          studios={studios}
          users={users}
          currentUser={currentUser}
          onClose={() => setShowTransferModal(false)}
          onTransferred={(res) => {
            onClientUpdated(res.client);
            onClientTransferred?.(res);
          }}
        />
      )}
      {showNativeScaleModal && scaleDevice && (
        <NativeBluetoothModal
          device={scaleDevice}
          titleOverride="Подключение весов через штатный Bluetooth (ПК / Android)"
          onClose={() => setShowNativeScaleModal(false)}
          onSelectDevice={async (sel) => {
            setShowNativeScaleModal(false);
            await handleConnectScaleNative(sel);
          }}
        />
      )}

      {previewCertSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold">{previewCertSub.planName}</h3>
                <div className="text-xs text-slate-500">
                  Клиент: {previewCertSub.clientName} · Осталось {previewCertSub.remainingSessions} из{' '}
                  {previewCertSub.totalSessions}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCertSub(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <GiftCertificateCard
              title={previewCertSub.planName}
              sessionsCount={previewCertSub.totalSessions}
              remainingSessions={previewCertSub.remainingSessions}
              priceRub={previewCertSub.priceRub}
              code={previewCertSub.code}
              expiresAt={previewCertSub.expiresAt}
              recipientName={previewCertSub.recipientName}
              giftMessage={previewCertSub.giftMessage}
              studioName={studios.find((s) => s.id === previewCertSub.studioId)?.name}
              design={previewCertSub.certificateDesign}
              downloadable
            />
          </div>
        </div>
      )}

      {showExcelCsvModal && isOwner && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto"
          onClick={() => setShowExcelCsvModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base sm:text-lg font-bold truncate">
                    Импорт и экспорт базы клиентов
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Доступно владельцу: выгрузка и загрузка таблиц Excel (.xlsx, .xls) и CSV
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExcelCsvModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Export Block */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold">Экспорт клиентов</div>
                {selectedStudioId !== 'all' && (
                  <select
                    value={exportScope}
                    onChange={(e) => setExportScope(e.target.value as 'all' | 'current')}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="all" className="bg-white dark:bg-slate-900">
                      Все студии ({clients.length})
                    </option>
                    <option value="current" className="bg-white dark:bg-slate-900">
                      Текущая студия ({studioClients.length})
                    </option>
                  </select>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportBusy !== ''}
                  onClick={() => handleDownloadClientsSpreadsheet('xlsx', false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportBusy === 'xlsx' ? 'Подготовка...' : 'Скачать Excel (.xlsx)'}</span>
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== ''}
                  onClick={() => handleDownloadClientsSpreadsheet('csv', false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:opacity-85 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportBusy === 'csv' ? 'Подготовка...' : 'Скачать CSV (.csv)'}</span>
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== ''}
                  onClick={() => handleDownloadClientsSpreadsheet('xlsx', true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:opacity-85 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{exportBusy === 'template' ? 'Загрузка...' : 'Шаблон Excel'}</span>
                </button>
              </div>
              {exportError && (
                <div className="text-xs text-rose-600 dark:text-rose-400">{exportError}</div>
              )}
            </div>

            {/* Import Block */}
            <form
              onSubmit={handleImportClientsSpreadsheet}
              className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="text-sm font-semibold">Импорт клиентов из файла</div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Поддерживаются колонки: <span className="font-medium text-slate-700 dark:text-slate-200">ФИО</span> (обязательно), Телефон, E-mail, Telegram, Пол, Дата рождения, Студия, Ведущий тренер, Статус, Цель тренировок, Ограничения.
              </p>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Файл (.xlsx, .xls или .csv)
                </label>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => {
                    setImportFile(e.target.files?.[0] || null);
                    setImportError('');
                    setImportResult(null);
                  }}
                  className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-200 dark:file:bg-slate-800 file:text-slate-800 dark:file:text-slate-100 file:font-medium cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    Студия по умолчанию
                  </label>
                  <select
                    value={importDefaultStudioId}
                    onChange={(e) => setImportDefaultStudioId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    {studios.map((s) => (
                      <option key={s.id} value={s.id} className="bg-white dark:bg-slate-900">
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    Совпадения (телефон / e-mail)
                  </label>
                  <select
                    value={importDuplicateMode}
                    onChange={(e) =>
                      setImportDuplicateMode(e.target.value as 'skip' | 'update' | 'create')
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="skip" className="bg-white dark:bg-slate-900">
                      Пропускать дубликаты
                    </option>
                    <option value="update" className="bg-white dark:bg-slate-900">
                      Обновлять существующих
                    </option>
                    <option value="create" className="bg-white dark:bg-slate-900">
                      Создавать как новых
                    </option>
                  </select>
                </div>
              </div>

              {importError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {importError}
                </div>
              )}

              {importResult && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 text-xs space-y-1.5 text-emerald-900 dark:text-emerald-200">
                  <div className="font-semibold">
                    Импорт завершён (строк: {importResult.totalRows}): создано {importResult.createdCount}, обновлено {importResult.updatedCount}, пропущено {importResult.skippedCount}.
                  </div>
                  {importResult.errors.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300 max-h-24 overflow-y-auto">
                      {importResult.errors.map((errItem, idx) => (
                        <li key={idx}>{errItem}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowExcelCsvModal(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
                >
                  Закрыть
                </button>
                <button
                  type="submit"
                  disabled={importBusy || !importFile}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{importBusy ? 'Импортируем...' : 'Импортировать клиентов'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
