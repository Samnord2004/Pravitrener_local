import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Sun,
  Moon,
  Shield,
  UserPlus,
  KeyRound,
  Palette,
  Mail,
  CheckCircle2,
  UserX,
  UserCheck,
  RefreshCw,
  Download,
  Globe,
  Monitor,
  Copy,
  Check,
  ImagePlus,
  Trash2,
  UserCog,
  Pencil,
  BellRing,
  Smartphone,
  Layers,
  Sparkles,
} from 'lucide-react';
import type {
  BrandAboutInfo,
  ClientProfile,
  EmploymentStatus,
  Studio,
  StudioStyleTheme,
  SystemSecuritySettings,
  TrainerPublicProfile,
  UserAccount,
  UserRole,
} from '../types';
import { apiRequest, getAuthToken, setAuthToken } from '../utils/api';
import { DEFAULT_BRAND_ABOUT } from '../utils/brandAbout';
import { BACKGROUND_PRESETS, STYLE_THEME_OPTIONS } from '../utils/themes';
import { PWAInstallButton } from './PWAInstallButton';
import { TrainerProfileEditorForm } from './TrainerProfileCard';
import { BrandAboutEditorModal } from './BrandAboutEditorModal';
import { MultiPhoneInput } from './MultiPhoneInput';
import {
  buildPhonePayload,
  formatPhonesInline,
  normalizePhoneList,
} from '../utils/phoneFormat';
import { AndroidAppsModal } from './AndroidAppsModal';
import {
  getNotificationPermissionState,
  isStaffRole,
  requestStaffPushPermission,
  showStaffSystemNotification,
  type StaffPushPermissionState,
} from '../utils/staffNotifications';

interface ProfileSettingsModalProps {
  currentUser: UserAccount;
  users: UserAccount[];
  studios: Studio[];
  clientProfile?: ClientProfile;
  brandAbout?: BrandAboutInfo;
  theme: 'light' | 'dark';
  styleTheme: StudioStyleTheme;
  bgImage: string;
  bgOpacity: number;
  blockOpacity: number;
  blockGlare: boolean;
  isCustomBlockAppearance?: boolean;
  onToggleTheme: (t: 'light' | 'dark') => void;
  onSelectStyleTheme: (s: StudioStyleTheme) => void;
  onChangeBgImage: (url: string) => void;
  onChangeBgOpacity: (opacity: number) => void;
  onChangeBlockOpacity: (opacity: number) => void;
  onToggleBlockGlare: (glare: boolean) => void;
  onResetBlockAppearance: () => void;
  onCurrentUserUpdated: (u: UserAccount) => void;
  onClientUpdated?: (c: ClientProfile) => void;
  onBrandAboutUpdated?: (b: BrandAboutInfo) => void;
  onUserCreated: (u: UserAccount) => void;
  onUserUpdated: (u: UserAccount) => void;
  onPushPermissionChange?: (perm: StaffPushPermissionState) => void;
  publicDomainUrl?: string;
  onPublicDomainUpdated?: (url: string) => void;
  onClose: () => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Владелец сети (полный доступ)',
  admin: 'Администратор студии',
  trainer: 'Тренер',
  client: 'Клиент',
};

const ROLE_SHORT: Record<UserRole, string> = {
  owner: 'Владелец',
  admin: 'Админ',
  trainer: 'Тренер',
  client: 'Клиент',
};

interface LocalInstallerAsset {
  fileName: string;
  platform: 'mac-arm64' | 'win-x64';
  ext: 'dmg' | 'exe';
  sizeBytes: number;
  downloadUrl: string;
}

interface SystemInfoResponse {
  appName: string;
  version: string;
  commitHash: string;
  hasGit: boolean;
  nodeVersion: string;
  platform: string;
  arch?: string;
  uptimeSec: number;
  port: number;
  localInstallers?: LocalInstallerAsset[];
  systemSettings: SystemSecuritySettings;
}

interface UpdateCheckResponse {
  currentVersion?: string;
  currentCommit?: string;
  remoteCommit?: string;
  remoteCommitMsg?: string;
  remoteCommitDate?: string;
  updateAvailable: boolean;
  commitsBehind?: number;
  checkedAt: string;
  hasGit?: boolean;
  githubRepo?: string;
  githubBranch?: string;
  latestReleaseTag?: string;
  latestReleaseUrl?: string;
  latestDmgUrl?: string;
  latestDmgName?: string;
  latestExeUrl?: string;
  latestExeName?: string;
  localInstallers?: LocalInstallerAsset[];
  message: string;
}

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  currentUser,
  users,
  studios,
  clientProfile,
  brandAbout,
  theme,
  styleTheme,
  bgImage,
  bgOpacity,
  blockOpacity,
  blockGlare,
  isCustomBlockAppearance,
  onToggleTheme,
  onSelectStyleTheme,
  onChangeBgImage,
  onChangeBgOpacity,
  onChangeBlockOpacity,
  onToggleBlockGlare,
  onResetBlockAppearance,
  onCurrentUserUpdated,
  onClientUpdated,
  onBrandAboutUpdated,
  onUserCreated,
  onUserUpdated,
  onPushPermissionChange,
  publicDomainUrl,
  onPublicDomainUpdated,
  onClose,
}) => {
  const isOwnerOrAdmin = currentUser.role === 'owner' || currentUser.role === 'admin';
  const isOwner = currentUser.role === 'owner';
  const isStaff = isStaffRole(currentUser.role);
  const [pushPerm, setPushPerm] = useState<StaffPushPermissionState>(() =>
    getNotificationPermissionState()
  );
  const [pushTestMsg, setPushTestMsg] = useState('');
  const [showAndroidHub, setShowAndroidHub] = useState(false);

  const [tab, setTab] = useState<'profile' | 'staff' | 'system'>('profile');
  const [showBrandingEditor, setShowBrandingEditor] = useState(false);
  const [bgUrlInput, setBgUrlInput] = useState(() =>
    bgImage && !bgImage.startsWith('data:') ? bgImage : ''
  );
  const [bgMsg, setBgMsg] = useState('');

  // Own Personal Profile Data
  const [myLogin, setMyLogin] = useState(currentUser.login || '');
  const [myName, setMyName] = useState(currentUser.name || '');
  const [myPhones, setMyPhones] = useState<string[]>(() => {
    const list = normalizePhoneList(currentUser.phone, currentUser.phones);
    return list.length > 0 ? list : [''];
  });
  const [myTelegram, setMyTelegram] = useState(currentUser.telegramHandle || '');
  const [myStudioId, setMyStudioId] = useState(currentUser.studioId || studios[0]?.id || '');
  const [myGender, setMyGender] = useState<'male' | 'female'>(clientProfile?.gender || 'male');
  const [myBirthDate, setMyBirthDate] = useState(clientProfile?.birthDate || '');
  const [myGoal, setMyGoal] = useState(clientProfile?.goal || '');
  const [myContra, setMyContra] = useState(clientProfile?.contraindications || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [myTrainerSaving, setMyTrainerSaving] = useState(false);
  const [myTrainerMsg, setMyTrainerMsg] = useState('');

  // Own E-mail & Verification
  const [myEmail, setMyEmail] = useState(currentUser.email || '');
  const [emailCodeInput, setEmailCodeInput] = useState('');
  const [emailVerifyStep, setEmailVerifyStep] = useState(false);
  const [emailMsg, setEmailMsg] = useState('');

  // Own Password
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdMessage, setPwdMessage] = useState('');

  // Staff Management (Owner / Admin)
  const [staffFilter, setStaffFilter] = useState<'all' | 'working' | 'pending' | 'fired'>('all');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPwdInput, setResetPwdInput] = useState('');
  const [resetSendEmail, setResetSendEmail] = useState(true);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserLogin, setEditUserLogin] = useState('');
  const [editUserName, setEditUserName] = useState('');
  const [editUserPhones, setEditUserPhones] = useState<string[]>(['']);
  const [editUserEmail, setEditUserEmail] = useState('');
  const [editUserTg, setEditUserTg] = useState('');
  const [editUserStudioId, setEditUserStudioId] = useState('');
  const [editUserRole, setEditUserRole] = useState<UserRole>('trainer');
  const [editTrainerProfileUserId, setEditTrainerProfileUserId] = useState<string | null>(null);
  const [editTrainerProfileSaving, setEditTrainerProfileSaving] = useState(false);
  const [staffActionMsg, setStaffActionMsg] = useState('');

  // Create Staff/Client User (Owner/Admin)
  const [uLogin, setULogin] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uName, setUName] = useState('');
  const [uPhones, setUPhones] = useState<string[]>(['']);
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<UserRole>('trainer');
  const [uStudioId, setUStudioId] = useState(
    currentUser.role === 'admin' && currentUser.studioId
      ? currentUser.studioId
      : studios[0]?.id || ''
  );
  const [userMsg, setUserMsg] = useState('');

  // System Updates, Desktop & Domain (Owner only)
  const [sysInfo, setSysInfo] = useState<SystemInfoResponse | null>(null);
  const [sysSettings, setSysSettings] = useState<SystemSecuritySettings>({
    requireEmailVerificationOnLogin: false,
    domainUrl: '',
    tunnelMode: 'cloudflare',
    autoCheckUpdates: true,
    releaseChannel: 'stable',
    githubRepo: '',
    githubBranch: 'main',
  });
  const [updateCheckResult, setUpdateCheckResult] = useState<UpdateCheckResponse | null>(null);
  const [desktopAppVersion, setDesktopAppVersion] = useState<string>('');
  const [desktopReleaseBusy, setDesktopReleaseBusy] = useState(false);
  const [sysBusy, setSysBusy] = useState(false);
  const [sysMsg, setSysMsg] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (isOwner && tab === 'system' && !sysInfo) {
      apiRequest<SystemInfoResponse>('/api/system/info')
        .then((res) => {
          setSysInfo(res);
          setSysSettings(res.systemSettings);
        })
        .catch(() => undefined);
    }
    if (tab === 'system' && typeof window !== 'undefined' && window.praviloDesktop?.getAppInfo) {
      window.praviloDesktop
        .getAppInfo()
        .then((info) => setDesktopAppVersion(info?.version || ''))
        .catch(() => undefined);
    }
  }, [isOwner, tab, sysInfo]);

  const handleSavePersonalProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileSaving(true);
    try {
      const res = await apiRequest<{ user: UserAccount; client?: ClientProfile | null }>(
        '/api/auth/profile',
        {
          method: 'PATCH',
          body: JSON.stringify({
            login: myLogin.trim(),
            name: myName.trim(),
            ...buildPhonePayload(myPhones),
            email: myEmail.trim(),
            telegramHandle: myTelegram.trim(),
            ...(myStudioId ? { studioId: myStudioId } : {}),
            ...(clientProfile
              ? {
                  gender: myGender,
                  birthDate: myBirthDate,
                  goal: myGoal.trim(),
                  contraindications: myContra.trim(),
                }
              : {}),
          }),
        }
      );
      setMyLogin(res.user.login);
      const savedPhones = normalizePhoneList(res.user.phone, res.user.phones);
      setMyPhones(savedPhones.length > 0 ? savedPhones : ['']);
      onCurrentUserUpdated(res.user);
      onUserUpdated(res.user);
      if (res.client) onClientUpdated?.(res.client);
      setProfileMsg('Личные данные успешно обновлены.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Ошибка сохранения личных данных');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSaveMyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailMsg('');
    try {
      const res = await apiRequest<{ user: UserAccount; client?: ClientProfile | null }>(
        '/api/auth/profile',
        {
          method: 'PATCH',
          body: JSON.stringify({ email: myEmail.trim() }),
        }
      );
      onCurrentUserUpdated(res.user);
      onUserUpdated(res.user);
      if (res.client) onClientUpdated?.(res.client);
      setEmailMsg('E-mail сохранён. Теперь можно запросить код подтверждения.');
    } catch (err) {
      setEmailMsg(err instanceof Error ? err.message : 'Ошибка сохранения E-mail');
    }
  };

  const handleRequestEmailVerify = async () => {
    setEmailMsg('');
    try {
      const res = await apiRequest<{
        ok: boolean;
        sentViaSmtp: boolean;
        message: string;
      }>('/api/auth/request-email-code', {
        method: 'POST',
        body: JSON.stringify({ email: myEmail.trim(), purpose: 'verify_email' }),
      });
      setEmailMsg(res.message);
      if (res.sentViaSmtp) {
        setEmailVerifyStep(true);
      }
    } catch (err) {
      setEmailMsg(err instanceof Error ? err.message : 'Ошибка отправки кода');
    }
  };

  const handleConfirmEmailVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailMsg('');
    try {
      const res = await apiRequest<{ ok: boolean; user: UserAccount }>(
        '/api/auth/confirm-email',
        {
          method: 'POST',
          body: JSON.stringify({ code: emailCodeInput }),
        }
      );
      onCurrentUserUpdated(res.user);
      onUserUpdated(res.user);
      setEmailVerifyStep(false);
      setEmailCodeInput('');
      setEmailMsg('E-mail успешно подтверждён.');
    } catch (err) {
      setEmailMsg(err instanceof Error ? err.message : 'Неверный код');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMessage('');
    try {
      const res = await apiRequest<{ ok: boolean; token?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPwd, newPassword: newPwd }),
      });
      if (res.token) setAuthToken(res.token);
      setPwdMessage('Пароль успешно обновлён.');
      setCurPwd('');
      setNewPwd('');
    } catch (err) {
      setPwdMessage(err instanceof Error ? err.message : 'Ошибка смены пароля');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserMsg('');
    try {
      const created = await apiRequest<UserAccount>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          login: uLogin.trim(),
          password: uPassword,
          name: uName.trim(),
          ...buildPhonePayload(uPhones),
          email: uEmail.trim(),
          role: uRole,
          studioId: uStudioId || null,
        }),
      });
      onUserCreated(created);
      setUserMsg(`Учётная запись «${created.login}» (${ROLE_SHORT[created.role]}) создана.`);
      setULogin('');
      setUPassword('');
      setUName('');
      setUPhones(['']);
      setUEmail('');
    } catch (err) {
      setUserMsg(err instanceof Error ? err.message : 'Ошибка создания аккаунта');
    }
  };

  const handleToggleEmploymentStatus = async (u: UserAccount) => {
    setStaffActionMsg('');
    const currentStatus: EmploymentStatus =
      u.employmentStatus === 'fired' || !u.active ? 'fired' : 'working';
    const nextStatus: EmploymentStatus = currentStatus === 'working' ? 'fired' : 'working';
    try {
      const updated = await apiRequest<UserAccount>(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ employmentStatus: nextStatus }),
      });
      onUserUpdated(updated);
      setStaffActionMsg(
        nextStatus === 'fired'
          ? `Пользователь ${updated.name} заблокирован (уволен) — доступ закрыт, учётная запись сохранена в базе.`
          : `Доступ пользователя ${updated.name} восстановлен (статус: Работает${updated.ownerApproved === false ? ', ожидает подтверждения владельца' : ''}).`
      );
    } catch (err) {
      setStaffActionMsg(err instanceof Error ? err.message : 'Ошибка смены статуса');
    }
  };

  const handleToggleOwnerApproval = async (u: UserAccount) => {
    setStaffActionMsg('');
    const nextApproved = u.ownerApproved === false;
    try {
      const updated = await apiRequest<UserAccount>(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ownerApproved: nextApproved }),
      });
      onUserUpdated(updated);
      setStaffActionMsg(
        nextApproved
          ? `Владелец подтвердил допуск сотрудника ${updated.name} к приложению.`
          : `Подтверждение доступа сотрудника ${updated.name} отозвано владельцем.`
      );
    } catch (err) {
      setStaffActionMsg(err instanceof Error ? err.message : 'Ошибка изменения подтверждения');
    }
  };

  const openEditUserRow = (u: UserAccount) => {
    if (editingUserId === u.id) {
      setEditingUserId(null);
      return;
    }
    setEditingUserId(u.id);
    setEditUserLogin(u.login || '');
    setEditUserName(u.name || '');
    const uList = normalizePhoneList(u.phone, u.phones);
    setEditUserPhones(uList.length > 0 ? uList : ['']);
    setEditUserEmail(u.email || '');
    setEditUserTg(u.telegramHandle || '');
    setEditUserStudioId(u.studioId || '');
    setEditUserRole(u.role);
  };

  const handleSaveEditedUser = async (u: UserAccount) => {
    setStaffActionMsg('');
    try {
      const updated = await apiRequest<UserAccount>(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          login: editUserLogin.trim(),
          name: editUserName.trim(),
          ...buildPhonePayload(editUserPhones),
          email: editUserEmail.trim(),
          telegramHandle: editUserTg.trim(),
          studioId: editUserStudioId || null,
          ...(isOwner && u.id !== currentUser.id ? { role: editUserRole } : {}),
        }),
      });
      onUserUpdated(updated);
      if (updated.id === currentUser.id) {
        onCurrentUserUpdated(updated);
        setMyLogin(updated.login);
      }
      setEditingUserId(null);
      setStaffActionMsg(`Данные пользователя ${updated.name} (${updated.login}) обновлены.`);
    } catch (err) {
      setStaffActionMsg(err instanceof Error ? err.message : 'Ошибка обновления данных пользователя');
    }
  };

  const handleSaveStaffTrainerProfile = async (
    u: UserAccount,
    nextProfile: TrainerPublicProfile
  ) => {
    setStaffActionMsg('');
    setEditTrainerProfileSaving(true);
    try {
      const updated = await apiRequest<UserAccount>(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ trainerProfile: nextProfile }),
      });
      onUserUpdated(updated);
      if (updated.id === currentUser.id) {
        onCurrentUserUpdated(updated);
      }
      setEditTrainerProfileUserId(null);
      setStaffActionMsg(`Анкета «О себе» для тренера ${updated.name} сохранена.`);
    } catch (err) {
      setStaffActionMsg(
        err instanceof Error ? err.message : 'Ошибка сохранения анкеты тренера'
      );
    } finally {
      setEditTrainerProfileSaving(false);
    }
  };

  const handleAdminResetPassword = async (u: UserAccount) => {
    setStaffActionMsg('');
    try {
      const res = await apiRequest<{
        ok: boolean;
        user: UserAccount;
        emailed: boolean;
        generatedPassword?: string;
      }>(`/api/users/${u.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({
          newPassword: resetPwdInput.trim() || undefined,
          sendEmail: resetSendEmail,
        }),
      });
      onUserUpdated(res.user);
      setResetTargetId(null);
      setResetPwdInput('');
      setStaffActionMsg(
        `Пароль для ${u.name} (${u.login}) сброшен.${
          res.generatedPassword ? ` Новый временный пароль: ${res.generatedPassword}.` : ''
        }${res.emailed ? ' Отправлено на E-mail.' : ''}`
      );
    } catch (err) {
      setStaffActionMsg(err instanceof Error ? err.message : 'Ошибка сброса пароля');
    }
  };

  const handleSaveSystemSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSysBusy(true);
    setSysMsg('');
    try {
      const updated = await apiRequest<SystemSecuritySettings>('/api/system/settings', {
        method: 'PATCH',
        body: JSON.stringify(sysSettings),
      });
      setSysSettings(updated);
      onPublicDomainUpdated?.(updated.domainUrl || '');
      setSysMsg('Настройки безопасности, домена и обновлений сохранены.');
    } catch (err) {
      setSysMsg(err instanceof Error ? err.message : 'Ошибка сохранения настроек');
    } finally {
      setSysBusy(false);
    }
  };

  const handleCheckUpdates = async () => {
    setSysBusy(true);
    setSysMsg('');
    try {
      const res = await apiRequest<UpdateCheckResponse>('/api/system/check-updates', {
        method: 'POST',
        body: JSON.stringify({
          githubRepo: sysSettings.githubRepo || '',
          githubBranch: sysSettings.githubBranch || 'main',
        }),
      });
      setUpdateCheckResult(res);
      setSysSettings((prev) => ({
        ...prev,
        githubRepo: res.githubRepo ?? prev.githubRepo,
        githubBranch: res.githubBranch ?? prev.githubBranch,
        latestReleaseTag: res.latestReleaseTag || prev.latestReleaseTag,
        latestReleaseUrl: res.latestReleaseUrl || prev.latestReleaseUrl,
        latestDmgUrl: res.latestDmgUrl || prev.latestDmgUrl,
        latestExeUrl: res.latestExeUrl || prev.latestExeUrl,
      }));
    } catch (err) {
      setSysMsg(err instanceof Error ? err.message : 'Ошибка проверки обновлений');
    } finally {
      setSysBusy(false);
    }
  };

  const handleApplyUpdate = async () => {
    setSysBusy(true);
    setSysMsg('');
    try {
      const res = await apiRequest<{
        ok: boolean;
        message: string;
        newCommit?: string;
        updatedAt?: string;
      }>('/api/system/apply-update', {
        method: 'POST',
        body: JSON.stringify({
          githubRepo: sysSettings.githubRepo || '',
          githubBranch: sysSettings.githubBranch || 'main',
        }),
      });
      setSysMsg(res.message);
      if (res.newCommit) {
        setSysInfo((prev) => (prev ? { ...prev, commitHash: res.newCommit! } : prev));
      }
      setUpdateCheckResult((prev) =>
        prev ? { ...prev, updateAvailable: false, message: res.message } : prev
      );
    } catch (err) {
      setSysMsg(err instanceof Error ? err.message : 'Не удалось применить обновление');
    } finally {
      setSysBusy(false);
    }
  };

  const handleDesktopGithubInstall = async (url?: string, fileName?: string) => {
    if (!url || !fileName) return;
    if (window.praviloDesktop?.downloadInstaller) {
      setDesktopReleaseBusy(true);
      setSysMsg('');
      try {
        const res = await window.praviloDesktop.downloadInstaller({ url, fileName });
        setSysMsg(`Установщик ${res.fileName} скачан и запущен (${res.savedPath}).`);
      } catch (err) {
        setSysMsg(err instanceof Error ? err.message : 'Ошибка загрузки установщика');
      } finally {
        setDesktopReleaseBusy(false);
      }
      return;
    }
    if (window.praviloDesktop?.openGithubUrl) {
      await window.praviloDesktop.openGithubUrl(url).catch(() => undefined);
    }
  };

  const handleDownloadLocalInstaller = async (inst: LocalInstallerAsset) => {
    setSysMsg('');
    try {
      const token = getAuthToken();
      const resp = await fetch(inst.downloadUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('Не удалось скачать файл установщика');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = inst.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setSysMsg(err instanceof Error ? err.message : 'Ошибка скачивания установщика');
    }
  };

  const handleDownloadBackup = async () => {
    setSysMsg('');
    try {
      const token = getAuthToken();
      const resp = await fetch('/api/system/backup', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('Не удалось скачать резервную копию');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `etalon-pravilo-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setSysMsg('Резервная копия базы данных скачана на устройство.');
    } catch (err) {
      setSysMsg(err instanceof Error ? err.message : 'Ошибка скачивания копии');
    }
  };

  const scopedUsers = useMemo(() => {
    if (currentUser.role === 'admin' && currentUser.studioId) {
      return users.filter(
        (u) => u.studioId === currentUser.studioId || u.id === currentUser.id
      );
    }
    return users;
  }, [users, currentUser.role, currentUser.studioId, currentUser.id]);

  const filteredUsers = scopedUsers.filter((u) => {
    const isFired = u.employmentStatus === 'fired' || !u.active;
    const isPending =
      !isFired && (u.role === 'admin' || u.role === 'trainer') && u.ownerApproved === false;
    if (staffFilter === 'working') return !isFired && !isPending;
    if (staffFilter === 'pending') return isPending;
    if (staffFilter === 'fired') return isFired;
    return true;
  });

  const cleanDomainHost = (sysSettings.domainUrl || 'https://studio.yourdomain.ru').replace(
    /\/$/,
    ''
  );
  const desktopLaunchCmd = `STUDIO_SERVER_URL="${cleanDomainHost}" npx electron desktop/main.cjs`;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4 overflow-hidden"
    >
      <div className="w-full max-w-3xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col rounded-xl st-surface border st-border shadow-xl overflow-hidden">
        {/* Sticky Modal Header */}
        <div className="shrink-0 flex items-center justify-between border-b st-border px-4 py-3.5 sm:px-6 sm:py-4 gap-3 st-surface">
          <div className="min-w-0">
            <h3 className="font-display text-base sm:text-lg font-semibold truncate">
              Настройки профиля, доступов и системы
            </h3>
            <p className="text-xs st-muted mt-0.5 truncate">
              {currentUser.name} · {ROLE_LABELS[currentUser.role]}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки"
            title="Закрыть"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border st-border hover:opacity-80 cursor-pointer shrink-0 text-xs font-medium"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Закрыть</span>
          </button>
        </div>

        {/* Sticky Navigation Tabs */}
        <div className="shrink-0 px-4 pt-3 pb-2 sm:px-6 border-b st-border st-surface">
          <div className="flex flex-wrap items-center gap-1 p-1 st-surface-muted rounded-lg border st-border w-fit max-w-full">
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                tab === 'profile' ? 'st-surface shadow-sm font-semibold' : 'st-muted'
              }`}
            >
              Профиль и оформление
            </button>
            {isOwnerOrAdmin && (
              <button
                type="button"
                onClick={() => setTab('staff')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  tab === 'staff' ? 'st-surface shadow-sm font-semibold' : 'st-muted'
                }`}
              >
                Персонал и доступы ({scopedUsers.length})
              </button>
            )}
            {isOwner && (
              <button
                type="button"
                onClick={() => setTab('system')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  tab === 'system' ? 'st-surface shadow-sm font-semibold' : 'st-muted'
                }`}
              >
                Обновления, Android, ПК и Домен
              </button>
            )}
          </div>
          {isOwnerOrAdmin && (
            <button
              type="button"
              onClick={() => setShowAndroidHub(true)}
              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border st-border st-surface-muted text-xs font-medium hover:opacity-90 cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5 st-accent-text" />
              <span>Приложения для Android (Админ / Тренер / Клиент)</span>
            </button>
          )}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">

        {/* TAB 1: PROFILE, PERSONAL DATA & APPEARANCE */}
        {tab === 'profile' && (
          <div className="space-y-5">
            {/* Personal Profile Details Form */}
            <form
              onSubmit={handleSavePersonalProfile}
              className="p-4 rounded-xl st-surface border st-border space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <UserCog className="w-4 h-4 st-accent-text" />
                  <span>Мои личные данные</span>
                </div>
                <span className="text-[11px] font-mono st-muted">Логин: {currentUser.login}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block st-muted mb-1">ФИО</label>
                  <input
                    type="text"
                    required
                    value={myName}
                    onChange={(e) => setMyName(e.target.value)}
                    placeholder="Иванов Иван Иванович"
                    className="w-full px-3 py-2 rounded-lg border st-border st-surface"
                  />
                </div>
                <div>
                  <label className="block st-muted mb-1">Индивидуальный логин (для входа)</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={myLogin}
                    onChange={(e) => setMyLogin(e.target.value)}
                    placeholder="Например: ivanov_studio"
                    className="w-full px-3 py-2 font-mono rounded-lg border st-border st-surface"
                  />
                </div>
                <div>
                  <MultiPhoneInput
                    phones={myPhones}
                    onChange={setMyPhones}
                    label="Телефоны"
                    labelClassName="block st-muted mb-1"
                    inputClassName="w-full px-3 py-2 rounded-lg border st-border st-surface text-xs"
                  />
                </div>
                <div>
                  <label className="block st-muted mb-1">E-mail</label>
                  <input
                    type="email"
                    value={myEmail}
                    onChange={(e) => setMyEmail(e.target.value)}
                    placeholder="name@etalon-pravilo.ru"
                    className="w-full px-3 py-2 rounded-lg border st-border st-surface"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block st-muted mb-1">Telegram (@username)</label>
                  <input
                    type="text"
                    value={myTelegram}
                    onChange={(e) => setMyTelegram(e.target.value)}
                    placeholder="@username"
                    className="w-full px-3 py-2 rounded-lg border st-border st-surface"
                  />
                </div>
              </div>

              {studios.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block st-muted mb-1">Основная студия</label>
                    <select
                      value={myStudioId}
                      onChange={(e) => setMyStudioId(e.target.value)}
                      disabled={currentUser.role === 'trainer' || currentUser.role === 'admin'}
                      className="w-full px-3 py-2 rounded-lg border st-border st-surface disabled:opacity-65"
                    >
                      {studios.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.city})
                        </option>
                      ))}
                    </select>
                  </div>
                  {clientProfile && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block st-muted mb-1">Пол</label>
                        <select
                          value={myGender}
                          onChange={(e) => setMyGender(e.target.value as 'male' | 'female')}
                          className="w-full px-2.5 py-2 rounded-lg border st-border st-surface"
                        >
                          <option value="male">Мужской</option>
                          <option value="female">Женский</option>
                        </select>
                      </div>
                      <div>
                        <label className="block st-muted mb-1">Дата рождения</label>
                        <input
                          type="date"
                          value={myBirthDate}
                          onChange={(e) => setMyBirthDate(e.target.value)}
                          className="w-full px-2 py-2 font-mono rounded-lg border st-border st-surface"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {clientProfile && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block st-muted mb-1">Цель тренировок</label>
                    <input
                      type="text"
                      value={myGoal}
                      onChange={(e) => setMyGoal(e.target.value)}
                      placeholder="Снятие зажимов, осанка, восстановление..."
                      className="w-full px-3 py-2 rounded-lg border st-border st-surface"
                    />
                  </div>
                  <div>
                    <label className="block st-muted mb-1">Особенности / ограничения</label>
                    <input
                      type="text"
                      value={myContra}
                      onChange={(e) => setMyContra(e.target.value)}
                      placeholder="Укажите травмы или ограничения"
                      className="w-full px-3 py-2 rounded-lg border st-border st-surface"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs st-accent-text">{profileMsg}</span>
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="px-4 py-2 rounded-lg st-accent-bg text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {profileSaving ? 'Сохранение...' : 'Сохранить личные данные'}
                </button>
              </div>
            </form>

            {currentUser.role === 'trainer' && (
              <div className="p-4 rounded-xl st-surface border st-border space-y-3">
                <div className="text-sm font-semibold">
                  Публичный профиль тренера («О себе» для клиентов)
                </div>
                <TrainerProfileEditorForm
                  initialProfile={currentUser.trainerProfile}
                  trainerName={currentUser.name}
                  saving={myTrainerSaving}
                  statusMessage={myTrainerMsg}
                  onSave={async (profile: TrainerPublicProfile) => {
                    setMyTrainerSaving(true);
                    setMyTrainerMsg('');
                    try {
                      const res = await apiRequest<{ user: UserAccount }>('/api/auth/profile', {
                        method: 'PATCH',
                        body: JSON.stringify({ trainerProfile: profile }),
                      });
                      onCurrentUserUpdated(res.user);
                      onUserUpdated(res.user);
                      setMyTrainerMsg('Публичный профиль тренера обновлён.');
                    } catch (err) {
                      setMyTrainerMsg(
                        err instanceof Error ? err.message : 'Ошибка сохранения профиля'
                      );
                    } finally {
                      setMyTrainerSaving(false);
                    }
                  }}
                />
              </div>
            )}

            {isStaff && (
              <div className="p-4 rounded-xl st-surface border st-border space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <BellRing className="w-4 h-4 st-accent-text" />
                    <span>Push-уведомления о новых бронированиях</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      pushPerm === 'granted'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : pushPerm === 'denied'
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    {pushPerm === 'granted'
                      ? 'Включены'
                      : pushPerm === 'denied'
                      ? 'Заблокированы в браузере'
                      : pushPerm === 'unsupported'
                      ? 'Не поддерживаются'
                      : 'Не настроены'}
                  </span>
                </div>
                <p className="st-muted leading-relaxed">
                  Оповещения о новых записях клиентов приходят мгновенно, даже когда вкладка
                  браузера свернута.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {pushPerm === 'default' && (
                    <button
                      type="button"
                      onClick={async () => {
                        setPushTestMsg('');
                        const res = await requestStaffPushPermission(currentUser.id);
                        setPushPerm(res);
                        onPushPermissionChange?.(res);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg st-accent-bg font-medium cursor-pointer"
                    >
                      <BellRing className="w-3.5 h-3.5" />
                      <span>Разрешить Push-уведомления</span>
                    </button>
                  )}
                  {pushPerm === 'granted' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await showStaffSystemNotification({
                          title: 'Тестовое уведомление · ЭТАЛОН ПРАВИЛО',
                          body: 'Оповещения о новых бронированиях настроены и работают в фоне.',
                          tag: `test-push-${Date.now()}`,
                        });
                        setPushTestMsg(
                          ok
                            ? 'Тестовое Push-уведомление отправлено.'
                            : 'Не удалось показать уведомление.'
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border st-border font-medium hover:opacity-85 cursor-pointer"
                    >
                      <BellRing className="w-3.5 h-3.5 st-accent-text" />
                      <span>Проверить уведомление</span>
                    </button>
                  )}
                  {pushPerm === 'denied' && (
                    <span className="text-[11px] st-muted">
                      Нажмите на значок настроек сайта слева от адресной строки браузера и
                      разрешите «Уведомления».
                    </span>
                  )}
                  {pushTestMsg && <span className="st-accent-text">{pushTestMsg}</span>}
                </div>
              </div>
            )}

            {/* Visual Theme, Cultural Style & PWA */}
            <div className="p-4 rounded-xl st-surface-muted border st-border space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold">Визуальное оформление интерфейса</div>
                  <div className="text-xs st-muted">
                    Переключение светлой/тёмной палитры и культурного стиля
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleTheme('light')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      theme === 'light' ? 'st-accent-bg' : 'st-surface border st-border'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    <span>Светлая</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleTheme('dark')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      theme === 'dark' ? 'st-accent-bg' : 'st-surface border st-border'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>Тёмная</span>
                  </button>
                  <PWAInstallButton compact />
                </div>
              </div>

              <div className="pt-3 border-t st-border space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Palette className="w-3.5 h-3.5 st-accent-text" />
                  <span>Цветовой, культурный стиль и шрифты студии</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {STYLE_THEME_OPTIONS.map((opt) => {
                    const active = styleTheme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onSelectStyleTheme(opt.id)}
                        className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                          active ? 'st-accent-soft border-current' : 'st-surface st-border hover:opacity-90'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-base font-bold leading-tight"
                            style={{ fontFamily: opt.fontDisplayPreview }}
                          >
                            {opt.name}
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            {opt.swatches.map((hex) => (
                              <span
                                key={hex}
                                className="w-3.5 h-3.5 rounded-sm border border-black/15"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </span>
                        </div>
                        <div className="text-[11px] st-muted mt-1">{opt.subtitle}</div>
                        <div className="text-[10px] font-medium st-accent-text mt-1">{opt.fontLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Background Image & Opacity Controls */}
              <div className="pt-3 border-t st-border space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <ImagePlus className="w-3.5 h-3.5 st-accent-text" />
                    <span>Фоновое изображение приложения и прозрачность</span>
                  </div>
                  {bgImage && (
                    <button
                      type="button"
                      onClick={() => {
                        onChangeBgImage('');
                        setBgUrlInput('');
                        setBgMsg('Фоновое изображение удалено');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border st-border st-surface text-[11px] text-rose-600 dark:text-rose-400 hover:opacity-85 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Убрать фон</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {BACKGROUND_PRESETS.map((preset) => {
                    const isSelected = bgImage === preset.url;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          onChangeBgImage(preset.url);
                          setBgUrlInput(preset.url);
                          setBgMsg(preset.url ? `Установлен фон: ${preset.label}` : 'Фон отключён');
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer border transition-colors ${
                          isSelected
                            ? 'st-accent-bg border-transparent'
                            : 'st-surface st-border hover:opacity-90'
                        }`}
                      >
                        {preset.url && (
                          <img
                            src={preset.url}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-5 h-3.5 rounded-sm object-cover border border-black/15 shrink-0"
                          />
                        )}
                        <span>{preset.label}</span>
                      </button>
                    );
                  })}

                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border st-border st-surface text-xs font-medium hover:opacity-90 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5 st-accent-text" />
                    <span>{bgImage ? 'Заменить с компьютера' : 'Загрузить с компьютера'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                          if (!dataUrl) return;
                          const img = new Image();
                          img.onload = () => {
                            const maxDim = 1920;
                            let w = img.naturalWidth || 1280;
                            let h = img.naturalHeight || 720;
                            if (w > maxDim || h > maxDim) {
                              const scale = maxDim / Math.max(w, h);
                              w = Math.round(w * scale);
                              h = Math.round(h * scale);
                            }
                            const canvas = document.createElement('canvas');
                            canvas.width = w;
                            canvas.height = h;
                            const ctx = canvas.getContext('2d');
                            if (ctx) {
                              ctx.drawImage(img, 0, 0, w, h);
                              const compressed = canvas.toDataURL('image/jpeg', 0.84);
                              onChangeBgImage(compressed);
                              setBgUrlInput('');
                              setBgMsg(`Загружено фоновое изображение: ${file.name}`);
                            } else {
                              onChangeBgImage(dataUrl);
                              setBgUrlInput('');
                              setBgMsg(`Загружено фоновое изображение: ${file.name}`);
                            }
                          };
                          img.onerror = () => {
                            onChangeBgImage(dataUrl);
                            setBgMsg(`Загружено изображение: ${file.name}`);
                          };
                          img.src = dataUrl;
                        };
                        reader.readAsDataURL(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={bgUrlInput}
                    onChange={(e) => setBgUrlInput(e.target.value)}
                    placeholder="Или вставьте URL / путь к изображению..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border st-border st-surface"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = bgUrlInput.trim();
                      onChangeBgImage(clean);
                      setBgMsg(clean ? 'Фоновое изображение обновлено' : 'Фон очищен');
                    }}
                    className="px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium cursor-pointer"
                  >
                    Применить
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="st-muted">Прозрачность фонового изображения</span>
                      <span className="font-mono font-bold tabular-nums">{Math.round(bgOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(bgOpacity * 100)}
                      onChange={(e) => onChangeBgOpacity(Number(e.target.value) / 100)}
                      className="w-full accent-current st-accent-text cursor-pointer"
                    />
                  </div>

                  {bgImage && (
                    <div className="w-24 h-14 rounded-lg border st-border overflow-hidden st-canvas shrink-0 relative">
                      <img
                        src={bgImage}
                        alt="Предпросмотр фона"
                        className="w-full h-full object-cover"
                        style={{ opacity: bgOpacity }}
                      />
                    </div>
                  )}
                </div>

                {bgMsg && <div className="text-[11px] st-accent-text">{bgMsg}</div>}

                {/* Block Opacity & Specular Glare Controls */}
                <div className="pt-3 border-t st-border space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Layers className="w-3.5 h-3.5 st-accent-text" />
                      <span>Прозрачность блоков, панелей и блики</span>
                    </div>
                    {isCustomBlockAppearance && (
                      <button
                        type="button"
                        onClick={onResetBlockAppearance}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border st-border st-surface text-[11px] st-muted hover:opacity-85 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Сбросить по стилю</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 space-y-2.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="st-muted">Непрозрачность блоков (стекло ↔ плотно)</span>
                          <span className="font-mono font-bold tabular-nums">
                            {Math.round(blockOpacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={12}
                          max={100}
                          step={1}
                          value={Math.round(blockOpacity * 100)}
                          onChange={(e) => onChangeBlockOpacity(Number(e.target.value) / 100)}
                          className="w-full accent-current st-accent-text cursor-pointer"
                        />
                        <div className="flex justify-between text-[10px] st-muted">
                          <span>12% — прозрачное стекло</span>
                          <span>100% — плотный фон</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-xs st-muted">
                          Зеркальные блики на блоках и кнопках
                        </span>
                        <button
                          type="button"
                          onClick={() => onToggleBlockGlare(!blockGlare)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                            blockGlare
                              ? 'st-accent-bg border-transparent'
                              : 'st-surface st-border st-muted hover:opacity-90'
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{blockGlare ? 'Блики включены' : 'Блики выключены'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Live Mini Preview of Block Transparency & Glare */}
                    <div
                      className="w-full sm:w-44 h-24 rounded-xl border st-border overflow-hidden shrink-0 relative p-2.5 flex items-center justify-center"
                      style={{
                        background:
                          theme === 'dark'
                            ? 'radial-gradient(circle at 20% 20%, rgba(14,165,233,0.45), transparent 60%), radial-gradient(circle at 85% 80%, rgba(99,102,241,0.45), transparent 60%), #091326'
                            : 'radial-gradient(circle at 20% 20%, rgba(56,189,248,0.45), transparent 60%), radial-gradient(circle at 85% 80%, rgba(99,102,241,0.38), transparent 60%), #dde8f8',
                      }}
                    >
                      {bgImage && (
                        <img
                          src={bgImage}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                          style={{ opacity: Math.max(0.25, bgOpacity) }}
                        />
                      )}
                      <div
                        className="relative z-10 w-full rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2"
                        style={{
                          backgroundColor:
                            theme === 'dark'
                              ? `rgba(17, 27, 48, ${blockOpacity})`
                              : `rgba(255, 255, 255, ${blockOpacity})`,
                          backgroundImage: blockGlare
                            ? theme === 'dark'
                              ? 'radial-gradient(120% 80% at 15% 0%, rgba(255,255,255,0.28) 0%, transparent 60%), linear-gradient(125deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.02) 55%, rgba(56,189,248,0.14) 100%)'
                              : 'radial-gradient(120% 80% at 15% 0%, rgba(255,255,255,0.92) 0%, transparent 62%), linear-gradient(125deg, rgba(255,255,255,0.58) 0%, rgba(255,255,255,0.12) 55%, rgba(196,226,255,0.32) 100%)'
                            : 'none',
                          backdropFilter: blockOpacity < 0.995 ? 'blur(16px) saturate(185%)' : 'none',
                          borderColor:
                            theme === 'dark'
                              ? 'rgba(255,255,255,0.24)'
                              : 'rgba(255,255,255,0.84)',
                          boxShadow: blockGlare
                            ? theme === 'dark'
                              ? 'inset 0 1.5px 1px rgba(255,255,255,0.36), 0 8px 18px -6px rgba(0,0,0,0.6)'
                              : 'inset 0 1.5px 1px rgba(255,255,255,0.96), 0 8px 18px -6px rgba(15,35,75,0.2)'
                            : '0 4px 12px -4px rgba(15,23,42,0.18)',
                        }}
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold leading-tight truncate">
                            Блок UI
                          </div>
                          <div className="text-[9px] st-muted leading-tight">
                            {Math.round(blockOpacity * 100)}%
                          </div>
                        </div>
                        <span
                          className="px-2 py-1 rounded-md text-[10px] font-semibold st-accent-bg shrink-0"
                          style={{
                            boxShadow: blockGlare
                              ? 'inset 0 1.5px 1px rgba(255,255,255,0.82), 0 4px 10px -2px rgba(0,113,227,0.45)'
                              : undefined,
                            backgroundImage: blockGlare
                              ? 'linear-gradient(118deg, transparent 15%, rgba(255,255,255,0.48) 38%, transparent 58%), linear-gradient(180deg, rgba(255,255,255,0.3) 0%, rgba(255,255,255,0) 55%)'
                              : undefined,
                          }}
                        >
                          Кнопка
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {isOwner && (
                <div className="pt-3 border-t st-border flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 rounded-lg bg-white border st-border px-2.5 py-1 flex items-center shrink-0">
                      <img
                        src={brandAbout?.logoUrl || DEFAULT_BRAND_ABOUT.logoUrl}
                        alt={brandAbout?.brandName || 'Логотип'}
                        className="h-full w-auto max-w-[120px] object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">
                        Логотип и тексты главной страницы
                      </div>
                      <div className="text-[11px] st-muted truncate">
                        {brandAbout?.homeTitle || DEFAULT_BRAND_ABOUT.homeTitle}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBrandingEditor(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg st-accent-bg text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Изменить логотип и тексты</span>
                  </button>
                </div>
              )}
            </div>

            {/* Own E-mail Verification */}
            <div className="p-4 rounded-xl st-surface border st-border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Mail className="w-4 h-4 st-accent-text" />
                  <span>E-mail для сброса пароля и проверки доступа</span>
                </div>
                {currentUser.emailVerified ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Подтверждён
                  </span>
                ) : (
                  <span className="text-xs text-amber-600 dark:text-amber-400">
                    Не подтверждён кодом
                  </span>
                )}
              </div>

              <form onSubmit={handleSaveMyEmail} className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={myEmail}
                  onChange={(e) => setMyEmail(e.target.value)}
                  placeholder="name@etalon-pravilo.ru"
                  className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-lg border st-border st-surface"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-lg border st-border text-xs font-medium cursor-pointer hover:opacity-85"
                >
                  Сохранить E-mail
                </button>
                <button
                  type="button"
                  onClick={handleRequestEmailVerify}
                  className="px-3 py-2 rounded-lg st-accent-bg text-xs font-medium cursor-pointer"
                >
                  Отправить код проверки
                </button>
              </form>

              {emailVerifyStep && (
                <form onSubmit={handleConfirmEmailVerify} className="flex flex-wrap gap-2 pt-1">
                  <input
                    type="text"
                    required
                    value={emailCodeInput}
                    onChange={(e) => setEmailCodeInput(e.target.value)}
                    placeholder="6-значный код из письма"
                    className="w-48 px-3 py-2 text-xs font-mono rounded-lg border st-border st-surface"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-lg st-accent-bg text-xs font-medium cursor-pointer"
                  >
                    Подтвердить E-mail
                  </button>
                </form>
              )}

              {emailMsg && <div className="text-xs st-accent-text">{emailMsg}</div>}
            </div>

            {/* Change Own Password */}
            <form onSubmit={handlePasswordChange} className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <KeyRound className="w-4 h-4 st-accent-text" />
                <span>Безопасность: смена пароля ({currentUser.login})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="password"
                  required
                  placeholder="Текущий пароль"
                  value={curPwd}
                  onChange={(e) => setCurPwd(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border st-border st-surface"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Новый пароль (мин. 6 симв.)"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border st-border st-surface"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg st-accent-bg text-xs font-medium cursor-pointer"
                >
                  Обновить пароль
                </button>
              </div>
              {pwdMessage && <div className="text-xs st-accent-text">{pwdMessage}</div>}
            </form>
          </div>
        )}

        {/* TAB 2: STAFF & ACCESS CONTROL (OWNER / ADMIN) */}
        {tab === 'staff' && isOwnerOrAdmin && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Shield className="w-4 h-4 st-accent-text" />
                <span>Персонал, клиенты и статусы доступа</span>
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg st-surface-muted border st-border text-xs">
                {(
                  [
                    ['all', 'Все'],
                    ['working', 'Работают / Активные'],
                    ['pending', 'Ожидают подтверждения'],
                    ['fired', 'Уволенные / Архив'],
                  ] as const
                ).map(([fk, fl]) => (
                  <button
                    key={fk}
                    type="button"
                    onClick={() => setStaffFilter(fk)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      staffFilter === fk ? 'st-surface shadow-sm font-semibold' : 'st-muted'
                    }`}
                  >
                    {fl}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-2.5 rounded-lg st-surface-muted border st-border text-[11px] st-muted leading-snug">
              В приложения тренера и администратора допускаются только подтверждённые владельцем активные сотрудники. При увольнении доступ немедленно закрывается, а учётная запись сохраняется в базе на случай возврата сотрудника.
            </div>

            {staffActionMsg && (
              <div className="p-3 rounded-lg st-accent-soft border border-current text-xs font-medium">
                {staffActionMsg}
              </div>
            )}

            <div className="max-h-[440px] overflow-y-auto divide-y st-border border st-border rounded-xl">
              {filteredUsers.map((u) => {
                const isFired = u.employmentStatus === 'fired' || !u.active;
                const isStaffAccount = u.role === 'admin' || u.role === 'trainer';
                const isOwnerConfirmed = u.ownerApproved !== false;
                const canManageTarget =
                  isOwner || (currentUser.role === 'admin' && (u.role === 'trainer' || u.role === 'client'));
                const isSelf = u.id === currentUser.id;
                const isResetting = resetTargetId === u.id;
                const isEditingRow = editingUserId === u.id;
                const studioLabel = u.studioId
                  ? studios.find((s) => s.id === u.studioId)?.name || 'Студия'
                  : 'Вся сеть';

                return (
                  <div key={u.id} className="p-3.5 space-y-2.5 text-xs">
                    {/* Upper Block: User Information */}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className={`text-[13px] font-semibold ${isFired ? 'line-through st-muted' : ''}`}>
                          {u.name}
                        </span>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded st-surface-muted border st-border">
                          Логин: {u.login}
                        </span>
                        <span className="font-mono text-[11px] st-accent-text font-semibold">
                          {ROLE_SHORT[u.role]}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            isFired
                              ? 'text-rose-600 dark:text-rose-400'
                              : isStaffAccount && !isOwnerConfirmed
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {isFired
                            ? '● Уволен (в архиве, вход закрыт)'
                            : isStaffAccount && !isOwnerConfirmed
                            ? '● Работает (ожидает подтверждения владельца)'
                            : '● Активен (допуск разрешён)'}
                        </span>
                      </div>
                      <div className="text-[11px] st-muted font-mono leading-relaxed">
                        {studioLabel} · {formatPhonesInline(u, 'Тел. не указан')} · {u.email || 'E-mail не указан'} ·{' '}
                        {u.telegramHandle || 'Telegram —'} ·{' '}
                        {u.emailVerified ? 'E-mail подтверждён' : 'Не подтверждён'}
                        {u.lastLoginAt ? ` · Вход: ${u.lastLoginAt}` : ''}
                      </div>
                    </div>

                    {/* Lower Block: Action Buttons Bar */}
                    {canManageTarget && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t st-border/60">
                        {isOwner && isStaffAccount && !isSelf && (
                          <button
                            type="button"
                            onClick={() => handleToggleOwnerApproval(u)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border cursor-pointer whitespace-nowrap font-medium ${
                              isOwnerConfirmed
                                ? 'border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                                : 'border-emerald-400 bg-emerald-600 text-white'
                            }`}
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>
                              {isOwnerConfirmed ? 'Снять подтверждение' : 'Подтвердить доступ'}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openEditUserRow(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border st-border hover:opacity-85 cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3 st-accent-text" />
                          <span>{isEditingRow ? 'Скрыть' : 'Изменить'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setResetTargetId(isResetting ? null : u.id);
                            setResetPwdInput('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border st-border hover:opacity-85 cursor-pointer whitespace-nowrap"
                        >
                          <KeyRound className="w-3 h-3 st-accent-text" />
                          <span>Сбросить пароль</span>
                        </button>

                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => handleToggleEmploymentStatus(u)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border cursor-pointer whitespace-nowrap ${
                              isFired
                                ? 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                : 'border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {isFired ? (
                              <>
                                <UserCheck className="w-3 h-3" />
                                <span>Восстановить</span>
                              </>
                            ) : (
                              <>
                                <UserX className="w-3 h-3" />
                                <span>Уволить / закрыть доступ</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    {isEditingRow && (
                      <div className="p-3 rounded-lg st-surface-muted border st-border space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={editUserName}
                            onChange={(e) => setEditUserName(e.target.value)}
                            placeholder="ФИО"
                            className="px-2.5 py-1.5 text-xs rounded border st-border st-surface"
                          />
                          <input
                            type="text"
                            value={editUserLogin}
                            onChange={(e) => setEditUserLogin(e.target.value)}
                            placeholder="Индивидуальный логин"
                            className="px-2.5 py-1.5 text-xs font-mono rounded border st-border st-surface"
                          />
                          <input
                            type="email"
                            value={editUserEmail}
                            onChange={(e) => setEditUserEmail(e.target.value)}
                            placeholder="E-mail"
                            className="px-2.5 py-1.5 text-xs rounded border st-border st-surface"
                          />
                          <input
                            type="text"
                            value={editUserTg}
                            onChange={(e) => setEditUserTg(e.target.value)}
                            placeholder="Telegram (@username)"
                            className="px-2.5 py-1.5 text-xs rounded border st-border st-surface"
                          />
                          <select
                            value={editUserStudioId}
                            onChange={(e) => setEditUserStudioId(e.target.value)}
                            className="px-2 py-1.5 text-xs rounded border st-border st-surface"
                          >
                            <option
                              value=""
                              className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                            >
                              Вся сеть (без привязки к студии)
                            </option>
                            {studios.map((s) => (
                              <option
                                key={s.id}
                                value={s.id}
                                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                {s.name}
                              </option>
                            ))}
                          </select>
                          {isOwner && !isSelf && (
                            <select
                              value={editUserRole}
                              onChange={(e) => setEditUserRole(e.target.value as UserRole)}
                              className="px-2 py-1.5 text-xs rounded border st-border st-surface"
                            >
                              <option
                                value="owner"
                                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                Владелец
                              </option>
                              <option
                                value="admin"
                                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                Админ
                              </option>
                              <option
                                value="trainer"
                                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                Тренер
                              </option>
                              <option
                                value="client"
                                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                Клиент
                              </option>
                            </select>
                          )}
                          <div className="sm:col-span-3 pt-1">
                            <MultiPhoneInput
                              phones={editUserPhones}
                              onChange={setEditUserPhones}
                              label="Телефоны пользователя"
                              labelClassName="block text-[11px] st-muted mb-1"
                              inputClassName="w-full px-2.5 py-1.5 text-xs rounded border st-border st-surface"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {u.role === 'trainer' ? (
                            <button
                              type="button"
                              onClick={() =>
                                setEditTrainerProfileUserId((prev) =>
                                  prev === u.id ? null : u.id
                                )
                              }
                              className="px-2.5 py-1 rounded border st-border text-xs font-medium hover:opacity-85 cursor-pointer"
                            >
                              {editTrainerProfileUserId === u.id
                                ? 'Скрыть анкету тренера (О себе)'
                                : 'Анкета тренера (О себе)'}
                            </button>
                          ) : (
                            <span />
                          )}
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUserId(null);
                                setEditTrainerProfileUserId(null);
                              }}
                              className="px-2.5 py-1 rounded border st-border text-xs cursor-pointer"
                            >
                              Отмена
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEditedUser(u)}
                              className="px-3 py-1 rounded st-accent-bg text-xs font-medium cursor-pointer"
                            >
                              Сохранить данные
                            </button>
                          </div>
                        </div>

                        {u.role === 'trainer' && editTrainerProfileUserId === u.id && (
                          <div className="pt-3 border-t st-border">
                            <TrainerProfileEditorForm
                              key={u.id}
                              initialProfile={u.trainerProfile}
                              trainerName={u.name}
                              saving={editTrainerProfileSaving}
                              onSave={(profile) => handleSaveStaffTrainerProfile(u, profile)}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {isResetting && (
                      <div className="p-2.5 rounded-lg st-surface-muted border st-border flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={resetPwdInput}
                          onChange={(e) => setResetPwdInput(e.target.value)}
                          placeholder="Новый пароль (или пусто = автогенерация)"
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs font-mono rounded border st-border st-surface"
                        />
                        <label className="inline-flex items-center gap-1.5 text-[11px] st-muted cursor-pointer">
                          <input
                            type="checkbox"
                            checked={resetSendEmail}
                            onChange={(e) => setResetSendEmail(e.target.checked)}
                          />
                          <span>Отправить на E-mail</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleAdminResetPassword(u)}
                          className="px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          Подтвердить сброс
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleCreateUser}
              className="space-y-2.5 p-3.5 rounded-xl st-surface-muted border st-border"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <UserPlus className="w-3.5 h-3.5 st-accent-text" />
                <span>Добавить пользователя с индивидуальным логином, паролем и E-mail</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="ФИО"
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded border st-border st-surface"
                />
                <input
                  type="email"
                  required
                  placeholder="E-mail (для сброса и проверки)"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded border st-border st-surface"
                />
                <input
                  type="text"
                  required
                  minLength={2}
                  placeholder="Индивидуальный логин (без пробелов)"
                  value={uLogin}
                  onChange={(e) => setULogin(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono rounded border st-border st-surface"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Пароль (мин. 6 симв.)"
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded border st-border st-surface"
                />
                <select
                  value={uRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    setURole(nextRole);
                    if (nextRole === 'owner') {
                      setUStudioId('');
                    } else if (!uStudioId) {
                      setUStudioId(
                        currentUser.role === 'admin' && currentUser.studioId
                          ? currentUser.studioId
                          : studios[0]?.id || ''
                      );
                    }
                  }}
                  className="px-2 py-1.5 text-xs rounded border st-border st-surface"
                >
                  {isOwner && (
                    <option
                      value="owner"
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      Владелец
                    </option>
                  )}
                  {isOwner && (
                    <option
                      value="admin"
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      Админ
                    </option>
                  )}
                  <option
                    value="trainer"
                    className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    Тренер
                  </option>
                  <option
                    value="client"
                    className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    Клиент
                  </option>
                </select>
                <select
                  value={uStudioId}
                  onChange={(e) => setUStudioId(e.target.value)}
                  disabled={currentUser.role === 'admin' && Boolean(currentUser.studioId)}
                  className="px-2 py-1.5 text-xs rounded border st-border st-surface disabled:opacity-65"
                >
                  {isOwner && (
                    <option
                      value=""
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      Вся сеть (без привязки к студии)
                    </option>
                  )}
                  {studios.map((s) => (
                    <option
                      key={s.id}
                      value={s.id}
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {s.name}
                    </option>
                  ))}
                </select>
                <div className="sm:col-span-2 pt-1">
                  <MultiPhoneInput
                    phones={uPhones}
                    onChange={setUPhones}
                    label="Телефоны"
                    labelClassName="block text-[11px] st-muted mb-1"
                    inputClassName="w-full px-2.5 py-1.5 text-xs rounded border st-border st-surface"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs st-accent-text">{userMsg}</span>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg st-accent-bg text-xs font-medium cursor-pointer"
                >
                  Создать доступ
                </button>
              </div>
            </form>
          </div>
        )}

        {/* TAB 3: UPDATES, DESKTOP & DOMAIN TUNNELING (OWNER ONLY) */}
        {tab === 'system' && isOwner && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl st-surface-muted border st-border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">Версия сервера и обновление с GitHub</div>
                  <div className="text-xs st-muted font-mono tabular-nums mt-0.5">
                    Версия: {sysInfo?.version || '1.2.0'} · Сборка: {sysInfo?.commitHash || '...'} ·
                    Node {sysInfo?.nodeVersion || '...'} · Порт {sysInfo?.port || 3000}
                    {desktopAppVersion ? ` · Desktop v${desktopAppVersion}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={sysBusy}
                    onClick={handleDownloadBackup}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border st-border st-surface text-xs font-medium cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 st-accent-text" />
                    <span>Скачать копию БД</span>
                  </button>
                  <button
                    type="button"
                    disabled={sysBusy}
                    onClick={handleCheckUpdates}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${sysBusy ? 'animate-spin' : ''}`} />
                    <span>Проверить обновления на GitHub</span>
                  </button>
                </div>
              </div>

              {updateCheckResult && (
                <div className="p-3 rounded-lg st-surface border st-border text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-medium">{updateCheckResult.message}</div>
                      {(updateCheckResult.remoteCommit || updateCheckResult.latestReleaseTag) && (
                        <div className="text-[11px] st-muted font-mono">
                          {updateCheckResult.githubRepo}@{updateCheckResult.githubBranch}
                          {updateCheckResult.remoteCommit ? ` · commit ${updateCheckResult.remoteCommit}` : ''}
                          {updateCheckResult.latestReleaseTag ? ` · релиз ${updateCheckResult.latestReleaseTag}` : ''}
                          {updateCheckResult.checkedAt ? ` · проверено ${updateCheckResult.checkedAt}` : ''}
                        </div>
                      )}
                    </div>
                    {updateCheckResult.updateAvailable && (
                      <button
                        type="button"
                        disabled={sysBusy}
                        onClick={handleApplyUpdate}
                        className="px-3 py-1.5 rounded-lg st-accent-bg text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Установить обновление с GitHub
                      </button>
                    )}
                  </div>
                </div>
              )}

              {sysMsg && (
                <div className="p-3 rounded-lg st-accent-soft border border-current text-xs font-medium">
                  {sysMsg}
                </div>
              )}
            </div>

            <form
              onSubmit={handleSaveSystemSettings}
              className="p-4 rounded-xl st-surface border st-border space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Globe className="w-4 h-4 st-accent-text" />
                <span>GitHub-автообновление, безопасность входа и домен</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs st-muted mb-1">
                    Репозиторий GitHub (owner/repo)
                  </label>
                  <input
                    type="text"
                    value={sysSettings.githubRepo || ''}
                    onChange={(e) =>
                      setSysSettings((s) => ({ ...s, githubRepo: e.target.value }))
                    }
                    placeholder="owner/etalon-pravilo-studio"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border st-border st-surface"
                  />
                </div>
                <div>
                  <label className="block text-xs st-muted mb-1">
                    Ветка обновлений на GitHub
                  </label>
                  <input
                    type="text"
                    value={sysSettings.githubBranch || 'main'}
                    onChange={(e) =>
                      setSysSettings((s) => ({ ...s, githubBranch: e.target.value }))
                    }
                    placeholder="main"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border st-border st-surface"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sysSettings.autoCheckUpdates !== false}
                  onChange={(e) =>
                    setSysSettings((s) => ({
                      ...s,
                      autoCheckUpdates: e.target.checked,
                    }))
                  }
                />
                <span>
                  Автоматически проверять новые коммиты и релизы на GitHub
                </span>
              </label>

              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sysSettings.requireEmailVerificationOnLogin}
                  onChange={(e) =>
                    setSysSettings((s) => ({
                      ...s,
                      requireEmailVerificationOnLogin: e.target.checked,
                    }))
                  }
                />
                <span>
                  Требовать одноразовый код с E-mail при входе в систему (включайте после настройки SMTP в «Рассылки и чаты»)
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs st-muted mb-1">
                    Публичный домен студии (HTTPS)
                  </label>
                  <input
                    type="url"
                    value={sysSettings.domainUrl}
                    onChange={(e) =>
                      setSysSettings((s) => ({ ...s, domainUrl: e.target.value }))
                    }
                    placeholder="https://studio.yourdomain.ru"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border st-border st-surface"
                  />
                </div>
                <div>
                  <label className="block text-xs st-muted mb-1">
                    Способ туннелирования на сервер (порт 3000)
                  </label>
                  <select
                    value={sysSettings.tunnelMode}
                    onChange={(e) =>
                      setSysSettings((s) => ({
                        ...s,
                        tunnelMode: e.target.value as SystemSecuritySettings['tunnelMode'],
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border st-border st-surface"
                  >
                    <option value="cloudflare">Cloudflare Tunnel (без белого IP)</option>
                    <option value="caddy">Caddy Reverse Proxy (авто-SSL)</option>
                    <option value="nginx">Nginx + Let&apos;s Encrypt</option>
                    <option value="local">Локальная сеть студии</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sysBusy}
                  className="px-4 py-2 rounded-lg st-accent-bg text-xs font-medium cursor-pointer"
                >
                  Сохранить параметры сервера
                </button>
              </div>
            </form>

            {/* Android Apps Card (Admin / Trainer / Client) */}
            <div className="p-4 rounded-xl st-surface-muted border st-border space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <Smartphone className="w-4 h-4 st-accent-text" />
                  <span>Мобильные приложения для Android (Администратор, Тренер, Клиент)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAndroidHub(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Открыть 3 Android-приложения</span>
                </button>
              </div>
              <p className="st-muted leading-relaxed">
                Для каждой роли доступны отдельный запуск с индивидуальным манифестом и иконкой на экране Android (<span className="font-mono">/?app=admin</span>, <span className="font-mono">/?app=trainer</span>, <span className="font-mono">/?app=client</span>), а также скрипт подготовки нативных пакетов <span className="font-mono">.apk / .aab</span> (<span className="font-mono">npm run android:prepare</span>).
              </p>
            </div>

            {/* Desktop Client Launch & Installer Kit (Mac Apple Silicon M1+ & Windows .exe) */}
            <div className="p-4 rounded-xl st-surface-muted border st-border space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <Monitor className="w-4 h-4 st-accent-text" />
                  <span>Установщики для ПК: macOS (M1+ Apple Silicon .dmg) и Windows (.exe)</span>
                </div>
                {sysSettings.latestReleaseTag && (
                  <span className="px-2 py-0.5 rounded st-surface border st-border font-mono text-[11px]">
                    Релиз GitHub: {sysSettings.latestReleaseTag}
                  </span>
                )}
              </div>
              <p className="st-muted leading-relaxed">
                Сборка включает встроенный автономный сервер, поддержку штатного и Web Bluetooth (весы, тензодатчики конечностей, пульсометр, миодатчики и тонометр) и локальное хранение базы. При каждом push в <span className="font-mono">main</span> или теге <span className="font-mono">v*</span> GitHub Actions автоматически собирает и публикует готовые <span className="font-mono">.dmg</span> (M1+ с переносом в «Программы») и <span className="font-mono">.exe</span> (Windows).
              </p>

              {/* Direct installer downloads from GitHub Releases or local release-desktop/ */}
              {(updateCheckResult?.latestDmgUrl ||
                sysSettings.latestDmgUrl ||
                updateCheckResult?.latestExeUrl ||
                sysSettings.latestExeUrl ||
                (sysInfo?.localInstallers && sysInfo.localInstallers.length > 0)) && (
                <div className="p-3 rounded-lg st-surface border st-border space-y-2">
                  <div className="font-semibold">Готовые установочные файлы:</div>
                  <div className="flex flex-wrap gap-2">
                    {(updateCheckResult?.latestDmgUrl || sysSettings.latestDmgUrl) && (
                      window.praviloDesktop?.downloadInstaller ? (
                        <button
                          type="button"
                          disabled={desktopReleaseBusy}
                          onClick={() =>
                            handleDesktopGithubInstall(
                              updateCheckResult?.latestDmgUrl || sysSettings.latestDmgUrl,
                              updateCheckResult?.latestDmgName ||
                                `EtalonPravilo-${sysSettings.latestReleaseTag || 'latest'}-mac-arm64.dmg`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Скачать и открыть macOS M1+ (.dmg)</span>
                        </button>
                      ) : (
                        <a
                          href={updateCheckResult?.latestDmgUrl || sysSettings.latestDmgUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Скачать macOS M1+ (.dmg)</span>
                        </a>
                      )
                    )}

                    {(updateCheckResult?.latestExeUrl || sysSettings.latestExeUrl) && (
                      window.praviloDesktop?.downloadInstaller ? (
                        <button
                          type="button"
                          disabled={desktopReleaseBusy}
                          onClick={() =>
                            handleDesktopGithubInstall(
                              updateCheckResult?.latestExeUrl || sysSettings.latestExeUrl,
                              updateCheckResult?.latestExeName ||
                                `EtalonPravilo-${sysSettings.latestReleaseTag || 'latest'}-win-x64.exe`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Скачать и запустить Windows (.exe)</span>
                        </button>
                      ) : (
                        <a
                          href={updateCheckResult?.latestExeUrl || sysSettings.latestExeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Скачать Windows (.exe)</span>
                        </a>
                      )
                    )}

                    {sysInfo?.localInstallers?.map((inst) => (
                      <button
                        key={inst.fileName}
                        type="button"
                        onClick={() => handleDownloadLocalInstaller(inst)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border st-border st-surface-muted text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 st-accent-text" />
                        <span>
                          {inst.fileName} ({Math.round(inst.sizeBytes / (1024 * 1024))} МБ)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-lg st-surface border st-border space-y-1">
                  <div className="font-semibold">macOS (Apple Silicon M1 / M2 / M3 / M4)</div>
                  <div className="font-mono text-[11px] st-accent-text">
                    npm run desktop:mac
                  </div>
                  <div className="text-[11px] st-muted">
                    Собирает <span className="font-mono">.dmg</span> (<span className="font-mono">arm64</span>) с окном переноса ярлыка в папку «Программы» (<span className="font-mono">Applications</span>) и <span className="font-mono">.zip</span> в <span className="font-mono">release-desktop/</span>.
                  </div>
                </div>
                <div className="p-2.5 rounded-lg st-surface border st-border space-y-1">
                  <div className="font-semibold">Windows 10 / 11 (x64 .exe)</div>
                  <div className="font-mono text-[11px] st-accent-text">
                    npm run desktop:win
                  </div>
                  <div className="text-[11px] st-muted">
                    Собирает мастер установки <span className="font-mono">.exe</span> (NSIS с ярлыком и выбором папки) и портативный <span className="font-mono">.exe</span> в <span className="font-mono">release-desktop/</span>.
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg st-surface border st-border font-mono text-[11px] overflow-x-auto">
                <span className="truncate">{desktopLaunchCmd}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(desktopLaunchCmd);
                    setCopiedCmd(true);
                    setTimeout(() => setCopiedCmd(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border st-border shrink-0 cursor-pointer"
                >
                  {copiedCmd ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedCmd ? 'Скопировано' : 'Копировать'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 flex justify-end border-t st-border px-4 py-3 sm:px-6 st-surface">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border st-border text-xs font-medium hover:opacity-80 cursor-pointer"
          >
            Закрыть
          </button>
        </div>
      </div>

      {showBrandingEditor && isOwner && (
        <BrandAboutEditorModal
          initialBrandAbout={brandAbout || DEFAULT_BRAND_ABOUT}
          initialTab="branding"
          onSaved={(updated) => onBrandAboutUpdated?.(updated)}
          onClose={() => setShowBrandingEditor(false)}
        />
      )}

      {showAndroidHub && (
        <AndroidAppsModal
          brandName={brandAbout?.brandName}
          publicDomainUrl={sysSettings.domainUrl || publicDomainUrl}
          showApkInstructions={isOwner}
          onClose={() => setShowAndroidHub(false)}
        />
      )}
    </div>
  );
};

