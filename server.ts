import express from 'express';
import http from 'http';
import https from 'https';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { WebSocketServer, WebSocket } from 'ws';
import * as XLSX from 'xlsx';
import { getDb, saveDb } from './server/db.ts';
import type {
  UserAccount,
  StoredUserAccount,
  UserRole,
  Studio,
  TrainerSchedule,
  TrainerSchedulePattern,
  ServiceItem,
  PromoCode,
  SubscriptionPlan,
  ClientSubscription,
  Booking,
  Exercise,
  ExerciseLimbAngleMatrix,
  ExerciseTransferPackage,
  ExerciseVisibility,
  WorkoutProgram,
  ClientHandoverMode,
  ClientHandoverRecord,
  ClientAnamnesis,
  ClientAnamnesisFile,
  ClientMedicalFileCategory,
  ClientProfile,
  TrainingSessionRecord,
  NotificationTemplate,
  NotificationLog,
  AnthropometryRecord,
  MessagingSettings,
  MessengerChannel,
  MessengerMessage,
  LiveHardwarePacket,
  EquipmentType,
  NativeBluetoothProtocol,
  TrainerBlogPost,
  TrainerBlogPlatform,
  RatingReview,
  ReviewTargetType,
  StudioDatabase,
  SystemSecuritySettings,
  LegalAcceptanceRecord,
} from './src/types.ts';
import {
  listNativeBluetoothDevices,
  connectNativeBluetoothDevice,
  disconnectNativeBluetoothDevice,
  writeNativeBluetoothCommand,
  getActiveNativeBluetoothSummary,
} from './server/nativeBluetooth.ts';
import {
  CURRENT_LEGAL_BUNDLE_VERSION,
  LEGAL_AGREEMENTS,
  getLegalAgreementsForRole,
  incrementLegalBundleVersion,
  mergeLegalAgreements,
  sanitizeLegalDocumentsInput,
} from './src/utils/legalAgreements.ts';
import { calculateMiScale2Metrics } from './src/utils/miScale2.ts';
import { isValidStudioPhotoSrc } from './src/utils/reviews.ts';
import {
  formatStudioOpenHours,
  getStudioDaySchedule,
  getStudioHoursForDate,
  isTimeWithinOpenHours,
  isWeekendDate,
  normalizeWeekendMode,
  parseStudioScheduleHours,
  sanitizeStudioHolidays,
} from './src/utils/studioHours.ts';
import {
  buildMultiMonthDateRange,
  getMonDayOfWeek,
} from './src/utils/trainerSchedule.ts';
import {
  inferExerciseType,
  inferServiceCategory,
} from './src/utils/serviceCategories.ts';
import { sanitizeTrainerProfile } from './src/utils/trainerProfile.ts';
import { sanitizePostureAssessmentInput } from './src/utils/postureGeometry.ts';
import {
  DEFAULT_BRAND_ABOUT,
  sanitizeBrandAboutInput,
  sanitizeStudioSocials,
} from './src/utils/brandAbout.ts';
import {
  EXERCISE_TRANSFER_FORMAT,
  EXERCISE_TRANSFER_VERSION,
  sanitizeExerciseCategory,
  sanitizeExerciseImageUrl,
} from './src/utils/exerciseTransfer.ts';
import { sanitizeCertificateDesign } from './src/utils/certificateDesign.ts';
import { normalizeDomainOrigin } from './src/utils/publicUrl.ts';
import {
  buildPhonePayload,
  formatStoredPhone,
  normalizePhoneDigitsForMatch,
  normalizePhoneList,
} from './src/utils/phoneFormat.ts';

const execFileAsync = promisify(execFile);

const PORT = 3000;
const TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface AuthTokenPayload {
  userId: string;
  role: UserRole;
  tokenVersion?: number;
  exp: number;
}

interface EmailCodeRecord {
  userId: string;
  email: string;
  purpose: 'verify_email' | 'reset_password' | 'login_2fa';
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

const emailCodeStore = new Map<string, EmailCodeRecord>();

function hashCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

function maskEmail(email: string): string {
  const trimmed = (email || '').trim();
  const at = trimmed.indexOf('@');
  if (at <= 1) return trimmed ? '***' : '';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local.slice(0, 2)}***@${domain}`;
}

async function sendEmailCode(params: {
  db: StudioDatabase;
  user: UserAccount;
  email: string;
  purpose: 'verify_email' | 'reset_password' | 'login_2fa';
}): Promise<{ sentViaSmtp: boolean; maskedEmail: string; smtpConfigured: boolean; error?: string }> {
  const { db, user, email, purpose } = params;
  const code = String(crypto.randomInt(100000, 1000000));
  const key = `${purpose}:${user.id}`;
  emailCodeStore.set(key, {
    userId: user.id,
    email: email.trim().toLowerCase(),
    purpose,
    codeHash: hashCode(code),
    expiresAt: Date.now() + 15 * 60 * 1000,
    attempts: 0,
  });

  const cfg = db.messagingSettings?.email;
  const smtpConfigured = Boolean(cfg?.enabled && cfg?.host && cfg?.user && cfg?.password);
  const masked = maskEmail(email);

  if (!smtpConfigured || !cfg) {
    return { sentViaSmtp: false, maskedEmail: masked, smtpConfigured: false };
  }

  const subjectMap: Record<EmailCodeRecord['purpose'], string> = {
    verify_email: 'Подтверждение E-mail · ЭТАЛОН ПРАВИЛО',
    reset_password: 'Код сброса пароля · ЭТАЛОН ПРАВИЛО',
    login_2fa: 'Код подтверждения входа · ЭТАЛОН ПРАВИЛО',
  };
  const bodyMap: Record<EmailCodeRecord['purpose'], string> = {
    verify_email: `Здравствуйте, ${user.name}!\n\nВаш код подтверждения E-mail: ${code}\nКод действует 15 минут.`,
    reset_password: `Здравствуйте, ${user.name}!\n\nКод для сброса пароля учётной записи (${user.login}): ${code}\nКод действует 15 минут. Если вы не запрашивали сброс, проигнорируйте это письмо.`,
    login_2fa: `Код подтверждения входа для ${user.login}: ${code}\nКод действует 15 минут.`,
  };

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: Number(cfg.port) || 465,
      secure: Boolean(cfg.secure),
      auth: { user: cfg.user, pass: cfg.password },
    });
    await transporter.sendMail({
      from: `"${cfg.fromName || 'ЭТАЛОН ПРАВИЛО'}" <${cfg.fromEmail || cfg.user}>`,
      to: email.trim(),
      subject: subjectMap[purpose],
      text: bodyMap[purpose],
    });
    return { sentViaSmtp: true, maskedEmail: masked, smtpConfigured: true };
  } catch (err) {
    return {
      sentViaSmtp: false,
      maskedEmail: masked,
      smtpConfigured: true,
      error: err instanceof Error ? err.message : 'Ошибка SMTP',
    };
  }
}

function verifyEmailCode(params: {
  userId: string;
  purpose: EmailCodeRecord['purpose'];
  code: string;
  consume?: boolean;
}): { ok: boolean; error?: string } {
  const key = `${params.purpose}:${params.userId}`;
  const rec = emailCodeStore.get(key);
  if (!rec) {
    return { ok: false, error: 'Код не запрашивался или устарел. Запросите новый код.' };
  }
  if (Date.now() > rec.expiresAt) {
    emailCodeStore.delete(key);
    return { ok: false, error: 'Срок действия кода истёк. Запросите новый код.' };
  }
  if (rec.attempts >= 5) {
    emailCodeStore.delete(key);
    return { ok: false, error: 'Превышено число попыток. Запросите новый код.' };
  }
  if (hashCode(params.code.trim()) !== rec.codeHash) {
    rec.attempts += 1;
    return { ok: false, error: 'Неверный код подтверждения.' };
  }
  if (params.consume !== false) {
    emailCodeStore.delete(key);
  }
  return { ok: true };
}

function signToken(payload: AuthTokenPayload): string {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): AuthTokenPayload | null {
  try {
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
    if (sig !== expected) return null;
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as AuthTokenPayload;
    if (payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function stripPassword(user: UserAccount & { passwordHash?: string }): UserAccount {
  const { passwordHash: _ignored, ...safe } = user;
  return safe;
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeClientPhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

function resolveClientProfileForUser(
  db: { clients: ClientProfile[] },
  user: Pick<UserAccount, 'id' | 'login' | 'role'>
): ClientProfile | undefined {
  const direct = db.clients.find((c) => c.userId === user.id);
  if (direct) return direct;
  if (user.role === 'client' && user.login.toLowerCase() === 'client') {
    return db.clients[0];
  }
  return undefined;
}

const clientRegisterRateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkClientRegisterRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = clientRegisterRateLimitMap.get(ip);
  if (!entry || now > entry.resetAt) {
    clientRegisterRateLimitMap.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count += 1;
  return true;
}

function redactClientForTrainer(client: ClientProfile): ClientProfile {
  return {
    ...client,
    userId: undefined,
    telegramChatId: undefined,
    maxUserId: undefined,
    maxChatId: undefined,
    vkUserId: undefined,
  };
}

function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return isValidStudioPhotoSrc(trimmed) ? trimmed : undefined;
}

const CLIENT_FILES_DIR = path.resolve(
  process.env.STUDIO_DATA_DIR ? path.resolve(process.env.STUDIO_DATA_DIR) : path.resolve(process.cwd(), 'data'),
  'client-anamnesis-files'
);

const ALLOWED_ANAMNESIS_CATEGORIES = new Set<ClientMedicalFileCategory>([
  'doctor_conclusion',
  'mri_scan',
  'xray',
  'ultrasound',
  'analysis',
  'other',
]);

const ALLOWED_ANAMNESIS_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.tif',
  '.tiff',
  '.pdf',
  '.doc',
  '.docx',
  '.txt',
  '.dcm',
]);

const MAX_ANAMNESIS_FILE_BYTES = 12 * 1024 * 1024;

function sanitizeAnamnesisInput(
  raw: unknown,
  authorName: string
): ClientAnamnesis | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Partial<ClientAnamnesis>;
  return {
    complaints: typeof src.complaints === 'string' ? src.complaints.trim().slice(0, 3000) : '',
    medicalHistory: typeof src.medicalHistory === 'string' ? src.medicalHistory.trim().slice(0, 4000) : '',
    doctorRecommendations:
      typeof src.doctorRecommendations === 'string' ? src.doctorRecommendations.trim().slice(0, 3000) : '',
    updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    updatedByName: authorName,
  };
}

function getTrainerAssignedClientIds(db: StudioDatabase, trainerId: string, trainerName: string): Set<string> {
  const ids = new Set<string>();
  const revokedByClient = new Map<string, Set<string>>();

  db.clients.forEach((c) => {
    if (Array.isArray(c.revokedTrainerIds) && c.revokedTrainerIds.length > 0) {
      revokedByClient.set(c.id, new Set(c.revokedTrainerIds));
    }
    if (c.assignedTrainerId === trainerId) {
      ids.add(c.id);
    }
    if (Array.isArray(c.guestTrainerIds) && c.guestTrainerIds.includes(trainerId)) {
      ids.add(c.id);
    }
  });

  db.bookings.forEach((b) => {
    if (b.trainerId === trainerId && b.clientId && b.status !== 'cancelled') {
      ids.add(b.clientId);
    }
  });

  db.sessions.forEach((s) => {
    if (s.trainerId === trainerId && s.clientId) {
      const revoked = revokedByClient.get(s.clientId);
      if (!revoked || !revoked.has(trainerId)) {
        ids.add(s.clientId);
      }
    }
  });

  db.programs.forEach((p) => {
    if ((p.createdByUserId === trainerId || p.createdBy === trainerName) && p.clientId) {
      const revoked = revokedByClient.get(p.clientId);
      if (!revoked || !revoked.has(trainerId)) {
        ids.add(p.clientId);
      }
    }
  });

  return ids;
}

function canUserViewExercise(ex: Exercise, user: UserAccount): boolean {
  const vis = ex.visibility || 'public';
  if (vis === 'public') return true;
  if (user.role === 'owner' || user.role === 'admin') return true;
  if (user.role === 'trainer') {
    return (
      ex.createdByUserId === user.id ||
      (!ex.createdByUserId && ex.createdBy === user.name)
    );
  }
  return false;
}

function sanitizeMessagingSettings(settings?: MessagingSettings): MessagingSettings | undefined {
  if (!settings) return undefined;
  const maxCfg = settings.max || {
    enabled: false,
    botUsername: '',
    botToken: '',
    webhookSecret: '',
  };
  const vkCfg = settings.vk || {
    enabled: false,
    groupId: '',
    groupName: '',
    accessToken: '',
    confirmationCode: '',
    secret: '',
  };
  return {
    email: {
      ...settings.email,
      password: settings.email.password ? '••••••••' : '',
      hasPassword: Boolean(settings.email.password),
    },
    telegram: {
      ...settings.telegram,
      botToken: settings.telegram.botToken ? '••••••••' : '',
      hasBotToken: Boolean(settings.telegram.botToken),
    },
    whatsapp: {
      ...settings.whatsapp,
      accessToken: settings.whatsapp.accessToken ? '••••••••' : '',
      hasAccessToken: Boolean(settings.whatsapp.accessToken),
    },
    max: {
      ...maxCfg,
      botToken: maxCfg.botToken ? '••••••••' : '',
      hasBotToken: Boolean(maxCfg.botToken),
    },
    vk: {
      ...vkCfg,
      accessToken: vkCfg.accessToken ? '••••••••' : '',
      hasAccessToken: Boolean(vkCfg.accessToken),
    },
  };
}

async function deliverExternalNotification(params: {
  settings?: MessagingSettings;
  channel: 'email' | 'telegram' | 'whatsapp' | 'max' | 'vk' | 'push' | 'web_chat';
  client?: ClientProfile;
  subject: string;
  text: string;
}): Promise<{ deliveryStatus: 'delivered' | 'sent' | 'queued' | 'failed'; deliveryNote: string }> {
  const { settings, channel, client, subject, text } = params;
  if (channel === 'push' || channel === 'web_chat') {
    return { deliveryStatus: 'delivered', deliveryNote: 'Доставлено по WebSocket / PWA' };
  }

  if (channel === 'email') {
    const cfg = settings?.email;
    if (!cfg?.enabled || !cfg.host || !cfg.user || !cfg.password) {
      return {
        deliveryStatus: 'queued',
        deliveryNote: 'Журнал рассылки (укажите и включите SMTP в «Настройка Email и ботов»)',
      };
    }
    if (!client?.email) {
      return { deliveryStatus: 'failed', deliveryNote: 'У клиента не указан Email' };
    }
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: Number(cfg.port) || 465,
        secure: Boolean(cfg.secure),
        auth: { user: cfg.user, pass: cfg.password },
      });
      await transporter.sendMail({
        from: `"${cfg.fromName || 'ЭТАЛОН ПРАВИЛО'}" <${cfg.fromEmail || cfg.user}>`,
        to: client.email,
        subject: subject || 'Уведомление от ЭТАЛОН ПРАВИЛО',
        text,
      });
      return { deliveryStatus: 'delivered', deliveryNote: `Отправлено через SMTP (${cfg.host})` };
    } catch (err) {
      return {
        deliveryStatus: 'failed',
        deliveryNote: `SMTP ошибка: ${err instanceof Error ? err.message : 'не удалось отправить'}`,
      };
    }
  }

  if (channel === 'telegram') {
    const tg = settings?.telegram;
    if (!tg?.enabled || !tg.botToken) {
      return {
        deliveryStatus: 'queued',
        deliveryNote: 'Сохранено в диалоге (подключите Telegram Bot Token в настройках)',
      };
    }
    if (!client?.telegramChatId) {
      return {
        deliveryStatus: 'sent',
        deliveryNote: 'Бот активен; ожидает первого /start от клиента для привязки chat_id',
      };
    }
    try {
      const resp = await fetch(`https://api.telegram.org/bot${tg.botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: client.telegramChatId,
          text,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text();
        return { deliveryStatus: 'failed', deliveryNote: `Telegram API: ${errBody.slice(0, 120)}` };
      }
      return { deliveryStatus: 'delivered', deliveryNote: `Доставлено через ${tg.botUsername || 'Telegram Bot'}` };
    } catch (err) {
      return {
        deliveryStatus: 'failed',
        deliveryNote: `Ошибка сети Telegram: ${err instanceof Error ? err.message : 'unknown'}`,
      };
    }
  }

  if (channel === 'whatsapp') {
    const wa = settings?.whatsapp;
    if (!wa?.enabled || (!wa.accessToken && !wa.webhookUrl)) {
      return {
        deliveryStatus: 'queued',
        deliveryNote: 'Сохранено в диалоге (настройте WhatsApp API / Webhook)',
      };
    }
    try {
      if (wa.provider === 'cloud_api' && wa.phoneNumberId && wa.accessToken && client?.phone) {
        const cleanPhone = client.phone.replace(/\D/g, '');
        const resp = await fetch(`https://graph.facebook.com/v20.0/${wa.phoneNumberId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${wa.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: cleanPhone,
            type: 'text',
            text: { body: text },
          }),
        });
        if (!resp.ok) {
          const errBody = await resp.text();
          return { deliveryStatus: 'failed', deliveryNote: `WhatsApp Cloud API: ${errBody.slice(0, 120)}` };
        }
        return { deliveryStatus: 'delivered', deliveryNote: 'Отправлено через WhatsApp Cloud API' };
      }
      if (wa.webhookUrl) {
        const resp = await fetch(wa.webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(wa.accessToken ? { Authorization: `Bearer ${wa.accessToken}` } : {}),
          },
          body: JSON.stringify({
            phone: client?.phone || '',
            clientName: client?.name || '',
            message: text,
          }),
        });
        return resp.ok
          ? { deliveryStatus: 'delivered', deliveryNote: 'Отправлено через шлюз WhatsApp' }
          : { deliveryStatus: 'failed', deliveryNote: `HTTP ${resp.status} от шлюза WhatsApp` };
      }
      return { deliveryStatus: 'queued', deliveryNote: 'Укажите Phone ID или Webhook URL' };
    } catch (err) {
      return {
        deliveryStatus: 'failed',
        deliveryNote: `Ошибка WhatsApp шлюза: ${err instanceof Error ? err.message : 'unknown'}`,
      };
    }
  }

  if (channel === 'max') {
    const maxCfg = settings?.max;
    if (!maxCfg?.enabled || !maxCfg.botToken) {
      return {
        deliveryStatus: 'queued',
        deliveryNote: 'Сохранено в диалоге (подключите Bot Token MAX в настройках)',
      };
    }
    const targetChatId = client?.maxChatId;
    const targetUserId = client?.maxUserId || (client?.max && /^\d+$/.test(client.max.replace(/^max:/, '')) ? client.max.replace(/^max:/, '') : undefined);
    if (!targetChatId && !targetUserId) {
      return {
        deliveryStatus: 'sent',
        deliveryNote: 'Бот MAX активен; ожидает первого сообщения от клиента для привязки ID',
      };
    }
    try {
      const qs = targetChatId
        ? `chat_id=${encodeURIComponent(targetChatId)}`
        : `user_id=${encodeURIComponent(targetUserId!)}`;
      const resp = await fetch(`https://platform-api.max.ru/messages?${qs}`, {
        method: 'POST',
        headers: {
          Authorization: maxCfg.botToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
      });
      if (!resp.ok) {
        const errBody = await resp.text();
        return { deliveryStatus: 'failed', deliveryNote: `MAX API: ${errBody.slice(0, 120)}` };
      }
      return {
        deliveryStatus: 'delivered',
        deliveryNote: `Доставлено через ${maxCfg.botUsername || 'MAX Bot'}`,
      };
    } catch (err) {
      return {
        deliveryStatus: 'failed',
        deliveryNote: `Ошибка сети MAX: ${err instanceof Error ? err.message : 'unknown'}`,
      };
    }
  }

  if (channel === 'vk') {
    const vkCfg = settings?.vk;
    if (!vkCfg?.enabled || !vkCfg.accessToken) {
      return {
        deliveryStatus: 'queued',
        deliveryNote: 'Сохранено в диалоге (подключите ключ доступа сообщества VK в настройках)',
      };
    }
    const rawVkId =
      client?.vkUserId ||
      (client?.vk && /^(?:vk:|id)?(\d+)$/i.test(client.vk.trim())
        ? client.vk.trim().replace(/^(?:vk:|id)/i, '')
        : undefined);
    if (!rawVkId) {
      return {
        deliveryStatus: 'sent',
        deliveryNote: 'Сообщество VK активно; ожидает входящего сообщения от клиента для привязки vk_id',
      };
    }
    try {
      const form = new URLSearchParams({
        access_token: vkCfg.accessToken,
        v: '5.199',
        peer_id: rawVkId,
        random_id: String(Math.floor(Math.random() * 2_000_000_000)),
        message: text,
      });
      const resp = await fetch('https://api.vk.com/method/messages.send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const data = (await resp.json()) as { response?: unknown; error?: { error_msg?: string } };
      if (!resp.ok || data.error) {
        return {
          deliveryStatus: 'failed',
          deliveryNote: `VK API: ${(data.error?.error_msg || `HTTP ${resp.status}`).slice(0, 120)}`,
        };
      }
      return {
        deliveryStatus: 'delivered',
        deliveryNote: `Доставлено через VK (${vkCfg.groupName || 'сообщество'})`,
      };
    } catch (err) {
      return {
        deliveryStatus: 'failed',
        deliveryNote: `Ошибка сети VK: ${err instanceof Error ? err.message : 'unknown'}`,
      };
    }
  }

  return { deliveryStatus: 'sent', deliveryNote: 'Обработано' };
}

async function startServer() {
  const app = express();
  app.use('/api/exercises/import', express.json({ limit: '50mb' }));
  app.use('/api/clients/import', express.json({ limit: '25mb' }));
  app.use('/api/clients/:id/anamnesis-files', express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '10mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  function broadcast(event: string, payload: unknown) {
    const msg = JSON.stringify({ event, payload, ts: Date.now() });
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    });
  }

  function getLocalDateParts(): { dateStr: string; monthDay: string; year: number } {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return { dateStr: `${y}-${m}-${d}`, monthDay: `${m}-${d}`, year: y };
  }

  function resolveServerPublicOrigin(db: StudioDatabase, req?: express.Request): string {
    const configured = normalizeDomainOrigin(
      db.systemSettings?.domainUrl || db.systemSettings?.publicDomainUrl
    );
    if (configured) return configured;
    if (req) {
      const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
        ?.split(',')[0]
        ?.trim();
      const host = forwardedHost || req.get('host') || '';
      if (host) {
        const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)
          ?.split(',')[0]
          ?.trim();
        const proto = forwardedProto || req.protocol || 'https';
        return `${proto}://${host}`.replace(/\/$/, '');
      }
    }
    return '';
  }

  function buildServerCabinetUrl(
    db: StudioDatabase,
    clientId: string,
    req?: express.Request
  ): string {
    const origin = resolveServerPublicOrigin(db, req);
    return `${origin}/?cabinet=client&clientId=${encodeURIComponent(clientId)}`;
  }

  function runBirthdayPushDispatch(options?: { force?: boolean; clientIds?: string[] }): NotificationLog[] {
    const db = getDb();
    if (!options?.force && db.birthdayAutomationEnabled === false) {
      return [];
    }
    const { monthDay, year } = getLocalDateParts();
    const birthdayTpl = db.templates.find((t) => t.trigger === 'birthday') || {
      id: 'tpl-birthday-push',
      name: 'Поздравление с Днём рождения (авто-Push)',
      channel: 'push' as const,
      trigger: 'birthday' as const,
      subject: 'С Днём рождения от ЭТАЛОН ПРАВИЛО!',
      body: 'Дорогой клиент {{client_name}}, поздравляем с Днём рождения! Желаем лёгкости в теле и крепкой осанки. Дарим −20% на следующую сессию в студии ({{studio_address}}). Ваш кабинет: {{cabinet_link}}',
    };

    const createdLogs: NotificationLog[] = [];
    let dirty = false;

    for (const cl of db.clients) {
      if (options?.clientIds && !options.clientIds.includes(cl.id)) continue;
      const clMd = (cl.birthDate || '').slice(5, 10);
      const isBirthdayToday = clMd === monthDay;
      if (!isBirthdayToday && !options?.force) continue;
      if (!options?.force && cl.lastBirthdayGreetingYear === year) continue;

      const studio = db.studios.find((s) => s.id === cl.studioId) || db.studios[0];
      const activeSub = db.clientSubscriptions.find((s) => s.clientId === cl.id && s.status === 'active');
      const cabinetLink = buildServerCabinetUrl(db, cl.id);

      const rendered = birthdayTpl.body
        .replace(/\{\{client_name\}\}/g, cl.name)
        .replace(/\{\{session_date\}\}/g, new Date().toISOString().slice(0, 10))
        .replace(/\{\{session_time\}\}/g, '12:00')
        .replace(/\{\{trainer_name\}\}/g, 'команда студии')
        .replace(/\{\{service_name\}\}/g, 'Праздничная сессия ПравИло')
        .replace(/\{\{studio_address\}\}/g, studio?.address || '')
        .replace(/\{\{amount\}\}/g, '3360')
        .replace(/\{\{remaining_sessions\}\}/g, String(activeSub?.remainingSessions ?? 0))
        .replace(/\{\{cabinet_link\}\}/g, cabinetLink);

      const log: NotificationLog = {
        id: uid('nlog'),
        templateId: birthdayTpl.id,
        channel: 'push',
        recipientName: cl.name,
        recipientContact: cl.telegram || cl.email || cl.phone,
        clientId: cl.id,
        subject: birthdayTpl.subject,
        messagePreview: rendered,
        cabinetLink,
        status: 'delivered',
        sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      };

      db.notificationLogs.unshift(log);
      cl.lastBirthdayGreetingYear = year;
      createdLogs.push(log);
      dirty = true;
      broadcast('notification:push', log);
    }

    if (dirty) {
      saveDb(db);
    }
    return createdLogs;
  }

  // Run automatic birthday check at server boot and hourly
  runBirthdayPushDispatch();
  const birthdayTimer = setInterval(() => {
    runBirthdayPushDispatch();
  }, 60 * 60 * 1000);
  birthdayTimer.unref();

  wss.on('connection', (ws) => {
    let alive = true;
    ws.on('pong', () => {
      alive = true;
    });
    ws.send(JSON.stringify({ event: 'ws:connected', payload: { ok: true }, ts: Date.now() }));
    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed?.event === 'telemetry:live') {
          broadcast('telemetry:live', parsed.payload);
        }
      } catch {
        // Ignore malformed frame
      }
    });
    const pingTimer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        clearInterval(pingTimer);
        return;
      }
      if (!alive) {
        ws.terminate();
        clearInterval(pingTimer);
        return;
      }
      alive = false;
      try {
        ws.ping();
      } catch {
        clearInterval(pingTimer);
      }
    }, 25_000);
    pingTimer.unref();
    ws.on('close', () => clearInterval(pingTimer));
  });

  // Auth middleware
  function requireAuth(roles?: UserRole[]) {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
      const payload = verifyToken(token);
      if (!payload) {
        return res.status(401).json({ error: 'Требуется авторизация' });
      }
      const db = getDb();
      const user = db.users.find((u) => u.id === payload.userId);
      if (!user || !user.active || user.employmentStatus === 'fired') {
        return res.status(401).json({ error: 'Доступ к приложению закрыт или аккаунт отключён' });
      }
      if ((user.role === 'admin' || user.role === 'trainer') && user.ownerApproved === false) {
        return res.status(403).json({ error: 'Доступ к приложению сотрудника ожидает подтверждения владельца' });
      }
      if ((payload.tokenVersion ?? 1) !== (user.tokenVersion ?? 1)) {
        return res.status(401).json({ error: 'Сессия аннулирована после сброса пароля. Войдите заново.' });
      }
      if (roles && !roles.includes(user.role)) {
        return res.status(403).json({ error: 'Недостаточно прав доступа для этой операции' });
      }
      (req as express.Request & { currentUser: UserAccount }).currentUser = stripPassword(user);
      next();
    };
  }

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Login (supports login or email, enforces employmentStatus, ownerApproved, appFlavor, and optional E-mail 2FA)
  app.post('/api/auth/login', async (req, res) => {
    const { login, password, emailCode, appFlavor } = req.body as {
      login?: string;
      password?: string;
      emailCode?: string;
      appFlavor?: string;
    };
    if (!login || !password) {
      return res.status(400).json({ error: 'Введите логин (или E-mail) и пароль' });
    }
    const db = getDb();
    const q = login.trim().toLowerCase();
    const qPhoneDigits = normalizeClientPhoneDigits(login);
    let found = db.users.find(
      (u) => u.login.toLowerCase() === q || (u.email && u.email.toLowerCase() === q)
    );
    if (!found && qPhoneDigits.length >= 10) {
      const phoneMatches = db.users.filter((u) => {
        const list = normalizePhoneList(u.phone, u.phones);
        return list.some((p) => normalizeClientPhoneDigits(p) === qPhoneDigits);
      });
      if (phoneMatches.length === 1) {
        found = phoneMatches[0];
      }
    }
    if (!found) {
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }
    if (!found.active || found.employmentStatus === 'fired') {
      return res.status(403).json({
        error: 'Доступ к приложению закрыт (сотрудник уволен). Учётная запись сохранена в базе на случай возврата — восстановить доступ может владелец.',
      });
    }
    if ((found.role === 'admin' || found.role === 'trainer') && found.ownerApproved === false) {
      return res.status(403).json({
        error: 'Учётная запись сотрудника ещё не подтверждена владельцем. Дождитесь подтверждения доступа.',
      });
    }
    if (appFlavor === 'trainer' && found.role !== 'trainer' && found.role !== 'owner') {
      return res.status(403).json({
        error: 'В приложение тренера могут войти только подтверждённые активные тренеры или владелец.',
      });
    }
    if (appFlavor === 'admin' && found.role !== 'admin' && found.role !== 'owner') {
      return res.status(403).json({
        error: 'В приложение администратора могут войти только подтверждённые активные администраторы или владелец.',
      });
    }
    const valid = bcrypt.compareSync(password, found.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }

    if (db.systemSettings?.requireEmailVerificationOnLogin && found.email) {
      if (!emailCode || !emailCode.trim()) {
        const sendRes = await sendEmailCode({
          db,
          user: found,
          email: found.email,
          purpose: 'login_2fa',
        });
        return res.status(403).json({
          requiresEmailCode: true,
          maskedEmail: sendRes.maskedEmail,
          sentViaSmtp: sendRes.sentViaSmtp,
          error: sendRes.sentViaSmtp
            ? `Код подтверждения отправлен на ${sendRes.maskedEmail}`
            : 'Включена проверка по E-mail, но SMTP не настроен. Отключите требование 2FA у владельца или настройте SMTP.',
        });
      }
      const check = verifyEmailCode({
        userId: found.id,
        purpose: 'login_2fa',
        code: emailCode,
        consume: true,
      });
      if (!check.ok) {
        return res.status(401).json({ requiresEmailCode: true, error: check.error });
      }
      found.emailVerified = true;
    }

    found.lastLoginAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    saveDb(db);

    const token = signToken({
      userId: found.id,
      role: found.role,
      tokenVersion: found.tokenVersion ?? 1,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    });
    res.json({ token, user: stripPassword(found) });
  });

  // Simple Self-Registration for Clients (PWA / Web Client App)
  app.post('/api/auth/register-client', (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkClientRegisterRateLimit(clientIp)) {
      return res.status(429).json({
        error: 'Слишком много попыток регистрации. Попробуйте снова через несколько минут.',
      });
    }

    const body = (req.body || {}) as {
      name?: string;
      phone?: string;
      phones?: string[];
      login?: string;
      password?: string;
      email?: string;
      studioId?: string;
    };

    const cleanName = typeof body.name === 'string' ? body.name.trim() : '';
    const regPhonePayload = buildPhonePayload(
      Array.isArray(body.phones) ? body.phones : body.phone ? [body.phone] : [],
      body.phone
    );
    const cleanPhone = regPhonePayload.phone;
    const cleanPhones = regPhonePayload.phones;
    const phoneDigits = normalizeClientPhoneDigits(cleanPhone);
    const cleanLogin = typeof body.login === 'string' ? body.login.trim() : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';
    const cleanEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ error: 'Укажите имя и фамилию (от 2 до 100 символов)' });
    }
    if (phoneDigits.length < 7) {
      return res.status(400).json({ error: 'Укажите корректный номер телефона' });
    }
    if (!/^\S{2,64}$/.test(cleanLogin)) {
      return res.status(400).json({
        error: 'Логин должен содержать от 2 до 64 символов без пробелов',
      });
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({
        error: 'Пароль должен содержать от 6 до 128 символов',
      });
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Указан некорректный формат E-mail' });
    }

    const db = getDb();
    if (db.users.some((u) => u.login.toLowerCase() === cleanLogin.toLowerCase())) {
      return res.status(409).json({
        error: 'Этот логин уже занят. Выберите другой или войдите в кабинет.',
      });
    }
    if (cleanEmail && db.users.some((u) => u.email && u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({
        error: 'Этот E-mail уже зарегистрирован. Попробуйте войти по почте или восстановить пароль.',
      });
    }

    const matchedStudio =
      (typeof body.studioId === 'string' &&
        body.studioId.trim() &&
        db.studios.find((s) => s.id === body.studioId!.trim() && s.active !== false)) ||
      db.studios.find((s) => s.active !== false) ||
      db.studios[0];
    const resolvedStudioId = matchedStudio?.id ?? null;

    const initials =
      cleanName
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'КЛ';

    const nowStamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const newUser: StoredUserAccount = {
      id: uid('u'),
      login: cleanLogin,
      passwordHash: bcrypt.hashSync(rawPassword, 8),
      name: cleanName,
      role: 'client',
      studioId: resolvedStudioId,
      phone: cleanPhone,
      phones: cleanPhones,
      email: cleanEmail,
      emailVerified: false,
      employmentStatus: 'working',
      ownerApproved: true,
      ownerApprovedAt: nowStamp,
      ownerApprovedBy: 'Самостоятельная регистрация клиента',
      tokenVersion: 1,
      lastLoginAt: nowStamp,
      telegramHandle: '',
      avatarInitials: initials,
      active: true,
    };
    db.users.push(newUser);

    // Link existing unclaimed studio client profile by phone/email so past sessions & anthropometry appear automatically
    let linkedClientProfile = db.clients.find(
      (c) =>
        !c.userId &&
        ((phoneDigits.length >= 7 &&
          normalizePhoneList(c.phone, c.phones).some(
            (p) => normalizeClientPhoneDigits(p) === phoneDigits
          )) ||
          (cleanEmail && c.email && c.email.trim().toLowerCase() === cleanEmail))
    );

    let createdClientProfile = false;
    if (linkedClientProfile) {
      linkedClientProfile.userId = newUser.id;
      if (!linkedClientProfile.email && cleanEmail) linkedClientProfile.email = cleanEmail;
      if (!linkedClientProfile.phone && cleanPhone) linkedClientProfile.phone = cleanPhone;
      const mergedPhones = normalizePhoneList(linkedClientProfile.phone, [
        ...(linkedClientProfile.phones || []),
        ...cleanPhones,
      ]);
      linkedClientProfile.phones = mergedPhones;
      if (!linkedClientProfile.phone && mergedPhones[0]) linkedClientProfile.phone = mergedPhones[0];
      if (!linkedClientProfile.name?.trim()) linkedClientProfile.name = cleanName;
      if (!linkedClientProfile.studioId && resolvedStudioId) {
        linkedClientProfile.studioId = resolvedStudioId;
      }
    } else {
      linkedClientProfile = {
        id: uid('cl'),
        userId: newUser.id,
        name: cleanName,
        gender: 'male',
        clientStatus: 'active',
        phone: cleanPhone,
        phones: cleanPhones,
        email: cleanEmail,
        telegram: '',
        studioId: resolvedStudioId || db.studios[0]?.id || 'st-tverskaya',
        birthYear: 1990,
        birthDate: '1990-05-14',
        goal: 'Оздоровление, вытяжение и улучшение самочувствия',
        contraindications: 'Уточнить перед первой сессией',
        anthropometry: [],
        notes: [],
        npsScore: 95,
        totalSessions: 0,
        lastVisitDate: new Date().toISOString().slice(0, 10),
      };
      db.clients.unshift(linkedClientProfile);
      createdClientProfile = true;
    }

    saveDb(db);
    const safeUser = stripPassword(newUser);
    broadcast('user:updated', { user: safeUser });
    broadcast(createdClientProfile ? 'client:created' : 'client:updated', linkedClientProfile);

    const token = signToken({
      userId: newUser.id,
      role: 'client',
      tokenVersion: 1,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    });
    res.status(201).json({ token, user: safeUser });
  });

  app.get('/api/auth/me', requireAuth(), (req, res) => {
    const user = (req as express.Request & { currentUser: UserAccount }).currentUser;
    res.json({ user });
  });

  function makeAvatarInitials(fullName: string): string {
    const letters = fullName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
    return letters || 'ПП';
  }

  app.patch('/api/auth/profile', requireAuth(), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === currentUser.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    const {
      login,
      name,
      phone,
      phones,
      email,
      telegramHandle,
      studioId,
      gender,
      birthDate,
      goal,
      contraindications,
      avatarUrl,
      trainerProfile,
    } = (req.body || {}) as {
      login?: string;
      name?: string;
      phone?: string;
      phones?: string[];
      email?: string;
      telegramHandle?: string;
      studioId?: string | null;
      gender?: 'male' | 'female';
      birthDate?: string;
      goal?: string;
      contraindications?: string;
      avatarUrl?: string;
      trainerProfile?: unknown;
    };

    if (typeof login === 'string') {
      const nextLogin = login.trim();
      if (nextLogin.length < 2 || /\s/.test(nextLogin)) {
        return res.status(400).json({
          error: 'Логин должен содержать минимум 2 символа без пробелов',
        });
      }
      if (
        db.users.some(
          (other) => other.id !== user.id && other.login.toLowerCase() === nextLogin.toLowerCase()
        )
      ) {
        return res.status(409).json({ error: 'Такой логин уже занят' });
      }
      user.login = nextLogin;
    }

    if (typeof name === 'string') {
      const trimmed = name.trim();
      if (!trimmed) {
        return res.status(400).json({ error: 'ФИО не может быть пустым' });
      }
      user.name = trimmed;
      user.avatarInitials = makeAvatarInitials(trimmed);
    }
    if (Array.isArray(phones)) {
      const pPayload = buildPhonePayload(phones, typeof phone === 'string' ? phone : undefined);
      user.phone = pPayload.phone;
      user.phones = pPayload.phones;
    } else if (typeof phone === 'string') {
      const pPayload = buildPhonePayload([phone]);
      user.phone = pPayload.phone;
      user.phones = pPayload.phones;
    }
    if (typeof telegramHandle === 'string') user.telegramHandle = telegramHandle.trim();
    if (typeof studioId === 'string' && db.studios.some((s) => s.id === studioId)) {
      user.studioId = studioId;
    }
    if (avatarUrl !== undefined) {
      const cleanAvatar = sanitizeAvatarUrl(avatarUrl);
      if (cleanAvatar === '') {
        user.avatarUrl = undefined;
      } else if (cleanAvatar) {
        user.avatarUrl = cleanAvatar;
      } else if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
        return res.status(400).json({ error: 'Некорректный формат фото профиля' });
      }
    }
    if (typeof email === 'string') {
      const nextEmail = email.trim().toLowerCase();
      if (nextEmail !== (user.email || '').toLowerCase()) {
        user.email = nextEmail;
        user.emailVerified = false;
      }
    }
    if (
      trainerProfile !== undefined &&
      (user.role === 'trainer' || user.role === 'owner' || user.role === 'admin')
    ) {
      user.trainerProfile = sanitizeTrainerProfile(trainerProfile);
    }

    const linkedClient = db.clients.find((c) => c.userId === user.id);
    if (linkedClient) {
      linkedClient.name = user.name;
      linkedClient.phone = user.phone;
      linkedClient.phones = user.phones ? [...user.phones] : user.phone ? [user.phone] : [];
      linkedClient.email = user.email;
      linkedClient.telegram = user.telegramHandle;
      if (avatarUrl !== undefined) {
        linkedClient.avatarUrl = user.avatarUrl;
      }
      if (user.studioId && db.studios.some((s) => s.id === user.studioId)) {
        linkedClient.studioId = user.studioId;
      }
      if (gender === 'male' || gender === 'female') {
        linkedClient.gender = gender;
      }
      if (typeof birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
        if (birthDate !== linkedClient.birthDate) {
          linkedClient.lastBirthdayGreetingYear = undefined;
        }
        linkedClient.birthDate = birthDate;
        linkedClient.birthYear = Number(birthDate.slice(0, 4)) || linkedClient.birthYear;
      }
      if (typeof goal === 'string') linkedClient.goal = goal.trim();
      if (typeof contraindications === 'string') {
        linkedClient.contraindications = contraindications.trim();
      }
    }

    saveDb(db);
    const safeUser = stripPassword(user);
    broadcast('user:updated', safeUser);
    if (linkedClient) {
      broadcast('client:updated', linkedClient);
    }
    res.json({ user: safeUser, client: linkedClient || null });
  });

  app.post('/api/auth/request-email-code', async (req, res) => {
    const db = getDb();
    const { loginOrEmail, email, purpose } = (req.body || {}) as {
      loginOrEmail?: string;
      email?: string;
      purpose?: 'verify_email' | 'reset_password';
    };

    const targetPurpose: 'verify_email' | 'reset_password' =
      purpose === 'verify_email' ? 'verify_email' : 'reset_password';

    let user: (UserAccount & { passwordHash: string }) | undefined;
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const payload = verifyToken(authHeader.slice(7));
      if (payload) {
        user = db.users.find((u) => u.id === payload.userId && u.active);
      }
    }

    if (!user && loginOrEmail) {
      const q = loginOrEmail.trim().toLowerCase();
      user = db.users.find(
        (u) => u.login.toLowerCase() === q || (u.email && u.email.toLowerCase() === q)
      );
    }

    if (
      !user ||
      !user.active ||
      user.employmentStatus === 'fired' ||
      ((user.role === 'admin' || user.role === 'trainer') && user.ownerApproved === false)
    ) {
      return res.status(404).json({ error: 'Активная подтверждённая учётная запись с таким логином или E-mail не найдена' });
    }

    const targetEmail = (email || user.email || '').trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      return res.status(400).json({ error: 'Для этой учётной записи не указан корректный E-mail' });
    }
    if (email && user.email !== targetEmail && targetPurpose === 'verify_email') {
      user.email = targetEmail.toLowerCase();
      user.emailVerified = false;
      saveDb(db);
    }

    const result = await sendEmailCode({
      db,
      user,
      email: targetEmail,
      purpose: targetPurpose,
    });

    if (result.error) {
      return res.status(400).json({ error: `Ошибка отправки письма: ${result.error}` });
    }

    res.json({
      ok: true,
      maskedEmail: result.maskedEmail,
      sentViaSmtp: result.sentViaSmtp,
      smtpConfigured: result.smtpConfigured,
      message: result.sentViaSmtp
        ? `Код подтверждения отправлен на ${result.maskedEmail}`
        : `SMTP-сервер рассылки не включён. Настройте E-mail SMTP в «Рассылки и чаты» или обратитесь к администратору для сброса пароля.`,
    });
  });

  app.post('/api/auth/confirm-email', requireAuth(), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const { code } = req.body as { code?: string };
    if (!code || !code.trim()) {
      return res.status(400).json({ error: 'Введите код из письма' });
    }
    const check = verifyEmailCode({
      userId: currentUser.id,
      purpose: 'verify_email',
      code,
      consume: true,
    });
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === currentUser.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    user.emailVerified = true;
    saveDb(db);
    broadcast('user:updated', { user: stripPassword(user) });
    res.json({ ok: true, user: stripPassword(user) });
  });

  app.post('/api/auth/reset-password-by-email', (req, res) => {
    const { loginOrEmail, code, newPassword } = req.body as {
      loginOrEmail?: string;
      code?: string;
      newPassword?: string;
    };
    if (!loginOrEmail || !code || !newPassword) {
      return res.status(400).json({ error: 'Заполните логин/E-mail, код и новый пароль' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Новый пароль должен содержать минимум 6 символов' });
    }
    const db = getDb();
    const q = loginOrEmail.trim().toLowerCase();
    const user = db.users.find(
      (u) => u.login.toLowerCase() === q || (u.email && u.email.toLowerCase() === q)
    );
    if (
      !user ||
      !user.active ||
      user.employmentStatus === 'fired' ||
      ((user.role === 'admin' || user.role === 'trainer') && user.ownerApproved === false)
    ) {
      return res.status(404).json({ error: 'Учётная запись не найдена, не подтверждена владельцем или заблокирована' });
    }
    const check = verifyEmailCode({
      userId: user.id,
      purpose: 'reset_password',
      code,
      consume: true,
    });
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    user.passwordHash = bcrypt.hashSync(newPassword, 8);
    user.tokenVersion = (user.tokenVersion ?? 1) + 1;
    user.emailVerified = true;
    saveDb(db);
    broadcast('user:access-revoked', { userId: user.id, reason: 'Пароль обновлён' });
    res.json({ ok: true, message: 'Пароль успешно изменён. Теперь можно войти с новым паролем.' });
  });

  app.post('/api/auth/change-password', requireAuth(), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'Новый пароль должен содержать минимум 6 символов' });
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === currentUser.id);
    if (!user || !bcrypt.compareSync(currentPassword, user.passwordHash)) {
      return res.status(400).json({ error: 'Текущий пароль указан неверно' });
    }
    user.passwordHash = bcrypt.hashSync(newPassword, 8);
    user.tokenVersion = (user.tokenVersion ?? 1) + 1;
    saveDb(db);
    const freshToken = signToken({
      userId: user.id,
      role: user.role,
      tokenVersion: user.tokenVersion,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    });
    res.json({ ok: true, token: freshToken });
  });

  // Full / Role-Scoped State
  app.get('/api/state', requireAuth(), (req, res) => {
    const user = (req as express.Request & { currentUser: UserAccount }).currentUser;
    // Check if any client's birthday is today and auto-push hasn't fired yet this year
    runBirthdayPushDispatch();
    const db = getDb();
    const safeUsers = db.users.map(stripPassword);

    if (user.role === 'client') {
      const clientProfile = resolveClientProfileForUser(db, user);
      const clientId = clientProfile?.id;
      return res.json({
        studios: db.studios,
        users: safeUsers.filter((u) => u.role === 'trainer' || u.id === user.id),
        schedules: db.schedules,
        services: db.services.filter((s) => s.active),
        promos: db.promos.filter((p) => p.active),
        subscriptionPlans: db.subscriptionPlans.filter((p) => p.active),
        clientSubscriptions: db.clientSubscriptions.filter((s) => s.clientId === clientId && s.status !== 'archived'),
        subscriptionUsages: db.subscriptionUsages.filter((u) => u.clientId === clientId),
        exercises: [],
        programs: db.programs.filter((p) => !p.clientId || p.clientId === clientId),
        clients: clientProfile ? [clientProfile] : [],
        bookings: db.bookings.filter((b) => b.clientId === clientId),
        equipment: [],
        sessions: db.sessions.filter((s) => s.clientId === clientId),
        templates: [],
        notificationLogs: db.notificationLogs.filter((n) => n.clientId === clientId),
        birthdayAutomationEnabled: db.birthdayAutomationEnabled ?? true,
        messagingSettings: undefined,
        messengerMessages: (db.messengerMessages || []).filter(
          (m) => m.clientId === clientId || m.clientId === 'general_chat'
        ),
        trainerPosts: (db.trainerPosts || []).filter((p) => p.status === 'published'),
        reviews: db.reviews || [],
        brandAbout: db.brandAbout || DEFAULT_BRAND_ABOUT,
        legalAcceptances: (db.legalAcceptances || []).filter((r) => r.userId === user.id),
        legalDocuments: mergeLegalAgreements(db.legalDocuments),
        legalBundleVersion: db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION,
        publicDomainUrl: normalizeDomainOrigin(
          db.systemSettings?.domainUrl || db.systemSettings?.publicDomainUrl
        ),
      });
    }

    if (user.role === 'trainer') {
      const assignedClientIds = getTrainerAssignedClientIds(db, user.id, user.name);
      const trainerClients = db.clients
        .filter((c) => assignedClientIds.has(c.id))
        .map(redactClientForTrainer);
      const trainerBookings = db.bookings.filter((b) => b.trainerId === user.id);
      const trainerSessions = db.sessions
        .filter((s) => s.trainerId === user.id || assignedClientIds.has(s.clientId))
        .map((s) => (s.trainerId === user.id ? s : { ...s, amountPaidRub: 0 }));
      const trainerSchedules = db.schedules.filter((s) => s.trainerId === user.id);
      const trainerClientSubscriptions = db.clientSubscriptions.filter((s) =>
        assignedClientIds.has(s.clientId)
      );
      const trainerUsers = safeUsers
        .filter((u) => u.id === user.id || u.role === 'trainer')
        .map((u) =>
          u.id === user.id
            ? u
            : { ...u, phone: '', phones: [], email: '', telegramHandle: '' }
        );

      return res.json({
        studios: db.studios,
        users: trainerUsers,
        schedules: trainerSchedules,
        services: db.services.filter((s) => s.active),
        promos: db.promos.filter((p) => p.active),
        subscriptionPlans: db.subscriptionPlans.filter((p) => p.active),
        clientSubscriptions: trainerClientSubscriptions,
        subscriptionUsages: [],
        exercises: db.exercises.filter((ex) => canUserViewExercise(ex, user)),
        programs: db.programs,
        clients: trainerClients,
        bookings: trainerBookings,
        equipment: db.equipment,
        sessions: trainerSessions,
        templates: [],
        notificationLogs: [],
        birthdayAutomationEnabled: db.birthdayAutomationEnabled ?? true,
        messagingSettings: undefined,
        messengerMessages: (db.messengerMessages || []).filter(
          (m) => m.clientId === 'general_chat' || assignedClientIds.has(m.clientId)
        ),
        trainerPosts: (db.trainerPosts || []).filter(
          (p) => p.trainerId === user.id || p.status === 'published'
        ),
        reviews: db.reviews || [],
        brandAbout: db.brandAbout || DEFAULT_BRAND_ABOUT,
        publicDomainUrl: normalizeDomainOrigin(
          db.systemSettings?.domainUrl || db.systemSettings?.publicDomainUrl
        ),
        legalAcceptances: (db.legalAcceptances || []).filter((r) => r.userId === user.id),
        legalDocuments: mergeLegalAgreements(db.legalDocuments),
        legalBundleVersion: db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION,
      });
    }

    res.json({
      studios: db.studios,
      users: safeUsers,
      schedules: db.schedules,
      services: db.services,
      promos: db.promos,
      subscriptionPlans: db.subscriptionPlans,
      clientSubscriptions: db.clientSubscriptions,
      subscriptionUsages: db.subscriptionUsages,
      exercises: db.exercises.filter((ex) => canUserViewExercise(ex, user)),
      programs: db.programs,
      clients: db.clients,
      bookings: db.bookings,
      equipment: db.equipment,
      sessions: db.sessions,
      templates: db.templates,
      notificationLogs: db.notificationLogs,
      birthdayAutomationEnabled: db.birthdayAutomationEnabled ?? true,
      messagingSettings: sanitizeMessagingSettings(db.messagingSettings),
      messengerMessages: db.messengerMessages || [],
      trainerPosts: db.trainerPosts || [],
      reviews: db.reviews || [],
      brandAbout: db.brandAbout || DEFAULT_BRAND_ABOUT,
      publicDomainUrl: normalizeDomainOrigin(
        db.systemSettings?.domainUrl || db.systemSettings?.publicDomainUrl
      ),
      legalAcceptances:
        user.role === 'owner'
          ? db.legalAcceptances || []
          : (db.legalAcceptances || []).filter((r) => r.userId === user.id),
      legalDocuments: mergeLegalAgreements(db.legalDocuments),
      legalBundleVersion: db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION,
    });
  });

  // Studios
  function sanitizeStudioPhotos(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!isValidStudioPhotoSrc(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      result.push(trimmed);
      if (result.length >= 10) break;
    }
    return result;
  }

  app.post('/api/studios', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const body = req.body as Partial<Studio>;
    if (!body.name?.trim() || !body.address?.trim()) {
      return res.status(400).json({ error: 'Укажите название и адрес студии' });
    }
    const schedule = parseStudioScheduleHours({
      openHours: body.openHours,
      weekdayOpenHours: body.weekdayOpenHours,
      weekendOpenHours: body.weekendOpenHours,
      weekendMode: body.weekendMode,
      holidays: body.holidays,
    });
    if (schedule.weekday.end <= schedule.weekday.start) {
      return res.status(400).json({ error: 'В будни время закрытия должно быть позже открытия' });
    }
    if (schedule.weekend.end <= schedule.weekend.start) {
      return res.status(400).json({ error: 'В выходные время закрытия должно быть позже открытия' });
    }
    const formatted = formatStudioOpenHours(
      schedule.weekday,
      schedule.weekend,
      schedule.weekendMode
    );
    const studioPhonePayload = buildPhonePayload(
      Array.isArray(body.phones) ? body.phones : body.phone ? [body.phone] : [],
      body.phone || '+7 495 000-00-00'
    );
    const studio: Studio = {
      id: uid('st'),
      name: body.name.trim(),
      city: body.city?.trim() || 'Москва',
      address: body.address.trim(),
      phone: studioPhonePayload.phone || '+7 495 000-00-00',
      phones:
        studioPhonePayload.phones.length > 0
          ? studioPhonePayload.phones
          : ['+7 495 000-00-00'],
      email: typeof body.email === 'string' ? body.email.trim().slice(0, 120) : '',
      routeHint: typeof body.routeHint === 'string' ? body.routeHint.trim().slice(0, 240) : '',
      socials: sanitizeStudioSocials(body.socials),
      openHours: formatted.openHours,
      weekdayOpenHours: formatted.weekdayOpenHours,
      weekendOpenHours: formatted.weekendOpenHours,
      weekendMode: formatted.weekendMode,
      holidays: schedule.holidays,
      framesCount: Math.max(1, Math.min(20, Number(body.framesCount) || 1)),
      active: body.active !== undefined ? Boolean(body.active) : true,
      monthlyTargetRevenue: Math.max(0, Number(body.monthlyTargetRevenue) || 450000),
      description: typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '',
      photos: sanitizeStudioPhotos(body.photos),
    };
    db.studios.push(studio);
    saveDb(db);
    broadcast('studio:updated', studio);
    res.json(studio);
  });

  app.patch('/api/studios/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const studio = db.studios.find((s) => s.id === req.params.id);
    if (!studio) return res.status(404).json({ error: 'Студия не найдена' });
    const body = req.body as Partial<Studio>;
    if (body.name !== undefined && !String(body.name).trim()) {
      return res.status(400).json({ error: 'Название студии не может быть пустым' });
    }
    if (body.address !== undefined && !String(body.address).trim()) {
      return res.status(400).json({ error: 'Адрес студии не может быть пустым' });
    }
    if (
      typeof body.openHours === 'string' ||
      typeof body.weekdayOpenHours === 'string' ||
      typeof body.weekendOpenHours === 'string' ||
      body.weekendMode !== undefined
    ) {
      const base = parseStudioScheduleHours(studio);
      const incoming = parseStudioScheduleHours({
        openHours: body.openHours,
        weekdayOpenHours: body.weekdayOpenHours,
        weekendOpenHours: body.weekendOpenHours,
        weekendMode: body.weekendMode,
      });
      const weekday =
        typeof body.weekdayOpenHours === 'string' || typeof body.openHours === 'string'
          ? incoming.weekday
          : base.weekday;
      const weekend =
        typeof body.weekendOpenHours === 'string' || typeof body.openHours === 'string'
          ? incoming.weekend
          : base.weekend;
      const nextWeekendMode =
        body.weekendMode !== undefined
          ? normalizeWeekendMode(body.weekendMode)
          : base.weekendMode;

      if (weekday.end <= weekday.start) {
        return res.status(400).json({ error: 'В будни время закрытия должно быть позже открытия' });
      }
      if (weekend.end <= weekend.start) {
        return res.status(400).json({ error: 'В выходные время закрытия должно быть позже открытия' });
      }
      const formatted = formatStudioOpenHours(weekday, weekend, nextWeekendMode);
      studio.openHours = formatted.openHours;
      studio.weekdayOpenHours = formatted.weekdayOpenHours;
      studio.weekendOpenHours = formatted.weekendOpenHours;
      studio.weekendMode = formatted.weekendMode;
    }
    if (Array.isArray(body.holidays)) {
      studio.holidays = sanitizeStudioHolidays(body.holidays);
    }
    if (typeof body.name === 'string') studio.name = body.name.trim();
    if (typeof body.city === 'string') studio.city = body.city.trim() || 'Москва';
    if (typeof body.address === 'string') studio.address = body.address.trim();
    if (Array.isArray(body.phones)) {
      const pPayload = buildPhonePayload(
        body.phones,
        typeof body.phone === 'string' ? body.phone : undefined
      );
      studio.phone = pPayload.phone;
      studio.phones = pPayload.phones;
    } else if (typeof body.phone === 'string') {
      const pPayload = buildPhonePayload([body.phone]);
      studio.phone = pPayload.phone;
      studio.phones = pPayload.phones;
    }
    if (typeof body.email === 'string') studio.email = body.email.trim().slice(0, 120);
    if (typeof body.routeHint === 'string') {
      studio.routeHint = body.routeHint.trim().slice(0, 240);
    }
    if (body.socials !== undefined) {
      studio.socials = sanitizeStudioSocials(body.socials);
    }
    if (body.framesCount !== undefined) {
      studio.framesCount = Math.max(1, Math.min(20, Number(body.framesCount) || 1));
    }
    if (body.active !== undefined) studio.active = Boolean(body.active);
    if (body.monthlyTargetRevenue !== undefined) {
      studio.monthlyTargetRevenue = Math.max(0, Number(body.monthlyTargetRevenue) || 0);
    }
    if (typeof body.description === 'string') {
      studio.description = body.description.trim().slice(0, 2000);
    }
    if (body.photos !== undefined) {
      studio.photos = sanitizeStudioPhotos(body.photos);
    }
    saveDb(db);
    broadcast('studio:updated', studio);
    res.json(studio);
  });

  app.put('/api/brand-about', requireAuth(['owner']), (req, res) => {
    const db = getDb();
    const updated = sanitizeBrandAboutInput(
      req.body,
      db.brandAbout || DEFAULT_BRAND_ABOUT
    );
    db.brandAbout = updated;
    saveDb(db);
    broadcast('brand-about:updated', updated);
    res.json(updated);
  });

  app.delete('/api/studios/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const idx = db.studios.findIndex((s) => s.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Студия не найдена' });
    if (db.studios.length <= 1) {
      return res.status(400).json({ error: 'В сети должна оставаться хотя бы одна студия' });
    }
    const deletedId = db.studios[idx].id;
    db.studios.splice(idx, 1);
    const fallbackStudioId = db.studios[0]?.id || null;
    db.users.forEach((u) => {
      if (u.studioId === deletedId) {
        u.studioId = fallbackStudioId;
      }
    });
    db.schedules = db.schedules.filter((sch) => sch.studioId !== deletedId);
    if (Array.isArray(db.reviews)) {
      db.reviews = db.reviews.filter(
        (r) => !(r.targetType === 'studio' && r.targetId === deletedId)
      );
    }
    saveDb(db);
    broadcast('studio:deleted', { id: deletedId });
    res.json({ ok: true, id: deletedId });
  });

  // Reviews / Ratings for Studios & Trainers
  app.get('/api/reviews', requireAuth(), (_req, res) => {
    const db = getDb();
    res.json(db.reviews || []);
  });

  app.post('/api/reviews', requireAuth(['client']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    if (!db.reviews) db.reviews = [];

    const body = req.body as {
      targetType?: ReviewTargetType;
      targetId?: string;
      rating?: number;
      comment?: string;
    };
    const targetType = body.targetType;
    const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
    const rating = Math.round(Number(body.rating));
    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 1000) : '';

    if (targetType !== 'studio' && targetType !== 'trainer') {
      return res.status(400).json({ error: 'Некорректный тип оценки' });
    }
    if (!targetId) {
      return res.status(400).json({ error: 'Укажите объект оценки' });
    }
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Оценка должна быть от 1 до 5' });
    }

    if (targetType === 'studio') {
      const studio = db.studios.find((s) => s.id === targetId);
      if (!studio) return res.status(404).json({ error: 'Студия не найдена' });
    } else {
      const trainer = db.users.find((u) => u.id === targetId && u.role === 'trainer');
      if (!trainer) return res.status(404).json({ error: 'Тренер не найден' });
    }

    const clientProfile = resolveClientProfileForUser(db, currentUser);
    const clientKey = clientProfile?.id || currentUser.id;
    const authorName = clientProfile?.name || currentUser.name;
    const todayStr = new Date().toISOString().slice(0, 10);

    const existing = db.reviews.find(
      (r) =>
        r.targetType === targetType &&
        r.targetId === targetId &&
        (r.clientId === clientKey || r.clientId === currentUser.id)
    );

    if (existing) {
      existing.rating = rating;
      existing.comment = comment;
      existing.authorName = authorName;
      existing.updatedAt = todayStr;
      saveDb(db);
      broadcast('review:updated', existing);
      return res.json(existing);
    }

    const review: RatingReview = {
      id: uid('rev'),
      targetType,
      targetId,
      clientId: clientKey,
      authorName,
      rating,
      comment,
      createdAt: todayStr,
    };
    db.reviews.unshift(review);
    saveDb(db);
    broadcast('review:updated', review);
    res.json(review);
  });

  app.delete('/api/reviews/:id', requireAuth(['owner', 'admin', 'client']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    if (!db.reviews) db.reviews = [];
    const idx = db.reviews.findIndex((r) => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Отзыв не найден' });
    const rev = db.reviews[idx];
    if (currentUser.role === 'client') {
      const clientProfile = resolveClientProfileForUser(db, currentUser);
      const clientKey = clientProfile?.id || currentUser.id;
      if (rev.clientId !== clientKey && rev.clientId !== currentUser.id) {
        return res.status(403).json({ error: 'Можно удалять только собственный отзыв' });
      }
    }
    db.reviews.splice(idx, 1);
    saveDb(db);
    broadcast('review:deleted', { id: rev.id });
    res.json({ ok: true, id: rev.id });
  });

  // Users / Staff Accounts
  app.post('/api/users', requireAuth(['owner', 'admin']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const { login, password, name, role, studioId, phone, phones, email, telegramHandle } = req.body as {
      login?: string;
      password?: string;
      name?: string;
      role?: UserRole;
      studioId?: string | null;
      phone?: string;
      phones?: string[];
      email?: string;
      telegramHandle?: string;
    };
    if (!login || !password || !name || !role) {
      return res.status(400).json({ error: 'Заполните логин, пароль, ФИО и роль' });
    }
    const cleanLogin = login.trim();
    if (cleanLogin.length < 2 || /\s/.test(cleanLogin)) {
      return res.status(400).json({
        error: 'Логин должен содержать минимум 2 символа без пробелов',
      });
    }
    if (!['owner', 'admin', 'trainer', 'client'].includes(role)) {
      return res.status(400).json({ error: 'Указана некорректная роль пользователя' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Пароль должен содержать минимум 6 символов' });
    }
    if (currentUser.role === 'admin' && (role === 'owner' || role === 'admin')) {
      return res.status(403).json({ error: 'Администратор может создавать только тренеров и клиентов' });
    }
    if (db.users.some((u) => u.login.toLowerCase() === cleanLogin.toLowerCase())) {
      return res.status(409).json({ error: 'Такой логин уже занят' });
    }
    const initials = name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
    const isStaffRole = role === 'admin' || role === 'trainer' || role === 'owner';
    const ownerApproved = !isStaffRole || currentUser.role === 'owner';
    const resolvedStudioId =
      typeof studioId === 'string' && studioId.trim() && db.studios.some((s) => s.id === studioId.trim())
        ? studioId.trim()
        : role === 'owner'
        ? null
        : db.studios[0]?.id ?? null;
    const userPhonePayload = buildPhonePayload(
      Array.isArray(phones) ? phones : phone ? [phone] : [],
      phone
    );
    const newUser = {
      id: uid('u'),
      login: cleanLogin,
      passwordHash: bcrypt.hashSync(password, 8),
      name: name.trim(),
      role,
      studioId: resolvedStudioId,
      phone: userPhonePayload.phone,
      phones: userPhonePayload.phones,
      email: email?.trim().toLowerCase() || '',
      emailVerified: false,
      employmentStatus: 'working' as const,
      ownerApproved,
      ...(ownerApproved
        ? {
            ownerApprovedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            ownerApprovedBy: currentUser.name,
          }
        : {}),
      tokenVersion: 1,
      telegramHandle: telegramHandle?.trim() || '',
      avatarInitials: initials || 'ПП',
      active: true,
    };
    db.users.push(newUser);

    let linkedClientProfile: ClientProfile | undefined;
    let createdClientProfile = false;
    if (role === 'client') {
      const cleanEmail = newUser.email;
      const cleanPhoneDigits = normalizePhoneDigitsForMatch(newUser.phone);
      linkedClientProfile = db.clients.find(
        (c) =>
          !c.userId &&
          ((cleanEmail && c.email?.toLowerCase() === cleanEmail) ||
            (cleanPhoneDigits.length >= 7 &&
              normalizePhoneList(c.phone, c.phones).some(
                (p) => normalizePhoneDigitsForMatch(p) === cleanPhoneDigits
              )))
      );
      if (linkedClientProfile) {
        linkedClientProfile.userId = newUser.id;
        if (!linkedClientProfile.email && cleanEmail) linkedClientProfile.email = cleanEmail;
        const mergedPhones = normalizePhoneList(linkedClientProfile.phone, [
          ...(linkedClientProfile.phones || []),
          ...userPhonePayload.phones,
        ]);
        linkedClientProfile.phones = mergedPhones;
        if (!linkedClientProfile.phone && mergedPhones[0]) linkedClientProfile.phone = mergedPhones[0];
      } else {
        linkedClientProfile = {
          id: uid('cl'),
          userId: newUser.id,
          name: newUser.name,
          gender: 'male',
          clientStatus: 'active',
          phone: newUser.phone,
          phones: [...userPhonePayload.phones],
          email: newUser.email,
          telegram: newUser.telegramHandle,
          studioId: resolvedStudioId || db.studios[0]?.id || 'st-tverskaya',
          birthYear: 1990,
          birthDate: '1990-05-14',
          goal: 'Общее вытяжение и декомпрессия',
          contraindications: 'Нет данных',
          anthropometry: [],
          notes: [],
          npsScore: 95,
          totalSessions: 0,
          lastVisitDate: new Date().toISOString().slice(0, 10),
        };
        db.clients.unshift(linkedClientProfile);
        createdClientProfile = true;
      }
    }

    saveDb(db);
    const safeUser = stripPassword(newUser);
    broadcast('user:updated', { user: safeUser });
    if (linkedClientProfile) {
      broadcast(createdClientProfile ? 'client:created' : 'client:updated', linkedClientProfile);
    }
    res.json(safeUser);
  });

  app.patch('/api/users/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

    if (currentUser.role === 'admin' && (user.role === 'owner' || user.role === 'admin')) {
      return res.status(403).json({ error: 'Администратор может управлять только аккаунтами тренеров и клиентов' });
    }

    const {
      login,
      password,
      role,
      employmentStatus,
      ownerApproved,
      active,
      email,
      name,
      phone,
      phones,
      studioId,
      telegramHandle,
      trainerProfile,
    } = req.body as {
      login?: string;
      password?: string;
      role?: UserRole;
      employmentStatus?: 'working' | 'fired';
      ownerApproved?: boolean;
      active?: boolean;
      email?: string;
      name?: string;
      phone?: string;
      phones?: string[];
      studioId?: string | null;
      telegramHandle?: string;
      trainerProfile?: unknown;
    };

    if (role && !['owner', 'admin', 'trainer', 'client'].includes(role)) {
      return res.status(400).json({ error: 'Указана некорректная роль пользователя' });
    }

    if (role && currentUser.role === 'admin' && (role === 'owner' || role === 'admin')) {
      return res.status(403).json({ error: 'Администратор не может назначать роль администратора или владельца' });
    }

    if (user.id === currentUser.id && role && role !== user.role) {
      return res.status(400).json({ error: 'Нельзя изменить собственную роль' });
    }

    if (typeof ownerApproved === 'boolean' && currentUser.role !== 'owner') {
      return res.status(403).json({ error: 'Только владелец может подтверждать или отзывать допуск сотрудника к приложению' });
    }

    if (user.id === currentUser.id && (employmentStatus === 'fired' || active === false || ownerApproved === false)) {
      return res.status(400).json({ error: 'Нельзя уволить или заблокировать собственный аккаунт' });
    }

    if (typeof login === 'string') {
      const nextLogin = login.trim();
      if (nextLogin.length < 2 || /\s/.test(nextLogin)) {
        return res.status(400).json({
          error: 'Логин должен содержать минимум 2 символа без пробелов',
        });
      }
      if (
        db.users.some(
          (other) => other.id !== user.id && other.login.toLowerCase() === nextLogin.toLowerCase()
        )
      ) {
        return res.status(409).json({ error: 'Такой логин уже занят' });
      }
      user.login = nextLogin;
    }

    if (typeof name === 'string' && name.trim()) {
      user.name = name.trim();
      user.avatarInitials = makeAvatarInitials(user.name);
    }
    if (Array.isArray(phones)) {
      const pPayload = buildPhonePayload(phones, typeof phone === 'string' ? phone : undefined);
      user.phone = pPayload.phone;
      user.phones = pPayload.phones;
    } else if (typeof phone === 'string') {
      const pPayload = buildPhonePayload([phone]);
      user.phone = pPayload.phone;
      user.phones = pPayload.phones;
    }
    if (typeof telegramHandle === 'string') user.telegramHandle = telegramHandle.trim();
    if (studioId !== undefined) {
      user.studioId =
        typeof studioId === 'string' && studioId.trim() && db.studios.some((s) => s.id === studioId.trim())
          ? studioId.trim()
          : null;
    }
    if (role && currentUser.role === 'owner') {
      user.role = role;
      if (role === 'owner' && ownerApproved !== false) {
        user.ownerApproved = true;
      }
    }
    if (trainerProfile !== undefined) {
      user.trainerProfile = sanitizeTrainerProfile(trainerProfile);
    }

    if (typeof email === 'string') {
      const nextEmail = email.trim().toLowerCase();
      if (nextEmail !== (user.email || '').toLowerCase()) {
        user.email = nextEmail;
        user.emailVerified = false;
      }
    }

    let revoked = false;
    const wasFired = user.employmentStatus === 'fired' || !user.active;

    if (employmentStatus === 'fired') {
      user.employmentStatus = 'fired';
      user.active = false;
      user.tokenVersion = (user.tokenVersion ?? 1) + 1;
      revoked = true;
    } else if (employmentStatus === 'working') {
      user.employmentStatus = 'working';
      user.active = true;
      if (wasFired && currentUser.role !== 'owner' && (user.role === 'trainer' || user.role === 'admin')) {
        user.ownerApproved = false;
      }
    } else if (typeof active === 'boolean') {
      user.active = active;
      user.employmentStatus = active ? 'working' : 'fired';
      if (!active) {
        user.tokenVersion = (user.tokenVersion ?? 1) + 1;
        revoked = true;
      } else if (wasFired && currentUser.role !== 'owner' && (user.role === 'trainer' || user.role === 'admin')) {
        user.ownerApproved = false;
      }
    }

    if (typeof ownerApproved === 'boolean' && currentUser.role === 'owner') {
      user.ownerApproved = ownerApproved;
      if (ownerApproved) {
        user.ownerApprovedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
        user.ownerApprovedBy = currentUser.name;
      } else {
        user.tokenVersion = (user.tokenVersion ?? 1) + 1;
        revoked = true;
      }
    }

    if (password && password.length >= 6) {
      user.passwordHash = bcrypt.hashSync(password, 8);
      user.tokenVersion = (user.tokenVersion ?? 1) + 1;
      revoked = true;
    }

    const linkedClient = db.clients.find((c) => c.userId === user.id);
    if (linkedClient) {
      linkedClient.name = user.name;
      linkedClient.phone = user.phone;
      linkedClient.phones = user.phones ? [...user.phones] : user.phone ? [user.phone] : [];
      linkedClient.email = user.email;
      linkedClient.telegram = user.telegramHandle;
      if (user.studioId && db.studios.some((s) => s.id === user.studioId)) {
        linkedClient.studioId = user.studioId;
      }
    }

    saveDb(db);
    const safeUser = stripPassword(user);
    broadcast('user:updated', safeUser);
    if (linkedClient) {
      broadcast('client:updated', linkedClient);
    }
    if (revoked) {
      broadcast('user:access-revoked', {
        userId: user.id,
        reason:
          user.employmentStatus === 'fired'
            ? 'Доступ к приложению закрыт (статус: уволен)'
            : user.ownerApproved === false
            ? 'Подтверждение доступа отозвано владельцем'
            : 'Учётные данные обновлены',
      });
    }
    res.json(safeUser);
  });

  app.post('/api/users/:id/reset-password', requireAuth(['owner', 'admin']), async (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    if (currentUser.role === 'admin' && (user.role === 'owner' || user.role === 'admin')) {
      return res.status(403).json({ error: 'Администратор может сбрасывать пароль только тренерам и клиентам' });
    }

    const { newPassword, sendEmail } = (req.body || {}) as {
      newPassword?: string;
      sendEmail?: boolean;
    };

    const generated = !newPassword || !newPassword.trim();
    const finalPassword = generated
      ? crypto.randomBytes(6).toString('base64url').slice(0, 8)
      : newPassword!.trim();

    if (finalPassword.length < 6) {
      return res.status(400).json({ error: 'Новый пароль должен содержать минимум 6 символов' });
    }

    user.passwordHash = bcrypt.hashSync(finalPassword, 8);
    user.tokenVersion = (user.tokenVersion ?? 1) + 1;
    saveDb(db);

    let emailed = false;
    const cfg = db.messagingSettings?.email;
    if (sendEmail && user.email && cfg?.enabled && cfg.host && cfg.user && cfg.password) {
      try {
        const transporter = nodemailer.createTransport({
          host: cfg.host,
          port: Number(cfg.port) || 465,
          secure: Boolean(cfg.secure),
          auth: { user: cfg.user, pass: cfg.password },
        });
        await transporter.sendMail({
          from: `"${cfg.fromName || 'ЭТАЛОН ПРАВИЛО'}" <${cfg.fromEmail || cfg.user}>`,
          to: user.email,
          subject: 'Сброс пароля учётной записи · ЭТАЛОН ПРАВИЛО',
          text: `Здравствуйте, ${user.name}!\n\nАдминистратор (${currentUser.name}) сбросил пароль для вашего логина ${user.login}.\nНовый временный пароль: ${finalPassword}\nРекомендуем сменить его после входа в настройках профиля.`,
        });
        emailed = true;
      } catch {
        emailed = false;
      }
    }

    broadcast('user:access-revoked', {
      userId: user.id,
      reason: 'Пароль сброшен администратором. Войдите с новым паролем.',
    });
    res.json({
      ok: true,
      user: stripPassword(user),
      emailed,
      ...(generated ? { generatedPassword: finalPassword } : {}),
    });
  });

  // Trainer Schedules (Real-time! Weekly template + Monthly / Multi-month overrides)
  app.post('/api/schedules', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const body = req.body as Partial<TrainerSchedule>;
    const specificDate =
      typeof body.specificDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.specificDate.trim())
        ? body.specificDate.trim()
        : undefined;
    const isDayOff = Boolean(specificDate && body.isDayOff);
    const startTime = isDayOff ? '00:00' : body.startTime || '09:00';
    const endTime = isDayOff ? '00:00' : body.endTime || '18:00';
    if (!body.trainerId) {
      return res.status(400).json({ error: 'Выберите тренера для смены' });
    }
    if (!isDayOff && endTime <= startTime) {
      return res.status(400).json({ error: 'Время окончания смены должно быть позже начала' });
    }
    const computedDay = specificDate
      ? getMonDayOfWeek(specificDate)
      : Math.max(0, Math.min(6, Math.round(Number(body.dayOfWeek ?? 0))));
    const targetStudioId = body.studioId || db.studios[0]?.id || '';

    // If creating a date-specific record when that trainer already has one on that exact date, replace cleanly
    if (specificDate) {
      const existing = db.schedules.find(
        (s) => s.trainerId === body.trainerId && s.specificDate === specificDate
      );
      if (existing) {
        existing.studioId = targetStudioId;
        existing.dayOfWeek = computedDay;
        existing.isDayOff = isDayOff;
        existing.startTime = startTime;
        existing.endTime = endTime;
        existing.active = isDayOff ? false : body.active !== false;
        saveDb(db);
        broadcast('schedule:updated', existing);
        return res.json(existing);
      }
    }

    const sch: TrainerSchedule = {
      id: uid('sch'),
      trainerId: body.trainerId,
      studioId: targetStudioId,
      dayOfWeek: Number.isFinite(computedDay) ? computedDay : 0,
      ...(specificDate ? { specificDate } : {}),
      ...(isDayOff ? { isDayOff: true } : {}),
      startTime,
      endTime,
      active: isDayOff ? false : body.active !== false,
    };
    db.schedules.push(sch);
    saveDb(db);
    broadcast('schedule:created', sch);
    res.json(sch);
  });

  app.post('/api/schedules/generate', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const body = req.body as {
      trainerIds?: string[];
      studioId?: string;
      startDate?: string;
      monthsCount?: number;
      pattern?: TrainerSchedulePattern;
      customDays?: number[];
      startTime?: string;
      endTime?: string;
      respectStudioSchedule?: boolean;
      markDaysOff?: boolean;
      overwriteExisting?: boolean;
    };

    const trainerIds = Array.isArray(body.trainerIds)
      ? body.trainerIds.filter((id) => db.users.some((u) => u.id === id && u.role === 'trainer'))
      : [];
    if (trainerIds.length === 0) {
      return res.status(400).json({ error: 'Выберите хотя бы одного тренера для формирования графика' });
    }

    const studio = db.studios.find((s) => s.id === body.studioId) || db.studios[0];
    if (!studio) {
      return res.status(400).json({ error: 'Студия не найдена' });
    }

    const startDate =
      typeof body.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate.trim())
        ? body.startDate.trim()
        : new Date().toISOString().slice(0, 10);
    const monthsCount = Math.max(1, Math.min(12, Math.round(Number(body.monthsCount) || 1)));
    const pattern: TrainerSchedulePattern =
      body.pattern === '2_2' ||
      body.pattern === '5_2' ||
      body.pattern === '3_1' ||
      body.pattern === 'custom_days'
        ? body.pattern
        : 'weekly_template';
    const startTime = typeof body.startTime === 'string' && /^\d{2}:\d{2}$/.test(body.startTime)
      ? body.startTime
      : '09:00';
    const endTime = typeof body.endTime === 'string' && /^\d{2}:\d{2}$/.test(body.endTime)
      ? body.endTime
      : '19:00';
    if (pattern !== 'weekly_template' && endTime <= startTime) {
      return res.status(400).json({ error: 'Время окончания смены должно быть позже начала' });
    }

    const customDays = new Set<number>(
      Array.isArray(body.customDays)
        ? body.customDays.map((n) => Math.max(0, Math.min(6, Math.round(Number(n)))))
        : [0, 1, 2, 3, 4]
    );
    const respectStudioSchedule = body.respectStudioSchedule !== false;
    const markDaysOff = body.markDaysOff !== false;
    const overwriteExisting = body.overwriteExisting !== false;

    const dates = buildMultiMonthDateRange(startDate, monthsCount);
    const dateSet = new Set(dates);
    const trainerSet = new Set(trainerIds);

    const existingPreserved = new Set<string>();
    if (overwriteExisting) {
      db.schedules = db.schedules.filter(
        (s) => !(s.specificDate && dateSet.has(s.specificDate) && trainerSet.has(s.trainerId))
      );
    } else {
      db.schedules.forEach((s) => {
        if (s.specificDate && dateSet.has(s.specificDate) && trainerSet.has(s.trainerId)) {
          existingPreserved.add(`${s.trainerId}|${s.specificDate}`);
        }
      });
    }

    let createdWorking = 0;
    let createdDaysOff = 0;

    trainerIds.forEach((trainerId, trainerOffset) => {
      const weeklyTemplates = db.schedules.filter(
        (s) => !s.specificDate && s.trainerId === trainerId && s.active !== false
      );

      dates.forEach((dateIso, dayIndex) => {
        if (!overwriteExisting && existingPreserved.has(`${trainerId}|${dateIso}`)) {
          return;
        }
        const dayIdx = getMonDayOfWeek(dateIso);
        let isWorking = false;
        let shiftStart = startTime;
        let shiftEnd = endTime;
        let shiftStudioId = studio.id;

        if (pattern === 'weekly_template') {
          const tpl =
            weeklyTemplates.find((t) => t.dayOfWeek === dayIdx && t.studioId === studio.id) ||
            weeklyTemplates.find((t) => t.dayOfWeek === dayIdx);
          if (tpl) {
            isWorking = true;
            shiftStart = tpl.startTime;
            shiftEnd = tpl.endTime;
            shiftStudioId = tpl.studioId;
          }
        } else if (pattern === '2_2') {
          const phase = (dayIndex + (trainerIds.length > 1 ? (trainerOffset % 2) * 2 : 0)) % 4;
          isWorking = phase < 2;
        } else if (pattern === '3_1') {
          const phase = (dayIndex + (trainerIds.length > 1 ? trainerOffset : 0)) % 4;
          isWorking = phase < 3;
        } else if (pattern === '5_2') {
          isWorking = dayIdx <= 4;
        } else if (pattern === 'custom_days') {
          isWorking = customDays.has(dayIdx);
        }

        const shiftStudio = db.studios.find((s) => s.id === shiftStudioId) || studio;
        if (respectStudioSchedule && isWorking) {
          const dayInfo = getStudioDaySchedule(shiftStudio, dateIso);
          if (!dayInfo.isOpen) {
            isWorking = false;
          } else if (dayInfo.dayType === 'holiday_custom' || dayInfo.dayType === 'weekend') {
            if (shiftStart < dayInfo.start) shiftStart = dayInfo.start;
            if (shiftEnd > dayInfo.end) shiftEnd = dayInfo.end;
            if (shiftEnd <= shiftStart) {
              shiftStart = dayInfo.start;
              shiftEnd = dayInfo.end;
            }
          }
        }

        if (isWorking) {
          db.schedules.push({
            id: uid('sch'),
            trainerId,
            studioId: shiftStudioId,
            dayOfWeek: dayIdx,
            specificDate: dateIso,
            startTime: shiftStart,
            endTime: shiftEnd,
            active: true,
          });
          createdWorking += 1;
        } else if (markDaysOff) {
          db.schedules.push({
            id: uid('sch'),
            trainerId,
            studioId: shiftStudioId,
            dayOfWeek: dayIdx,
            specificDate: dateIso,
            isDayOff: true,
            startTime: '00:00',
            endTime: '00:00',
            active: false,
          });
          createdDaysOff += 1;
        }
      });
    });

    saveDb(db);
    broadcast('schedules:batch-updated', { schedules: db.schedules });
    res.json({
      ok: true,
      createdWorking,
      createdDaysOff,
      datesCount: dates.length,
      schedules: db.schedules,
    });
  });

  app.post('/api/schedules/clear-range', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const body = req.body as {
      trainerId?: string;
      studioId?: string;
      startDate?: string;
      endDate?: string;
    };
    const startDate =
      typeof body.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)
        ? body.startDate
        : '0000-01-01';
    const endDate =
      typeof body.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.endDate)
        ? body.endDate
        : '9999-12-31';

    const beforeCount = db.schedules.length;
    db.schedules = db.schedules.filter((s) => {
      if (!s.specificDate) return true;
      if (s.specificDate < startDate || s.specificDate > endDate) return true;
      if (body.trainerId && body.trainerId !== 'all' && s.trainerId !== body.trainerId) return true;
      if (body.studioId && body.studioId !== 'all' && s.studioId !== body.studioId) return true;
      return false;
    });
    const removedCount = beforeCount - db.schedules.length;
    saveDb(db);
    broadcast('schedules:batch-updated', { schedules: db.schedules });
    res.json({ ok: true, removedCount, schedules: db.schedules });
  });

  app.patch('/api/schedules/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const sch = db.schedules.find((s) => s.id === req.params.id);
    if (!sch) return res.status(404).json({ error: 'Смена в графике не найдена' });

    const body = req.body as Partial<TrainerSchedule> & { specificDate?: string | null };
    const nextIsDayOff = typeof body.isDayOff === 'boolean' ? body.isDayOff : Boolean(sch.isDayOff);
    const nextStart = nextIsDayOff
      ? '00:00'
      : typeof body.startTime === 'string' && body.startTime
      ? body.startTime
      : sch.startTime;
    const nextEnd = nextIsDayOff
      ? '00:00'
      : typeof body.endTime === 'string' && body.endTime
      ? body.endTime
      : sch.endTime;
    if (!nextIsDayOff && nextEnd <= nextStart) {
      return res.status(400).json({ error: 'Время окончания смены должно быть позже начала' });
    }

    if (typeof body.trainerId === 'string' && body.trainerId) sch.trainerId = body.trainerId;
    if (typeof body.studioId === 'string' && body.studioId) sch.studioId = body.studioId;

    if (body.specificDate === null || body.specificDate === '') {
      delete sch.specificDate;
      delete sch.isDayOff;
    } else if (typeof body.specificDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.specificDate.trim())) {
      sch.specificDate = body.specificDate.trim();
      sch.dayOfWeek = getMonDayOfWeek(sch.specificDate);
    }

    if (typeof body.dayOfWeek === 'number' && Number.isFinite(body.dayOfWeek) && !sch.specificDate) {
      sch.dayOfWeek = Math.max(0, Math.min(6, Math.round(body.dayOfWeek)));
    }
    if (nextIsDayOff) {
      sch.isDayOff = true;
      sch.active = false;
    } else {
      delete sch.isDayOff;
      if (typeof body.active === 'boolean') sch.active = body.active;
      else if (typeof body.isDayOff === 'boolean' && !body.isDayOff) sch.active = true;
    }
    sch.startTime = nextStart;
    sch.endTime = nextEnd;

    saveDb(db);
    broadcast('schedule:updated', sch);
    res.json(sch);
  });

  app.delete('/api/schedules/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const exists = db.schedules.some((s) => s.id === req.params.id);
    if (!exists) return res.status(404).json({ error: 'Смена в графике не найдена' });
    db.schedules = db.schedules.filter((s) => s.id !== req.params.id);
    saveDb(db);
    broadcast('schedule:deleted', { id: req.params.id });
    res.json({ ok: true, id: req.params.id });
  });

  // Services (with 4-direction categorization, sorting & edit/delete)
  app.post('/api/services', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const body = req.body as Partial<ServiceItem>;
    if (!body.name?.trim()) {
      return res.status(400).json({ error: 'Укажите название услуги' });
    }
    const srv: ServiceItem = {
      id: uid('srv'),
      studioId: body.studioId || 'all',
      name: body.name.trim(),
      category: inferServiceCategory(body),
      description: body.description?.trim() || '',
      durationMin: Number(body.durationMin) || 60,
      priceRub: Number(body.priceRub) || 4000,
      sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : (db.services.length + 1) * 10,
      active: body.active !== undefined ? Boolean(body.active) : true,
    };
    db.services.push(srv);
    saveDb(db);
    broadcast('service:updated', srv);
    res.json(srv);
  });

  app.patch('/api/services/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const srv = db.services.find((s) => s.id === req.params.id);
    if (!srv) return res.status(404).json({ error: 'Услуга не найдена' });
    const body = req.body as Partial<ServiceItem>;
    if (typeof body.name === 'string' && body.name.trim()) srv.name = body.name.trim();
    if (typeof body.description === 'string') srv.description = body.description.trim();
    if (body.category) srv.category = body.category;
    if (typeof body.durationMin === 'number' && body.durationMin > 0) srv.durationMin = Number(body.durationMin);
    if (typeof body.priceRub === 'number' && body.priceRub >= 0) srv.priceRub = Number(body.priceRub);
    if (typeof body.sortOrder === 'number') srv.sortOrder = body.sortOrder;
    if (typeof body.studioId === 'string') srv.studioId = body.studioId;
    if (typeof body.active === 'boolean') srv.active = body.active;
    saveDb(db);
    broadcast('service:updated', srv);
    res.json(srv);
  });

  app.delete('/api/services/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const srv = db.services.find((s) => s.id === req.params.id);
    if (!srv) return res.status(404).json({ error: 'Услуга не найдена' });
    db.services = db.services.filter((s) => s.id !== srv.id);
    saveDb(db);
    broadcast('service:deleted', { id: srv.id });
    res.json({ ok: true, id: srv.id });
  });

  // Promos
  app.post('/api/promos', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const body = req.body as Partial<PromoCode>;
    const cleanCode = (body.code || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').trim();
    if (cleanCode.length < 2) {
      return res.status(400).json({ error: 'Укажите промокод (минимум 2 латинских символа или цифры)' });
    }
    if (db.promos.some((p) => p.code.toUpperCase() === cleanCode)) {
      return res.status(409).json({ error: `Промокод «${cleanCode}» уже существует` });
    }
    const discountPercent = Math.max(1, Math.min(99, Math.round(Number(body.discountPercent) || 10)));
    const studioId =
      typeof body.studioId === 'string' &&
      body.studioId !== 'all' &&
      db.studios.some((s) => s.id === body.studioId)
        ? body.studioId
        : 'all';
    const validUntil =
      typeof body.validUntil === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.validUntil)
        ? body.validUntil
        : new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const promo: PromoCode = {
      id: uid('pr'),
      code: cleanCode,
      title: (body.title || '').trim() || `Скидка ${discountPercent}% по промокоду ${cleanCode}`,
      discountPercent,
      validUntil,
      studioId,
      active: body.active !== false,
      usageCount: 0,
    };
    db.promos.unshift(promo);
    saveDb(db);
    broadcast('promo:updated', promo);
    res.json(promo);
  });

  app.patch('/api/promos/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const promo = db.promos.find((p) => p.id === req.params.id);
    if (!promo) return res.status(404).json({ error: 'Акция не найдена' });
    const body = (req.body || {}) as Partial<PromoCode>;
    if (typeof body.code === 'string') {
      const nextCode = body.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '').trim();
      if (nextCode.length < 2) {
        return res.status(400).json({ error: 'Некорректный промокод' });
      }
      if (db.promos.some((p) => p.id !== promo.id && p.code.toUpperCase() === nextCode)) {
        return res.status(409).json({ error: `Промокод «${nextCode}» уже существует` });
      }
      promo.code = nextCode;
    }
    if (typeof body.title === 'string' && body.title.trim()) promo.title = body.title.trim();
    if (body.discountPercent !== undefined) {
      promo.discountPercent = Math.max(1, Math.min(99, Math.round(Number(body.discountPercent) || 10)));
    }
    if (typeof body.validUntil === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.validUntil)) {
      promo.validUntil = body.validUntil;
    }
    if (typeof body.studioId === 'string') {
      promo.studioId =
        body.studioId !== 'all' && db.studios.some((s) => s.id === body.studioId)
          ? body.studioId
          : 'all';
    }
    if (typeof body.active === 'boolean') promo.active = body.active;
    saveDb(db);
    broadcast('promo:updated', promo);
    res.json(promo);
  });

  app.delete('/api/promos/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const promo = db.promos.find((p) => p.id === req.params.id);
    if (!promo) return res.status(404).json({ error: 'Промокод не найден' });
    db.promos = db.promos.filter((p) => p.id !== promo.id);
    saveDb(db);
    broadcast('promo:deleted', { id: promo.id });
    res.json({ ok: true, id: promo.id });
  });

  // Subscription & Certificate Plans (Catalog CRUD + Archive + Delete)
  app.post('/api/subscription-plans', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const body = req.body as Partial<SubscriptionPlan>;
    const name = (body.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Укажите название абонемента или сертификата' });
    }
    const planType = body.type === 'certificate' ? 'certificate' : 'subscription';
    const plan: SubscriptionPlan = {
      id: uid('plan'),
      name,
      type: planType,
      sessionsCount: Math.max(1, Math.round(Number(body.sessionsCount) || 1)),
      priceRub: Math.max(0, Math.round(Number(body.priceRub) || 0)),
      validityDays: Math.max(1, Math.round(Number(body.validityDays) || 90)),
      description: (body.description || '').trim(),
      active: body.active !== false,
      ...(planType === 'certificate' && body.certificateDesign
        ? { certificateDesign: sanitizeCertificateDesign(body.certificateDesign) }
        : {}),
    };
    db.subscriptionPlans.push(plan);
    saveDb(db);
    broadcast('subscription-plan:updated', plan);
    res.json(plan);
  });

  app.patch('/api/subscription-plans/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const plan = db.subscriptionPlans.find((p) => p.id === req.params.id);
    if (!plan) return res.status(404).json({ error: 'Тариф или сертификат не найден' });
    const body = req.body as Partial<SubscriptionPlan>;
    if (typeof body.name === 'string' && body.name.trim()) plan.name = body.name.trim();
    if (body.type === 'subscription' || body.type === 'certificate') plan.type = body.type;
    if (typeof body.sessionsCount === 'number' && Number.isFinite(body.sessionsCount) && body.sessionsCount >= 1) {
      plan.sessionsCount = Math.round(body.sessionsCount);
    }
    if (typeof body.priceRub === 'number' && Number.isFinite(body.priceRub) && body.priceRub >= 0) {
      plan.priceRub = Math.round(body.priceRub);
    }
    if (typeof body.validityDays === 'number' && Number.isFinite(body.validityDays) && body.validityDays >= 1) {
      plan.validityDays = Math.round(body.validityDays);
    }
    if (typeof body.description === 'string') plan.description = body.description.trim();
    if (typeof body.active === 'boolean') plan.active = body.active;
    if (plan.type === 'certificate' && body.certificateDesign !== undefined) {
      plan.certificateDesign = sanitizeCertificateDesign(body.certificateDesign);
    } else if (plan.type === 'subscription') {
      delete plan.certificateDesign;
    }
    saveDb(db);
    broadcast('subscription-plan:updated', plan);
    res.json(plan);
  });

  app.delete('/api/subscription-plans/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const plan = db.subscriptionPlans.find((p) => p.id === req.params.id);
    if (!plan) return res.status(404).json({ error: 'Тариф или сертификат не найден' });
    db.subscriptionPlans = db.subscriptionPlans.filter((p) => p.id !== plan.id);
    saveDb(db);
    broadcast('subscription-plan:deleted', { id: plan.id });
    res.json({ ok: true, id: plan.id });
  });

  // In-app Client Request for Subscriptions & Gift Certificates (Pending Admin/Owner Activation)
  app.post('/api/client-subscriptions/purchase', requireAuth(['client', 'owner', 'admin']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const body = req.body as {
      planId?: string;
      studioId?: string;
      clientId?: string;
      promoCode?: string;
      recipientName?: string;
      giftMessage?: string;
      requestNote?: string;
    };

    const client =
      currentUser.role === 'client'
        ? resolveClientProfileForUser(db, currentUser)
        : (body.clientId ? db.clients.find((c) => c.id === body.clientId) : undefined) ||
          resolveClientProfileForUser(db, currentUser) ||
          db.clients[0];

    if (!client) {
      return res.status(404).json({ error: 'Профиль клиента не найден' });
    }

    const plan = db.subscriptionPlans.find((p) => p.id === body.planId && p.active);
    if (!plan) {
      return res.status(404).json({ error: 'Выбранный тариф или сертификат недоступен' });
    }

    const studio =
      db.studios.find((s) => s.id === body.studioId && s.active !== false) ||
      db.studios.find((s) => s.id === client.studioId) ||
      db.studios[0];
    const targetStudioId = studio?.id || client.studioId;

    let finalPriceRub = plan.priceRub;
    let appliedPromo: PromoCode | undefined;
    const cleanPromo = typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';
    if (cleanPromo) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const foundPromo = db.promos.find(
        (p) =>
          p.active &&
          p.code.toUpperCase() === cleanPromo &&
          (p.studioId === 'all' || p.studioId === targetStudioId) &&
          (!p.validUntil || p.validUntil >= todayStr)
      );
      if (!foundPromo) {
        return res.status(400).json({ error: 'Промокод не найден или срок его действия истёк' });
      }
      appliedPromo = foundPromo;
      finalPriceRub = Math.max(0, Math.round((plan.priceRub * (100 - foundPromo.discountPercent)) / 100));
      foundPromo.usageCount = (foundPromo.usageCount || 0) + 1;
    }

    const startDateStr = new Date().toISOString().slice(0, 10);
    const startDate = new Date(`${startDateStr}T00:00:00Z`);
    const endDateStr = new Date(startDate.getTime() + Math.max(1, plan.validityDays) * 86400000)
      .toISOString()
      .slice(0, 10);

    const prefix = plan.type === 'certificate' ? 'GIFT' : 'AB';
    const recipientName =
      plan.type === 'certificate' && typeof body.recipientName === 'string'
        ? body.recipientName.trim().slice(0, 80)
        : undefined;
    const giftMessage =
      plan.type === 'certificate' && typeof body.giftMessage === 'string'
        ? body.giftMessage.trim().slice(0, 180)
        : undefined;
    const requestNote =
      typeof body.requestNote === 'string' && body.requestNote.trim()
        ? body.requestNote.trim().slice(0, 250)
        : undefined;

    const sub: ClientSubscription = {
      id: uid('csub'),
      clientId: client.id,
      clientName: client.name,
      planId: plan.id,
      planName: plan.name,
      type: plan.type,
      code: `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`,
      totalSessions: plan.sessionsCount,
      remainingSessions: plan.sessionsCount,
      purchasedAt: startDateStr,
      expiresAt: endDateStr,
      studioId: targetStudioId,
      status: 'pending',
      priceRub: finalPriceRub,
      purchasedByClient: true,
      ...(requestNote ? { requestNote } : {}),
      ...(recipientName ? { recipientName } : {}),
      ...(giftMessage ? { giftMessage } : {}),
      ...(plan.type === 'certificate' && plan.certificateDesign
        ? { certificateDesign: sanitizeCertificateDesign(plan.certificateDesign) }
        : {}),
    };

    const usage = {
      id: uid('su'),
      clientSubscriptionId: sub.id,
      clientId: client.id,
      clientName: client.name,
      planName: plan.name,
      usedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      delta: 0,
      note: `Запрос клиента (${sub.code}) · ожидает активации · ${finalPriceRub.toLocaleString('ru-RU')} ₽${
        appliedPromo ? ` (промокод ${appliedPromo.code})` : ''
      }${requestNote ? ` · ${requestNote}` : ''}`,
      studioId: sub.studioId,
    };

    db.clientSubscriptions.unshift(sub);
    db.subscriptionUsages.unshift(usage);

    const notifLog: NotificationLog = {
      id: uid('nlog'),
      channel: 'push',
      recipientName: client.name,
      recipientContact: client.telegram || client.phone || client.email,
      clientId: client.id,
      subject:
        plan.type === 'certificate'
          ? 'Запрос на подарочный сертификат'
          : 'Запрос на оформление абонемента',
      messagePreview: `${client.name} отправил(а) запрос: «${plan.name}» (${sub.code}), ${sub.totalSessions} зан., ${finalPriceRub.toLocaleString('ru-RU')} ₽. Требуется активация администратором или владельцем.${
        requestNote ? ` Комментарий: ${requestNote}` : ''
      }`,
      cabinetLink: buildServerCabinetUrl(db, client.id, req),
      status: 'delivered',
      sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    db.notificationLogs.unshift(notifLog);

    saveDb(db);
    broadcast('client-subscription:created', sub);
    broadcast('notification:push', notifLog);
    res.json({
      subscription: sub,
      usage,
      finalPriceRub,
      appliedPromoCode: appliedPromo?.code || null,
    });
  });

  // Activate Pending Client Subscription / Certificate (Owner or Admin)
  app.post('/api/client-subscriptions/:id/activate', requireAuth(['owner', 'admin']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const sub = db.clientSubscriptions.find((s) => s.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Абонемент или сертификат не найден' });

    const plan = db.subscriptionPlans.find((p) => p.id === sub.planId);
    const existingStartMs = /^\d{4}-\d{2}-\d{2}$/.test(sub.purchasedAt)
      ? new Date(`${sub.purchasedAt}T00:00:00Z`).getTime()
      : NaN;
    const existingEndMs = /^\d{4}-\d{2}-\d{2}$/.test(sub.expiresAt)
      ? new Date(`${sub.expiresAt}T00:00:00Z`).getTime()
      : NaN;
    const existingDiffDays =
      Number.isFinite(existingStartMs) && Number.isFinite(existingEndMs)
        ? Math.max(1, Math.round((existingEndMs - existingStartMs) / 86400000))
        : null;
    const validityDays = plan?.validityDays || existingDiffDays || 90;

    const todayStr = new Date().toISOString().slice(0, 10);
    const startDate = new Date(`${todayStr}T00:00:00Z`);
    const endDateStr = new Date(startDate.getTime() + Math.max(1, validityDays) * 86400000)
      .toISOString()
      .slice(0, 10);
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');

    if (sub.status === 'pending') {
      sub.purchasedAt = todayStr;
      sub.expiresAt = endDateStr;
      if (sub.remainingSessions <= 0) {
        sub.remainingSessions = sub.totalSessions;
      }
    }
    sub.status = sub.remainingSessions > 0 ? 'active' : 'used';
    sub.activatedAt = nowStr;
    sub.activatedBy = currentUser.name;
    delete sub.archivedAt;

    db.subscriptionUsages.unshift({
      id: uid('su'),
      clientSubscriptionId: sub.id,
      clientId: sub.clientId,
      clientName: sub.clientName,
      planName: sub.planName,
      usedAt: nowStr,
      delta: sub.remainingSessions,
      note: `Активация студией (${sub.code}) · ${currentUser.name} · до ${sub.expiresAt}`,
      studioId: sub.studioId,
    });

    const client = db.clients.find((c) => c.id === sub.clientId);
    const notifLog: NotificationLog = {
      id: uid('nlog'),
      channel: 'push',
      recipientName: sub.clientName,
      recipientContact: client?.telegram || client?.phone || client?.email || sub.clientName,
      clientId: sub.clientId,
      subject:
        sub.type === 'certificate'
          ? 'Подарочный сертификат активирован'
          : 'Абонемент активирован',
      messagePreview: `Ваш ${
        sub.type === 'certificate' ? 'подарочный сертификат' : 'абонемент'
      } «${sub.planName}» (${sub.code}) активирован (${currentUser.name}). Доступно тренировок: ${sub.remainingSessions}, действует до ${sub.expiresAt}.`,
      cabinetLink: buildServerCabinetUrl(db, sub.clientId, req),
      status: 'delivered',
      sentAt: nowStr,
    };
    db.notificationLogs.unshift(notifLog);

    saveDb(db);
    broadcast('client-subscription:updated', sub);
    broadcast('notification:push', notifLog);
    res.json(sub);
  });

  // Issued Client Subscriptions & Certificates
  app.post('/api/client-subscriptions', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const {
      clientId,
      planId,
      studioId,
      validityDays,
      purchasedAt,
      expiresAt,
      sessionsCount,
      recipientName,
      giftMessage,
      certificateDesign,
    } = req.body as {
      clientId: string;
      planId: string;
      studioId?: string;
      validityDays?: number;
      purchasedAt?: string;
      expiresAt?: string;
      sessionsCount?: number;
      recipientName?: string;
      giftMessage?: string;
      certificateDesign?: unknown;
    };
    const client = db.clients.find((c) => c.id === clientId);
    const plan = db.subscriptionPlans.find((p) => p.id === planId);
    if (!client || !plan) return res.status(404).json({ error: 'Клиент или тариф не найден' });
    const startDateStr =
      typeof purchasedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(purchasedAt)
        ? purchasedAt
        : new Date().toISOString().slice(0, 10);
    const startDate = new Date(`${startDateStr}T00:00:00Z`);
    const daysToUse =
      typeof validityDays === 'number' && Number.isFinite(validityDays) && validityDays >= 1
        ? Math.round(validityDays)
        : plan.validityDays;
    const computedExpires = new Date(startDate.getTime() + daysToUse * 86400000).toISOString().slice(0, 10);
    const endDateStr =
      typeof expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expiresAt) ? expiresAt : computedExpires;
    const totalSessions =
      typeof sessionsCount === 'number' && Number.isFinite(sessionsCount) && sessionsCount >= 1
        ? Math.round(sessionsCount)
        : plan.sessionsCount;
    const prefix = plan.type === 'certificate' ? 'GIFT' : 'AB';
    const resolvedDesign =
      plan.type === 'certificate'
        ? sanitizeCertificateDesign(certificateDesign) ||
          (plan.certificateDesign ? sanitizeCertificateDesign(plan.certificateDesign) : undefined)
        : undefined;
    const sub: ClientSubscription = {
      id: uid('csub'),
      clientId: client.id,
      clientName: client.name,
      planId: plan.id,
      planName: plan.name,
      type: plan.type,
      code: `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`,
      totalSessions,
      remainingSessions: totalSessions,
      purchasedAt: startDateStr,
      expiresAt: endDateStr,
      studioId: studioId || client.studioId,
      status: 'active',
      priceRub: plan.priceRub,
      ...(plan.type === 'certificate' && typeof recipientName === 'string' && recipientName.trim()
        ? { recipientName: recipientName.trim().slice(0, 80) }
        : {}),
      ...(plan.type === 'certificate' && typeof giftMessage === 'string' && giftMessage.trim()
        ? { giftMessage: giftMessage.trim().slice(0, 180) }
        : {}),
      ...(resolvedDesign ? { certificateDesign: resolvedDesign } : {}),
    };
    db.clientSubscriptions.unshift(sub);
    db.subscriptionUsages.unshift({
      id: uid('su'),
      clientSubscriptionId: sub.id,
      clientId: client.id,
      clientName: client.name,
      planName: plan.name,
      usedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      delta: totalSessions,
      note: `Оформление (${sub.code}) · до ${sub.expiresAt}`,
      studioId: sub.studioId,
    });
    saveDb(db);
    broadcast('client-subscription:created', sub);
    res.json(sub);
  });

  app.patch('/api/client-subscriptions/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const sub = db.clientSubscriptions.find((s) => s.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Абонемент или сертификат не найден' });
    const body = req.body as Partial<ClientSubscription> & { validityDays?: number };

    if (typeof body.planName === 'string' && body.planName.trim()) {
      sub.planName = body.planName.trim();
    }
    if (body.type === 'subscription' || body.type === 'certificate') {
      sub.type = body.type;
    }
    if (typeof body.code === 'string' && body.code.trim()) {
      sub.code = body.code.trim().toUpperCase();
    }
    if (typeof body.studioId === 'string' && body.studioId) {
      sub.studioId = body.studioId;
    }
    if (typeof body.purchasedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.purchasedAt)) {
      sub.purchasedAt = body.purchasedAt;
    }
    if (typeof body.validityDays === 'number' && Number.isFinite(body.validityDays) && body.validityDays >= 1) {
      const base = new Date(`${sub.purchasedAt}T00:00:00Z`);
      sub.expiresAt = new Date(base.getTime() + Math.round(body.validityDays) * 86400000).toISOString().slice(0, 10);
    }
    if (typeof body.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt)) {
      sub.expiresAt = body.expiresAt;
    }
    if (typeof body.totalSessions === 'number' && Number.isFinite(body.totalSessions) && body.totalSessions >= 1) {
      sub.totalSessions = Math.round(body.totalSessions);
    }
    if (typeof body.recipientName === 'string') {
      sub.recipientName = body.recipientName.trim().slice(0, 80) || undefined;
    }
    if (typeof body.giftMessage === 'string') {
      sub.giftMessage = body.giftMessage.trim().slice(0, 180) || undefined;
    }
    if (sub.type === 'certificate' && body.certificateDesign !== undefined) {
      sub.certificateDesign = sanitizeCertificateDesign(body.certificateDesign);
    }

    const prevRemaining = sub.remainingSessions;
    if (typeof body.remainingSessions === 'number' && Number.isFinite(body.remainingSessions) && body.remainingSessions >= 0) {
      sub.remainingSessions = Math.round(body.remainingSessions);
      if (sub.remainingSessions > sub.totalSessions) {
        sub.totalSessions = sub.remainingSessions;
      }
      if (sub.remainingSessions !== prevRemaining) {
        db.subscriptionUsages.unshift({
          id: uid('su'),
          clientSubscriptionId: sub.id,
          clientId: sub.clientId,
          clientName: sub.clientName,
          planName: sub.planName,
          usedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          delta: sub.remainingSessions - prevRemaining,
          note: `Корректировка остатка (${sub.code})`,
          studioId: sub.studioId,
        });
      }
    }

    if (
      body.status === 'pending' ||
      body.status === 'active' ||
      body.status === 'used' ||
      body.status === 'expired' ||
      body.status === 'archived'
    ) {
      const prevStatus = sub.status;
      sub.status = body.status;
      if (body.status === 'active' && prevStatus !== 'active' && !sub.activatedAt) {
        sub.activatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
        sub.activatedBy = currentUser.name;
      }
      if (body.status === 'archived') {
        sub.archivedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
      } else {
        delete sub.archivedAt;
      }
    } else if (sub.status !== 'archived' && sub.status !== 'pending') {
      if (sub.remainingSessions <= 0) sub.status = 'used';
    }

    saveDb(db);
    broadcast('client-subscription:updated', sub);
    res.json(sub);
  });

  app.post('/api/client-subscriptions/cleanup-used', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const { action } = req.body as { action?: 'archive' | 'delete' };
    const isWorkedOut = (s: ClientSubscription) =>
      s.status !== 'pending' &&
      (s.status === 'used' || s.status === 'expired' || s.remainingSessions <= 0);

    if (action === 'delete') {
      const targetIds = new Set(
        db.clientSubscriptions.filter((s) => isWorkedOut(s) || s.status === 'archived').map((s) => s.id)
      );
      const removedCount = targetIds.size;
      db.clientSubscriptions = db.clientSubscriptions.filter((s) => !targetIds.has(s.id));
      db.subscriptionUsages = db.subscriptionUsages.filter((u) => !targetIds.has(u.clientSubscriptionId));
      saveDb(db);
      return res.json({ ok: true, count: removedCount });
    }

    // Default: archive worked-out subscriptions/certificates that are not archived yet
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    let archivedCount = 0;
    for (const s of db.clientSubscriptions) {
      if (isWorkedOut(s) && s.status !== 'archived') {
        s.status = 'archived';
        s.archivedAt = nowStr;
        archivedCount += 1;
      }
    }
    saveDb(db);
    res.json({ ok: true, count: archivedCount });
  });

  app.delete('/api/client-subscriptions/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const sub = db.clientSubscriptions.find((s) => s.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Абонемент или сертификат не найден' });
    db.clientSubscriptions = db.clientSubscriptions.filter((s) => s.id !== sub.id);
    db.subscriptionUsages = db.subscriptionUsages.filter((u) => u.clientSubscriptionId !== sub.id);
    saveDb(db);
    broadcast('client-subscription:deleted', { id: sub.id });
    res.json({ ok: true, id: sub.id });
  });

  // Bookings (Real-time!)
  app.post('/api/bookings', requireAuth(), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const body = req.body as Partial<Booking>;
    const client =
      currentUser.role === 'client'
        ? resolveClientProfileForUser(db, currentUser)
        : db.clients.find((c) => c.id === body.clientId) || db.clients[0];
    const trainer = db.users.find((u) => u.id === body.trainerId) || db.users.find((u) => u.role === 'trainer');
    const service = db.services.find((s) => s.id === body.serviceId) || db.services[0];
    if (!client || !trainer || !service) {
      return res.status(400).json({ error: 'Неверные данные бронирования' });
    }
    const targetStudioId = body.studioId || client.studioId;
    const studio = db.studios.find((s) => s.id === targetStudioId);
    const bookingDate = body.date || new Date().toISOString().slice(0, 10);
    const bookingTime = body.time || '12:00';
    if (studio && !isTimeWithinOpenHours(bookingTime, studio, bookingDate)) {
      const daySchedule = getStudioDaySchedule(studio, bookingDate);
      if (!daySchedule.isOpen) {
        return res.status(400).json({
          error: `На ${bookingDate} приём в студии закрыт (${daySchedule.label})`,
        });
      }
      const range = getStudioHoursForDate(studio, bookingDate);
      const dayTypeLabel = daySchedule.label || (isWeekendDate(bookingDate) ? 'выходные' : 'будни');
      return res.status(400).json({
        error: `Время записи (${bookingTime}) выходит за часы приёма студии (${dayTypeLabel}: ${range.start} – ${range.end})`,
      });
    }
    let finalAmount = service.priceRub;
    if (body.promoCode) {
      const promo = db.promos.find((p) => p.code.toUpperCase() === body.promoCode?.toUpperCase() && p.active);
      if (promo) {
        finalAmount = Math.round(service.priceRub * (1 - promo.discountPercent / 100));
        promo.usageCount += 1;
      }
    }
    const booking: Booking = {
      id: uid('bk'),
      studioId: targetStudioId,
      clientId: client.id,
      clientName: client.name,
      trainerId: trainer.id,
      trainerName: trainer.name,
      serviceId: service.id,
      serviceName: service.name,
      priceRub: service.priceRub,
      date: body.date || new Date().toISOString().slice(0, 10),
      time: bookingTime,
      durationMin: service.durationMin,
      status: body.status || 'pending',
      paymentStatus: body.paymentStatus || 'unpaid',
      promoCode: body.promoCode,
      finalAmountRub: finalAmount,
      createdAt: new Date().toISOString().slice(0, 10),
      createdByUserId: currentUser.id,
    };
    db.bookings.unshift(booking);
    saveDb(db);
    broadcast('booking:created', booking);
    res.json(booking);
  });

  app.patch('/api/bookings/:id', requireAuth(), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const booking = db.bookings.find((b) => b.id === req.params.id);
    if (!booking) return res.status(404).json({ error: 'Запись не найдена' });

    const body = req.body as Partial<Booking>;

    if (currentUser.role === 'client') {
      const cl = db.clients.find((c) => c.userId === currentUser.id);
      if (!cl || booking.clientId !== cl.id) {
        return res.status(403).json({ error: 'Недостаточно прав для изменения чужой записи' });
      }
      if (body.status && body.status !== 'cancelled') {
        return res.status(403).json({ error: 'Клиент может только отменить запись' });
      }
    }

    const nextStudioId =
      typeof body.studioId === 'string' && body.studioId ? body.studioId : booking.studioId;
    const nextDate =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : booking.date;
    const nextTime = typeof body.time === 'string' && body.time ? body.time : booking.time;
    const nextStatus = body.status || booking.status;

    if (
      nextStatus !== 'cancelled' &&
      (body.time !== undefined || body.studioId !== undefined || body.date !== undefined)
    ) {
      const studio = db.studios.find((s) => s.id === nextStudioId);
      if (studio && !isTimeWithinOpenHours(nextTime, studio, nextDate)) {
        const daySchedule = getStudioDaySchedule(studio, nextDate);
        if (!daySchedule.isOpen) {
          return res.status(400).json({
            error: `На ${nextDate} приём в студии закрыт (${daySchedule.label})`,
          });
        }
        const range = getStudioHoursForDate(studio, nextDate);
        const dayTypeLabel = daySchedule.label || (isWeekendDate(nextDate) ? 'выходные' : 'будни');
        return res.status(400).json({
          error: `Время записи (${nextTime}) выходит за часы приёма студии (${dayTypeLabel}: ${range.start} – ${range.end})`,
        });
      }
    }

    if (typeof body.studioId === 'string' && body.studioId) {
      booking.studioId = body.studioId;
    }
    if (typeof body.clientId === 'string' && body.clientId && body.clientId !== booking.clientId) {
      const cl = db.clients.find((c) => c.id === body.clientId);
      if (cl) {
        booking.clientId = cl.id;
        booking.clientName = cl.name;
      }
    }
    if (typeof body.trainerId === 'string' && body.trainerId && body.trainerId !== booking.trainerId) {
      const tr = db.users.find((u) => u.id === body.trainerId);
      if (tr) {
        booking.trainerId = tr.id;
        booking.trainerName = tr.name;
      }
    }
    let serviceOrPromoChanged = false;
    if (typeof body.serviceId === 'string' && body.serviceId && body.serviceId !== booking.serviceId) {
      const srv = db.services.find((s) => s.id === body.serviceId);
      if (srv) {
        booking.serviceId = srv.id;
        booking.serviceName = srv.name;
        booking.priceRub = srv.priceRub;
        if (typeof body.durationMin !== 'number') {
          booking.durationMin = srv.durationMin;
        }
        serviceOrPromoChanged = true;
      }
    }
    if (typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      booking.date = body.date;
    }
    if (typeof body.time === 'string' && /^\d{2}:\d{2}$/.test(body.time)) {
      booking.time = body.time;
    }
    if (typeof body.durationMin === 'number' && Number.isFinite(body.durationMin) && body.durationMin >= 15) {
      booking.durationMin = Math.round(body.durationMin);
    }
    if (body.status) booking.status = body.status;
    if (body.paymentStatus) booking.paymentStatus = body.paymentStatus;
    if (body.promoCode !== undefined && body.promoCode !== booking.promoCode) {
      booking.promoCode = body.promoCode?.trim() ? body.promoCode.trim().toUpperCase() : undefined;
      serviceOrPromoChanged = true;
    }
    if (typeof body.finalAmountRub === 'number' && Number.isFinite(body.finalAmountRub) && body.finalAmountRub >= 0) {
      booking.finalAmountRub = Math.round(body.finalAmountRub);
    } else if (serviceOrPromoChanged) {
      let nextAmount = booking.priceRub;
      if (booking.promoCode) {
        const promo = db.promos.find(
          (p) => p.code.toUpperCase() === booking.promoCode?.toUpperCase() && p.active
        );
        if (promo) {
          nextAmount = Math.round(booking.priceRub * (1 - promo.discountPercent / 100));
        }
      }
      booking.finalAmountRub = nextAmount;
    }

    saveDb(db);
    broadcast('booking:updated', booking);
    res.json(booking);
  });

  app.delete('/api/bookings/:id', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const exists = db.bookings.some((b) => b.id === req.params.id);
    if (!exists) return res.status(404).json({ error: 'Запись не найдена' });
    db.bookings = db.bookings.filter((b) => b.id !== req.params.id);
    saveDb(db);
    broadcast('booking:deleted', { id: req.params.id });
    res.json({ ok: true, id: req.params.id });
  });

  function sanitizeLimbAngleMatrix(raw: unknown): ExerciseLimbAngleMatrix {
    const keys = ['ln', 'pn', 'lr', 'pr', 'sh'] as const;
    const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const res = {} as ExerciseLimbAngleMatrix;
    for (const k of keys) {
      const entry = (obj[k] && typeof obj[k] === 'object' ? obj[k] : {}) as Record<string, unknown>;
      const s = Math.round(Number(entry.stand));
      const a = Math.round(Number(entry.angle));
      res[k] = {
        stand: Number.isFinite(s) ? Math.max(1, Math.min(7, s)) : 1,
        angle: Number.isFinite(a) ? Math.max(0, Math.min(6, a)) : 0,
      };
    }
    return res;
  }

  // Exercises & Complex Programs
  app.post('/api/exercises', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const body = req.body as Partial<Exercise>;
    const limbAngleMatrix = sanitizeLimbAngleMatrix(body.limbAngleMatrix);
    const ex: Exercise = {
      id: uid('ex'),
      title: body.title?.trim() || 'Новое упражнение',
      category: sanitizeExerciseCategory(body.category),
      exerciseType: inferExerciseType(body),
      imageUrl: sanitizeExerciseImageUrl(body.imageUrl),
      instructions: body.instructions || '',
      targetMuscles: body.targetMuscles || ['Мышцы спины'],
      limbAngles: body.limbAngles || {
        wrists: `ЛР ${limbAngleMatrix.lr.stand}/${limbAngleMatrix.lr.angle} · ПР ${limbAngleMatrix.pr.stand}/${limbAngleMatrix.pr.angle}`,
        ankles: `ЛН ${limbAngleMatrix.ln.stand}/${limbAngleMatrix.ln.angle} · ПН ${limbAngleMatrix.pn.stand}/${limbAngleMatrix.pn.angle}`,
        torsoAngle: `Ш ${limbAngleMatrix.sh.stand}/${limbAngleMatrix.sh.angle}`,
      },
      limbAngleMatrix,
      safetyNotes: body.safetyNotes || 'Контроль дыхания и плавный набор тяги.',
      defaultDurationSec: Number(body.defaultDurationSec) || 120,
      recommendedLoadPct: Number(body.recommendedLoadPct) || 70,
      difficulty:
        body.difficulty !== undefined && Number.isFinite(Number(body.difficulty))
          ? Math.max(1, Math.min(5, Math.round(Number(body.difficulty))))
          : 3,
      visibility: body.visibility === 'hidden' ? 'hidden' : 'public',
      createdByUserId: currentUser.id,
      createdBy: currentUser.name,
      studioId: currentUser.studioId || undefined,
    };
    db.exercises.unshift(ex);
    saveDb(db);
    if (ex.visibility === 'public') {
      broadcast('exercise:updated', ex);
    }
    res.json(ex);
  });

  app.patch('/api/exercises/:id', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const ex = db.exercises.find((item) => item.id === req.params.id);
    if (!ex) return res.status(404).json({ error: 'Упражнение не найдено' });

    if (
      currentUser.role === 'trainer' &&
      ex.createdByUserId !== currentUser.id &&
      ex.createdBy !== currentUser.name
    ) {
      return res.status(403).json({
        error: 'Менять видимость или параметры упражнения может его автор, администратор или владелец',
      });
    }

    const body = req.body as Partial<Exercise>;
    if (body.visibility === 'public' || body.visibility === 'hidden') {
      ex.visibility = body.visibility;
    }
    if (typeof body.title === 'string' && body.title.trim()) ex.title = body.title.trim();
    if (body.category) ex.category = body.category;
    if (body.exerciseType) ex.exerciseType = body.exerciseType;
    if (typeof body.instructions === 'string') ex.instructions = body.instructions;
    if (typeof body.safetyNotes === 'string') ex.safetyNotes = body.safetyNotes;
    if (typeof body.defaultDurationSec === 'number') ex.defaultDurationSec = body.defaultDurationSec;
    if (typeof body.recommendedLoadPct === 'number') ex.recommendedLoadPct = body.recommendedLoadPct;
    if (body.difficulty !== undefined && Number.isFinite(Number(body.difficulty))) {
      ex.difficulty = Math.max(1, Math.min(5, Math.round(Number(body.difficulty))));
    }
    if (Array.isArray(body.targetMuscles)) ex.targetMuscles = body.targetMuscles;
    if (body.limbAngles) ex.limbAngles = body.limbAngles;
    if (body.limbAngleMatrix) {
      ex.limbAngleMatrix = sanitizeLimbAngleMatrix(body.limbAngleMatrix);
    }
    if (typeof body.imageUrl === 'string' && body.imageUrl) {
      ex.imageUrl = sanitizeExerciseImageUrl(body.imageUrl);
    }

    saveDb(db);
    if ((ex.visibility || 'public') === 'public') {
      broadcast('exercise:updated', ex);
    } else {
      broadcast('exercise:hidden', { id: ex.id, createdByUserId: ex.createdByUserId });
    }
    res.json(ex);
  });

  function resolveServerExerciseImageAsDataUrl(rawImageUrl: unknown): string {
    const safeUrl = sanitizeExerciseImageUrl(rawImageUrl);
    if (safeUrl.startsWith('data:image/')) {
      return safeUrl;
    }
    if (safeUrl.startsWith('/src/assets/') || safeUrl.startsWith('/assets/')) {
      const relPath = safeUrl.replace(/^\/+/, '');
      const candidateBases = [
        process.cwd(),
        path.resolve(process.cwd(), 'public'),
        process.env.STUDIO_DIST_DIR
          ? path.resolve(process.env.STUDIO_DIST_DIR)
          : path.resolve(process.cwd(), 'dist'),
      ];
      const extMap: Record<string, string> = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
      };
      for (const baseDir of candidateBases) {
        const resolved = path.resolve(baseDir, relPath);
        if (!resolved.startsWith(baseDir + path.sep)) continue;
        try {
          if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            const ext = path.extname(resolved).toLowerCase();
            const mime = extMap[ext];
            if (!mime) continue;
            const buf = fs.readFileSync(resolved);
            if (buf.length > 0 && buf.length <= 5 * 1024 * 1024) {
              return `data:${mime};base64,${buf.toString('base64')}`;
            }
          }
        } catch {
          // Try next candidate directory
        }
      }
    }
    return safeUrl;
  }

  app.post('/api/exercises/export', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const body = (req.body || {}) as {
      exerciseIds?: unknown;
      visibilityMode?: 'preserve' | 'public' | 'hidden';
    };

    if (!Array.isArray(body.exerciseIds) || body.exerciseIds.length === 0) {
      return res.status(400).json({ error: 'Выберите хотя бы одно упражнение для выгрузки' });
    }
    if (body.exerciseIds.length > 500) {
      return res.status(400).json({ error: 'За один раз можно выгрузить не более 500 упражнений' });
    }

    const wantedIds = new Set(
      body.exerciseIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    );
    const visibilityMode: 'preserve' | 'public' | 'hidden' =
      body.visibilityMode === 'public' || body.visibilityMode === 'hidden'
        ? body.visibilityMode
        : 'preserve';

    const selected = db.exercises.filter(
      (ex) => wantedIds.has(ex.id) && canUserViewExercise(ex, currentUser)
    );
    if (selected.length === 0) {
      return res.status(404).json({ error: 'Доступные выбранные упражнения не найдены' });
    }

    const exportedExercises: Exercise[] = selected.map((ex) => {
      const nextVisibility: ExerciseVisibility =
        visibilityMode === 'preserve'
          ? ex.visibility === 'hidden'
            ? 'hidden'
            : 'public'
          : visibilityMode;
      const matrix = sanitizeLimbAngleMatrix(ex.limbAngleMatrix);
      return {
        id: ex.id,
        title: ex.title,
        category: sanitizeExerciseCategory(ex.category),
        exerciseType: inferExerciseType(ex),
        imageUrl: resolveServerExerciseImageAsDataUrl(ex.imageUrl),
        instructions: ex.instructions || '',
        targetMuscles: Array.isArray(ex.targetMuscles) ? ex.targetMuscles : [],
        limbAngles: ex.limbAngles || {
          wrists: `ЛР ${matrix.lr.stand}/${matrix.lr.angle} · ПР ${matrix.pr.stand}/${matrix.pr.angle}`,
          ankles: `ЛН ${matrix.ln.stand}/${matrix.ln.angle} · ПН ${matrix.pn.stand}/${matrix.pn.angle}`,
          torsoAngle: `Ш ${matrix.sh.stand}/${matrix.sh.angle}`,
        },
        limbAngleMatrix: matrix,
        safetyNotes: ex.safetyNotes || '',
        defaultDurationSec: ex.defaultDurationSec || 120,
        recommendedLoadPct: ex.recommendedLoadPct || 70,
        difficulty: ex.difficulty ?? 3,
        visibility: nextVisibility,
        createdBy: ex.createdBy || currentUser.name,
      };
    });

    const publicCount = exportedExercises.filter((e) => e.visibility !== 'hidden').length;
    const hiddenCount = exportedExercises.length - publicCount;

    const pkg: ExerciseTransferPackage = {
      format: EXERCISE_TRANSFER_FORMAT,
      version: EXERCISE_TRANSFER_VERSION,
      exportedAt: new Date().toISOString(),
      exportedByName: currentUser.name,
      exportedByRole: currentUser.role,
      visibilitySummary: {
        total: exportedExercises.length,
        publicCount,
        hiddenCount,
      },
      exercises: exportedExercises,
    };

    res.json({ package: pkg });
  });

  app.post('/api/exercises/import', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const body = (req.body || {}) as {
      exercises?: unknown;
      duplicateMode?: 'skip' | 'copy' | 'update';
      visibilityMode?: 'preserve' | 'public' | 'hidden';
    };

    if (!Array.isArray(body.exercises) || body.exercises.length === 0) {
      return res.status(400).json({ error: 'В запросе нет упражнений для загрузки' });
    }
    if (body.exercises.length > 500) {
      return res.status(400).json({ error: 'Можно импортировать не более 500 упражнений за один раз' });
    }

    const duplicateMode: 'skip' | 'copy' | 'update' =
      body.duplicateMode === 'copy' || body.duplicateMode === 'update'
        ? body.duplicateMode
        : 'skip';
    const visibilityMode: 'preserve' | 'public' | 'hidden' =
      body.visibilityMode === 'public' || body.visibilityMode === 'hidden'
        ? body.visibilityMode
        : 'preserve';

    const createdExercises: Exercise[] = [];
    const updatedExercises: Exercise[] = [];
    let skippedCount = 0;

    for (const rawItem of body.exercises) {
      if (!rawItem || typeof rawItem !== 'object') {
        skippedCount += 1;
        continue;
      }
      const item = rawItem as Partial<Exercise>;
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 180) : '';
      if (!title) {
        skippedCount += 1;
        continue;
      }

      const matrix = sanitizeLimbAngleMatrix(item.limbAngleMatrix);
      const rawLimbAngles =
        item.limbAngles && typeof item.limbAngles === 'object' ? item.limbAngles : null;
      const limbAngles = {
        wrists:
          typeof rawLimbAngles?.wrists === 'string' && rawLimbAngles.wrists.trim()
            ? rawLimbAngles.wrists.trim().slice(0, 160)
            : `ЛР ст.${matrix.lr.stand}/уг.${matrix.lr.angle} · ПР ст.${matrix.pr.stand}/уг.${matrix.pr.angle}`,
        ankles:
          typeof rawLimbAngles?.ankles === 'string' && rawLimbAngles.ankles.trim()
            ? rawLimbAngles.ankles.trim().slice(0, 160)
            : `ЛН ст.${matrix.ln.stand}/уг.${matrix.ln.angle} · ПН ст.${matrix.pn.stand}/уг.${matrix.pn.angle}`,
        torsoAngle:
          typeof rawLimbAngles?.torsoAngle === 'string' && rawLimbAngles.torsoAngle.trim()
            ? rawLimbAngles.torsoAngle.trim().slice(0, 120)
            : `Ш ст.${matrix.sh.stand}/уг.${matrix.sh.angle}`,
      };

      const targetMuscles = Array.isArray(item.targetMuscles)
        ? item.targetMuscles
            .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
            .map((m) => m.trim().slice(0, 80))
            .slice(0, 20)
        : [];
      const sanitizedMuscles = targetMuscles.length > 0 ? targetMuscles : ['Мышцы спины'];

      const resolvedVis: ExerciseVisibility =
        visibilityMode === 'preserve'
          ? item.visibility === 'hidden'
            ? 'hidden'
            : 'public'
          : visibilityMode;

      const durationSec = Number(item.defaultDurationSec);
      const loadPct = Number(item.recommendedLoadPct);
      const difficulty = Number(item.difficulty);

      const normalizedPayload = {
        title,
        category: sanitizeExerciseCategory(item.category),
        exerciseType: inferExerciseType({ ...item, title }),
        imageUrl: sanitizeExerciseImageUrl(item.imageUrl),
        instructions:
          typeof item.instructions === 'string' ? item.instructions.slice(0, 4000) : '',
        targetMuscles: sanitizedMuscles,
        limbAngles,
        limbAngleMatrix: matrix,
        safetyNotes:
          typeof item.safetyNotes === 'string' && item.safetyNotes.trim()
            ? item.safetyNotes.slice(0, 2000)
            : 'Контроль дыхания и плавный набор тяги.',
        defaultDurationSec: Number.isFinite(durationSec)
          ? Math.max(10, Math.min(3600, Math.round(durationSec)))
          : 120,
        recommendedLoadPct: Number.isFinite(loadPct)
          ? Math.max(5, Math.min(250, Math.round(loadPct)))
          : 70,
        difficulty: Number.isFinite(difficulty)
          ? Math.max(1, Math.min(5, Math.round(difficulty)))
          : 3,
        visibility: resolvedVis,
      };

      const existing = db.exercises.find(
        (ex) => ex.title.trim().toLowerCase() === title.toLowerCase()
      );

      if (existing && duplicateMode === 'skip') {
        skippedCount += 1;
        continue;
      }

      if (existing && duplicateMode === 'update') {
        const canUpdateExisting =
          currentUser.role === 'owner' ||
          currentUser.role === 'admin' ||
          existing.createdByUserId === currentUser.id ||
          (!existing.createdByUserId && existing.createdBy === currentUser.name);

        if (!canUpdateExisting) {
          skippedCount += 1;
          continue;
        }

        Object.assign(existing, normalizedPayload);
        updatedExercises.push(existing);
        continue;
      }

      const created: Exercise = {
        id: uid('ex'),
        ...normalizedPayload,
        createdByUserId: currentUser.id,
        createdBy:
          typeof item.createdBy === 'string' && item.createdBy.trim()
            ? item.createdBy.trim().slice(0, 120)
            : currentUser.name,
        studioId: currentUser.studioId || undefined,
      };
      db.exercises.unshift(created);
      createdExercises.push(created);
    }

    if (createdExercises.length > 0 || updatedExercises.length > 0) {
      saveDb(db);
      for (const ex of [...createdExercises, ...updatedExercises]) {
        if ((ex.visibility || 'public') === 'public') {
          broadcast('exercise:updated', ex);
        }
      }
    }

    res.json({
      ok: true,
      createdCount: createdExercises.length,
      updatedCount: updatedExercises.length,
      skippedCount,
      exercises: [...createdExercises, ...updatedExercises],
      createdIds: createdExercises.map((e) => e.id),
      updatedIds: updatedExercises.map((e) => e.id),
    });
  });

  app.delete('/api/exercises/:id', requireAuth(['owner']), (req, res) => {
    const db = getDb();
    const ex = db.exercises.find((item) => item.id === req.params.id);
    if (!ex) return res.status(404).json({ error: 'Упражнение не найдено' });
    db.exercises = db.exercises.filter((item) => item.id !== ex.id);
    db.programs.forEach((prog) => {
      prog.exerciseIds = prog.exerciseIds.filter((eid) => eid !== ex.id);
    });
    saveDb(db);
    broadcast('exercise:deleted', { id: ex.id });
    res.json({ ok: true, id: ex.id });
  });

  app.post('/api/programs', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const body = req.body as Partial<WorkoutProgram>;
    if (!body.title?.trim()) {
      return res.status(400).json({ error: 'Укажите название программы' });
    }
    const prog: WorkoutProgram = {
      id: uid('prog'),
      title: body.title.trim(),
      level: body.level || 'Индивидуальная',
      clientId: body.clientId || undefined,
      description: body.description?.trim() || '',
      exerciseIds: Array.isArray(body.exerciseIds) ? body.exerciseIds : [],
      createdBy: currentUser.name,
      createdByUserId: currentUser.id,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    db.programs.unshift(prog);
    saveDb(db);
    broadcast('program:updated', prog);
    res.json(prog);
  });

  app.patch('/api/programs/:id', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const prog = db.programs.find((p) => p.id === req.params.id);
    if (!prog) return res.status(404).json({ error: 'Программа не найдена' });
    if (
      currentUser.role === 'trainer' &&
      prog.createdByUserId !== currentUser.id &&
      prog.createdBy !== currentUser.name
    ) {
      return res.status(403).json({ error: 'Можно редактировать только свои программы' });
    }
    const body = req.body as Partial<WorkoutProgram>;
    if (typeof body.title === 'string' && body.title.trim()) prog.title = body.title.trim();
    if (body.level) prog.level = body.level;
    if ('clientId' in body) prog.clientId = body.clientId || undefined;
    if (typeof body.description === 'string') prog.description = body.description;
    if (Array.isArray(body.exerciseIds)) prog.exerciseIds = body.exerciseIds;
    saveDb(db);
    broadcast('program:updated', prog);
    res.json(prog);
  });

  app.delete('/api/programs/:id', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const prog = db.programs.find((p) => p.id === req.params.id);
    if (!prog) return res.status(404).json({ error: 'Программа не найдена' });
    if (
      currentUser.role === 'trainer' &&
      prog.createdByUserId !== currentUser.id &&
      prog.createdBy !== currentUser.name
    ) {
      return res.status(403).json({ error: 'Можно удалять только свои программы' });
    }
    db.programs = db.programs.filter((p) => p.id !== prog.id);
    saveDb(db);
    broadcast('program:deleted', { id: prog.id });
    res.json({ ok: true, id: prog.id });
  });

  // Trainer Social Media Blog Posts
  app.post('/api/trainer-posts', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    if (!db.trainerPosts) db.trainerPosts = [];
    const body = req.body as Partial<TrainerBlogPost>;
    if (!body.title?.trim() || !body.content?.trim()) {
      return res.status(400).json({ error: 'Заполните заголовок и текст публикации' });
    }
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const post: TrainerBlogPost = {
      id: uid('tpost'),
      trainerId: currentUser.id,
      trainerName: currentUser.name,
      studioId: body.studioId || currentUser.studioId || db.studios[0]?.id || 'st-tverskaya',
      platform: (body.platform || 'telegram') as TrainerBlogPlatform,
      category: body.category || 'Методика ПравИло',
      title: body.title.trim(),
      content: body.content.trim(),
      hashtags: Array.isArray(body.hashtags)
        ? body.hashtags.map((h) => h.trim()).filter(Boolean)
        : ['#ПравИло', '#ЭталонПравило'],
      includeBookingLink: Boolean(body.includeBookingLink),
      status: body.status === 'draft' ? 'draft' : 'published',
      publishedAt: nowStr,
      updatedAt: nowStr,
    };
    db.trainerPosts.unshift(post);
    saveDb(db);
    broadcast('trainer-post:updated', post);
    res.json(post);
  });

  app.patch('/api/trainer-posts/:id', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    if (!db.trainerPosts) db.trainerPosts = [];
    const post = db.trainerPosts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Публикация не найдена' });
    if (currentUser.role === 'trainer' && post.trainerId !== currentUser.id) {
      return res.status(403).json({ error: 'Можно редактировать только свои публикации' });
    }
    const body = req.body as Partial<TrainerBlogPost>;
    if (typeof body.title === 'string' && body.title.trim()) post.title = body.title.trim();
    if (typeof body.content === 'string' && body.content.trim()) post.content = body.content.trim();
    if (body.platform) post.platform = body.platform;
    if (body.category) post.category = body.category;
    if (Array.isArray(body.hashtags)) {
      post.hashtags = body.hashtags.map((h) => h.trim()).filter(Boolean);
    }
    if (typeof body.includeBookingLink === 'boolean') {
      post.includeBookingLink = body.includeBookingLink;
    }
    if (body.status === 'draft' || body.status === 'published') {
      post.status = body.status;
    }
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    post.updatedAt = nowStr;
    if (post.status === 'published' && !post.publishedAt) {
      post.publishedAt = nowStr;
    }
    saveDb(db);
    broadcast('trainer-post:updated', post);
    res.json(post);
  });

  app.delete('/api/trainer-posts/:id', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    if (!db.trainerPosts) db.trainerPosts = [];
    const post = db.trainerPosts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Публикация не найдена' });
    if (currentUser.role === 'trainer' && post.trainerId !== currentUser.id) {
      return res.status(403).json({ error: 'Можно удалять только свои публикации' });
    }
    db.trainerPosts = db.trainerPosts.filter((p) => p.id !== post.id);
    saveDb(db);
    broadcast('trainer-post:deleted', { id: post.id });
    res.json({ ok: true, id: post.id });
  });

  // Clients Export / Import (Owner only: Excel .xlsx / .xls & CSV)
  function parseSpreadsheetBirthDate(raw: unknown): { birthDate: string; birthYear: number } {
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
      const y = raw.getFullYear();
      const m = String(raw.getMonth() + 1).padStart(2, '0');
      const d = String(raw.getDate()).padStart(2, '0');
      if (y >= 1900 && y <= new Date().getFullYear()) {
        return { birthDate: `${y}-${m}-${d}`, birthYear: y };
      }
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      if (raw >= 1900 && raw <= new Date().getFullYear()) {
        const y = Math.round(raw);
        return { birthDate: `${y}-05-14`, birthYear: y };
      }
      if (raw > 1000 && raw < 80000) {
        const parsed = XLSX.SSF.parse_date_code(raw);
        if (parsed && parsed.y >= 1900 && parsed.y <= new Date().getFullYear()) {
          const m = String(parsed.m).padStart(2, '0');
          const d = String(parsed.d).padStart(2, '0');
          return { birthDate: `${parsed.y}-${m}-${d}`, birthYear: parsed.y };
        }
      }
    }
    const s = String(raw || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return { birthDate: s, birthYear: Number(s.slice(0, 4)) || 1990 };
    }
    const dotMatch = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (dotMatch) {
      const d = dotMatch[1].padStart(2, '0');
      const m = dotMatch[2].padStart(2, '0');
      const y = Number(dotMatch[3]);
      if (y >= 1900 && y <= new Date().getFullYear()) {
        return { birthDate: `${y}-${m}-${d}`, birthYear: y };
      }
    }
    const yearMatch = s.match(/^(\d{4})$/);
    if (yearMatch) {
      const y = Number(yearMatch[1]);
      if (y >= 1900 && y <= new Date().getFullYear()) {
        return { birthDate: `${y}-05-14`, birthYear: y };
      }
    }
    return { birthDate: '1990-05-14', birthYear: 1990 };
  }

  function decodeCsvBuffer(buf: Buffer): string {
    let text = buf.toString('utf8');
    if (text.includes('\uFFFD')) {
      try {
        text = new TextDecoder('windows-1251').decode(buf);
      } catch {
        // keep utf8 fallback
      }
    }
    return text.replace(/^\uFEFF/, '');
  }

  function normalizePhoneDigits(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.length >= 10) return digits.slice(-10);
    return digits;
  }

  app.get('/api/clients/export', requireAuth(['owner']), (req, res) => {
    const db = getDb();
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const studioId = typeof req.query.studioId === 'string' ? req.query.studioId : 'all';
    const isTemplate = req.query.template === '1';

    const defaultStudio = db.studios[0];
    const sampleTrainer = db.users.find((u) => u.role === 'trainer' && u.active);

    const rows = isTemplate
      ? [
          {
            ID: '',
            ФИО: 'Иванов Пётр Сергеевич',
            Телефон: '+7 (916) 555-12-34',
            'E-mail': 'ivanov@example.ru',
            Telegram: '@ivanov_p',
            Пол: 'Мужской',
            'Дата рождения': '1988-04-12',
            Студия: defaultStudio?.name || 'ЭТАЛОН ПРАВИЛО',
            'Ведущий тренер': sampleTrainer?.name || '',
            Статус: 'Активный',
            'Цель тренировок': 'Декомпрессия позвоночника и осанка',
            Ограничения: 'Нет данных',
            'Всего сессий': 0,
            'Последний визит': new Date().toISOString().slice(0, 10),
            'Последний вес (кг)': '',
            'Последний рост (см)': '',
          },
        ]
      : db.clients
          .filter((cl) => studioId === 'all' || !studioId || cl.studioId === studioId)
          .map((cl) => {
            const st = db.studios.find((s) => s.id === cl.studioId);
            const latest = cl.anthropometry?.[cl.anthropometry.length - 1];
            const lastHeight = latest?.heightAfterCm ?? latest?.heightBeforeCm ?? latest?.heightCm;
            return {
              ID: cl.id,
              ФИО: cl.name,
              Телефон: cl.phone || '',
              'E-mail': cl.email || '',
              Telegram: cl.telegram || '',
              Пол: cl.gender === 'female' ? 'Женский' : 'Мужской',
              'Дата рождения': cl.birthDate || `${cl.birthYear || 1990}-05-14`,
              Студия: st?.name || '',
              'Ведущий тренер': cl.assignedTrainerName || '',
              Статус: cl.clientStatus === 'inactive' ? 'Не ходит' : 'Активный',
              'Цель тренировок': cl.goal || '',
              Ограничения: cl.contraindications || '',
              'Всего сессий': cl.totalSessions ?? 0,
              'Последний визит': cl.lastVisitDate || '',
              'Последний вес (кг)': latest?.weightKg ?? '',
              'Последний рост (см)': lastHeight && lastHeight > 0 ? lastHeight : '',
            };
          });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    worksheet['!cols'] = [
      { wch: 16 },
      { wch: 28 },
      { wch: 18 },
      { wch: 24 },
      { wch: 16 },
      { wch: 10 },
      { wch: 14 },
      { wch: 24 },
      { wch: 22 },
      { wch: 12 },
      { wch: 30 },
      { wch: 26 },
      { wch: 13 },
      { wch: 15 },
      { wch: 18 },
      { wch: 18 },
    ];

    const dateSlug = new Date().toISOString().slice(0, 10);
    const filePrefix = isTemplate ? 'etalon-pravilo-clients-template' : `etalon-pravilo-clients-${dateSlug}`;

    if (format === 'csv') {
      const csvBody = XLSX.utils.sheet_to_csv(worksheet, { FS: ';' });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filePrefix}.csv"`);
      return res.send(`\uFEFF${csvBody}`);
    }

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Клиенты');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filePrefix}.xlsx"`);
    res.send(buffer);
  });

  app.post('/api/clients/import', requireAuth(['owner']), (req, res) => {
    const db = getDb();
    const { fileName, fileBase64, duplicateMode, defaultStudioId } = (req.body || {}) as {
      fileName?: string;
      fileBase64?: string;
      duplicateMode?: 'skip' | 'update' | 'create';
      defaultStudioId?: string;
    };

    if (!fileName || !fileBase64) {
      return res.status(400).json({ error: 'Передайте файл Excel (.xlsx, .xls) или CSV (.csv)' });
    }
    const ext = path.extname(fileName.trim()).toLowerCase();
    if (!['.xlsx', '.xls', '.csv'].includes(ext)) {
      return res.status(400).json({ error: 'Поддерживаются только файлы .xlsx, .xls и .csv' });
    }

    let rawBuffer: Buffer;
    try {
      const cleanBase64 = fileBase64.includes(',') ? fileBase64.split(',').pop() || '' : fileBase64;
      rawBuffer = Buffer.from(cleanBase64, 'base64');
      if (!rawBuffer.length) throw new Error('Empty file');
    } catch {
      return res.status(400).json({ error: 'Не удалось прочитать содержимое файла' });
    }

    let workbook: XLSX.WorkBook;
    try {
      if (ext === '.csv') {
        const csvText = decodeCsvBuffer(rawBuffer);
        workbook = XLSX.read(csvText, { type: 'string', raw: false });
      } else {
        workbook = XLSX.read(rawBuffer, { type: 'buffer', cellDates: true });
      }
    } catch {
      return res.status(400).json({ error: 'Повреждённый или некорректный файл Excel/CSV' });
    }

    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return res.status(400).json({ error: 'В файле не найдено листов с данными' });
    }
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[firstSheetName],
      { defval: '' }
    );
    if (!rawRows.length) {
      return res.status(400).json({ error: 'Файл не содержит строк с клиентами' });
    }
    if (rawRows.length > 10000) {
      return res.status(400).json({ error: 'Максимум 10 000 записей за один импорт' });
    }

    const mode: 'skip' | 'update' | 'create' =
      duplicateMode === 'update' || duplicateMode === 'create' ? duplicateMode : 'skip';
    const fallbackStudio =
      (defaultStudioId && db.studios.find((s) => s.id === defaultStudioId)) || db.studios[0];

    const pickField = (row: Map<string, unknown>, aliases: string[]): unknown => {
      for (const alias of aliases) {
        if (row.has(alias)) {
          const val = row.get(alias);
          if (val !== undefined && val !== null && String(val).trim() !== '') return val;
        }
      }
      return '';
    };

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];
    const todayStr = new Date().toISOString().slice(0, 10);

    rawRows.forEach((origRow, idx) => {
      const rowNum = idx + 2;
      const normMap = new Map<string, unknown>();
      for (const [k, v] of Object.entries(origRow)) {
        normMap.set(k.trim().toLowerCase(), v);
      }

      const nameVal = String(
        pickField(normMap, ['фио', 'фио клиента', 'имя', 'клиент', 'name', 'full name', 'fullname'])
      ).trim();
      if (!nameVal) {
        errors.push(`Строка ${rowNum}: пропущена (не заполнено ФИО)`);
        skippedCount += 1;
        return;
      }

      const idVal = String(pickField(normMap, ['id', 'clientid', 'код'])).trim();
      const phoneVal = String(
        pickField(normMap, ['телефон', 'тел', 'тел.', 'номер телефона', 'мобильный', 'phone'])
      ).trim();
      const emailVal = String(
        pickField(normMap, ['e-mail', 'email', 'почта', 'электронная почта', 'mail'])
      )
        .trim()
        .toLowerCase();
      const tgVal = String(
        pickField(normMap, ['telegram', 'тг', 'телеграм', 'tg', '@username'])
      ).trim();
      const genderRaw = String(pickField(normMap, ['пол', 'gender', 'sex']))
        .trim()
        .toLowerCase();
      const gender: 'male' | 'female' =
        genderRaw.startsWith('ж') || genderRaw === 'female' || genderRaw === 'f'
          ? 'female'
          : 'male';

      const birthRaw = pickField(normMap, [
        'дата рождения',
        'др',
        'год рождения',
        'birthdate',
        'birth_date',
        'birthyear',
      ]);
      const { birthDate, birthYear } = parseSpreadsheetBirthDate(birthRaw);

      const studioRaw = String(pickField(normMap, ['студия', 'филиал', 'studio', 'studioid']))
        .trim()
        .toLowerCase();
      const matchedStudio =
        (studioRaw &&
          db.studios.find(
            (s) =>
              s.id.toLowerCase() === studioRaw ||
              s.name.toLowerCase() === studioRaw ||
              s.name.toLowerCase().includes(studioRaw) ||
              s.city.toLowerCase() === studioRaw
          )) ||
        fallbackStudio;

      const trainerRaw = String(
        pickField(normMap, ['ведущий тренер', 'тренер', 'trainer', 'assignedtrainer'])
      )
        .trim()
        .toLowerCase();
      const matchedTrainer = trainerRaw
        ? db.users.find(
            (u) =>
              u.role === 'trainer' &&
              (u.id.toLowerCase() === trainerRaw || u.name.toLowerCase().includes(trainerRaw))
          )
        : undefined;

      const statusRaw = String(pickField(normMap, ['статус', 'status', 'активность']))
        .trim()
        .toLowerCase();
      const clientStatus: 'active' | 'inactive' =
        statusRaw.includes('не ход') ||
        statusRaw === 'inactive' ||
        statusRaw === 'неактивный' ||
        statusRaw === 'архив' ||
        statusRaw === 'нет' ||
        statusRaw === '0'
          ? 'inactive'
          : 'active';

      const goalVal = String(pickField(normMap, ['цель тренировок', 'цель', 'goal'])).trim();
      const contraVal = String(
        pickField(normMap, ['ограничения', 'противопоказания', 'особенности', 'contraindications'])
      ).trim();
      const sessionsRaw = Number(
        pickField(normMap, ['всего сессий', 'сессий', 'посещения', 'totalsessions'])
      );
      const totalSessions =
        Number.isFinite(sessionsRaw) && sessionsRaw >= 0 ? Math.round(sessionsRaw) : 0;
      const lastVisitRaw = String(
        pickField(normMap, ['последний визит', 'lastvisitdate'])
      ).trim();
      const lastVisitDate = /^\d{4}-\d{2}-\d{2}$/.test(lastVisitRaw) ? lastVisitRaw : todayStr;

      const phoneDigits = normalizePhoneDigits(phoneVal);
      const existing =
        mode === 'create'
          ? undefined
          : db.clients.find((c) => {
              if (idVal && c.id === idVal) return true;
              if (phoneDigits.length >= 7 && normalizePhoneDigits(c.phone || '') === phoneDigits) {
                return true;
              }
              if (emailVal && c.email && c.email.toLowerCase() === emailVal) return true;
              if (
                !phoneDigits &&
                !emailVal &&
                c.name.trim().toLowerCase() === nameVal.toLowerCase() &&
                c.studioId === matchedStudio.id
              ) {
                return true;
              }
              return false;
            });

      if (existing) {
        if (mode === 'skip') {
          skippedCount += 1;
          return;
        }
        existing.name = nameVal;
        if (phoneVal) existing.phone = phoneVal;
        if (emailVal) existing.email = emailVal;
        if (tgVal) existing.telegram = tgVal;
        if (genderRaw) existing.gender = gender;
        if (birthRaw) {
          existing.birthDate = birthDate;
          existing.birthYear = birthYear;
        }
        if (studioRaw && matchedStudio) existing.studioId = matchedStudio.id;
        if (matchedTrainer) {
          existing.assignedTrainerId = matchedTrainer.id;
          existing.assignedTrainerName = matchedTrainer.name;
        }
        if (statusRaw) existing.clientStatus = clientStatus;
        if (goalVal) existing.goal = goalVal;
        if (contraVal) existing.contraindications = contraVal;
        if (Number.isFinite(sessionsRaw) && sessionsRaw > 0) existing.totalSessions = totalSessions;
        if (/^\d{4}-\d{2}-\d{2}$/.test(lastVisitRaw)) existing.lastVisitDate = lastVisitRaw;

        const linkedUser = existing.userId
          ? db.users.find((u) => u.id === existing.userId)
          : undefined;
        if (linkedUser) {
          linkedUser.name = existing.name;
          linkedUser.avatarInitials = makeAvatarInitials(existing.name);
          linkedUser.phone = existing.phone;
          if (existing.email) linkedUser.email = existing.email;
          linkedUser.telegramHandle = existing.telegram;
          linkedUser.studioId = existing.studioId;
        }
        updatedCount += 1;
        return;
      }

      const newClient: ClientProfile = {
        id: uid('cl'),
        name: nameVal,
        gender,
        clientStatus,
        phone: phoneVal,
        email: emailVal,
        telegram: tgVal,
        studioId: matchedStudio.id,
        ...(matchedTrainer
          ? { assignedTrainerId: matchedTrainer.id, assignedTrainerName: matchedTrainer.name }
          : {}),
        birthYear,
        birthDate,
        goal: goalVal || 'Общее вытяжение и декомпрессия',
        contraindications: contraVal || 'Нет данных',
        anthropometry: [],
        notes: [],
        npsScore: 95,
        totalSessions,
        lastVisitDate,
      };
      db.clients.unshift(newClient);
      createdCount += 1;
    });

    saveDb(db);
    broadcast('clients:bulk-imported', { createdCount, updatedCount, skippedCount });
    res.json({
      ok: true,
      totalRows: rawRows.length,
      createdCount,
      updatedCount,
      skippedCount,
      errors: errors.slice(0, 30),
    });
  });

  // Clients, Anthropometry, Progress Notes
  app.post('/api/clients', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const body = (req.body || {}) as Partial<ClientProfile>;
    const trimmedName = typeof body.name === 'string' ? body.name.trim() : '';
    if (!trimmedName) {
      return res.status(400).json({ error: 'Введите ФИО клиента' });
    }
    const birthDate =
      body.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(body.birthDate)
        ? body.birthDate
        : `${Number(body.birthYear) || 1990}-05-14`;
    const birthYear = Number(birthDate.slice(0, 4)) || Number(body.birthYear) || 1990;
    const studioId =
      typeof body.studioId === 'string' && db.studios.some((s) => s.id === body.studioId)
        ? body.studioId
        : currentUser.studioId && db.studios.some((s) => s.id === currentUser.studioId)
        ? currentUser.studioId
        : db.studios[0].id;
    const assignedTrainer =
      currentUser.role === 'trainer'
        ? currentUser
        : typeof body.assignedTrainerId === 'string' && body.assignedTrainerId.trim()
        ? db.users.find((u) => u.id === body.assignedTrainerId && u.role === 'trainer')
        : undefined;
    const cleanAvatar = sanitizeAvatarUrl(body.avatarUrl);
    const clPhonePayload = buildPhonePayload(
      Array.isArray(body.phones) ? body.phones : body.phone ? [body.phone] : [],
      typeof body.phone === 'string' ? body.phone : undefined
    );
    const client: ClientProfile = {
      id: uid('cl'),
      name: trimmedName,
      gender: body.gender === 'female' ? 'female' : 'male',
      clientStatus: body.clientStatus === 'inactive' ? 'inactive' : 'active',
      phone: clPhonePayload.phone,
      phones: clPhonePayload.phones,
      email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : '',
      telegram: typeof body.telegram === 'string' ? body.telegram.trim() : '',
      ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
      studioId,
      ...(assignedTrainer
        ? { assignedTrainerId: assignedTrainer.id, assignedTrainerName: assignedTrainer.name }
        : {}),
      birthYear,
      birthDate,
      goal: typeof body.goal === 'string' && body.goal.trim() ? body.goal.trim() : 'Общее вытяжение и декомпрессия',
      contraindications:
        typeof body.contraindications === 'string' && body.contraindications.trim()
          ? body.contraindications.trim()
          : 'Нет данных',
      anthropometry: [],
      notes: [],
      npsScore: 95,
      totalSessions: 0,
      lastVisitDate: new Date().toISOString().slice(0, 10),
    };
    db.clients.unshift(client);
    saveDb(db);
    broadcast('client:created', client);
    runBirthdayPushDispatch({ clientIds: [client.id] });
    res.json(currentUser.role === 'trainer' ? redactClientForTrainer(client) : client);
  });

  app.patch('/api/clients/:id', requireAuth(['owner', 'admin', 'trainer', 'client']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });

    const body = (req.body || {}) as Partial<ClientProfile>;
    const prevBirthDate = client.birthDate;

    if (currentUser.role === 'client') {
      if (client.userId !== currentUser.id) {
        return res.status(403).json({ error: 'Можно редактировать только собственный профиль' });
      }
      if (typeof body.name === 'string') {
        if (!body.name.trim()) return res.status(400).json({ error: 'ФИО не может быть пустым' });
        client.name = body.name.trim();
      }
      if (Array.isArray(body.phones)) {
        const pPayload = buildPhonePayload(body.phones, typeof body.phone === 'string' ? body.phone : undefined);
        client.phone = pPayload.phone;
        client.phones = pPayload.phones;
      } else if (typeof body.phone === 'string') {
        const pPayload = buildPhonePayload([body.phone]);
        client.phone = pPayload.phone;
        client.phones = pPayload.phones;
      }
      if (typeof body.email === 'string') client.email = body.email.trim().toLowerCase();
      if (typeof body.telegram === 'string') client.telegram = body.telegram.trim();
      if (body.gender === 'male' || body.gender === 'female') client.gender = body.gender;
      if (typeof body.goal === 'string') client.goal = body.goal.trim();
      if (typeof body.contraindications === 'string') {
        client.contraindications = body.contraindications.trim();
      }
      if (body.anamnesis !== undefined) {
        const sanitizedAnamnesis = sanitizeAnamnesisInput(body.anamnesis, currentUser.name);
        if (sanitizedAnamnesis) {
          client.anamnesis = {
            ...(client.anamnesis || {}),
            ...sanitizedAnamnesis,
          };
        }
      }
      if (typeof body.studioId === 'string' && db.studios.some((s) => s.id === body.studioId)) {
        client.studioId = body.studioId;
      }
      if (typeof body.birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.birthDate)) {
        client.birthDate = body.birthDate;
        client.birthYear = Number(body.birthDate.slice(0, 4)) || client.birthYear;
        if (body.birthDate !== prevBirthDate) {
          client.lastBirthdayGreetingYear = undefined;
        }
      }
      if (body.avatarUrl !== undefined) {
        const cleanAvatar = sanitizeAvatarUrl(body.avatarUrl);
        if (cleanAvatar === '') {
          client.avatarUrl = undefined;
        } else if (cleanAvatar) {
          client.avatarUrl = cleanAvatar;
        } else if (typeof body.avatarUrl === 'string' && body.avatarUrl.trim()) {
          return res.status(400).json({ error: 'Некорректный формат фото профиля' });
        }
      }

      const linkedUser = client.userId ? db.users.find((u) => u.id === client.userId) : undefined;
      if (linkedUser) {
        linkedUser.name = client.name;
        linkedUser.avatarInitials = makeAvatarInitials(client.name);
        linkedUser.phone = client.phone;
        linkedUser.phones = client.phones ? [...client.phones] : client.phone ? [client.phone] : [];
        if (client.email !== (linkedUser.email || '').toLowerCase()) {
          linkedUser.email = client.email;
          linkedUser.emailVerified = false;
        }
        linkedUser.telegramHandle = client.telegram;
        linkedUser.studioId = client.studioId;
        if (body.avatarUrl !== undefined) {
          linkedUser.avatarUrl = client.avatarUrl;
        }
        saveDb(db);
        broadcast('user:updated', stripPassword(linkedUser));
      } else {
        saveDb(db);
      }
      broadcast('client:updated', client);
      return res.json(client);
    }

    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
      if (body.gender === 'male' || body.gender === 'female') client.gender = body.gender;
      if (typeof body.goal === 'string') client.goal = body.goal.trim();
      if (typeof body.contraindications === 'string') {
        client.contraindications = body.contraindications.trim();
      }
      if (body.anamnesis !== undefined) {
        const sanitizedAnamnesis = sanitizeAnamnesisInput(body.anamnesis, currentUser.name);
        if (sanitizedAnamnesis) {
          client.anamnesis = {
            ...(client.anamnesis || {}),
            ...sanitizedAnamnesis,
          };
        }
      }
      if (body.clientStatus === 'active' || body.clientStatus === 'inactive') {
        client.clientStatus = body.clientStatus;
      }
      if (typeof body.birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.birthDate)) {
        client.birthDate = body.birthDate;
        client.birthYear = Number(body.birthDate.slice(0, 4)) || client.birthYear;
        if (body.birthDate !== prevBirthDate) {
          client.lastBirthdayGreetingYear = undefined;
        }
      }
      let avatarUpdatedByTrainer = false;
      if (body.avatarUrl !== undefined) {
        const cleanAvatar = sanitizeAvatarUrl(body.avatarUrl);
        if (cleanAvatar === '') {
          client.avatarUrl = undefined;
          avatarUpdatedByTrainer = true;
        } else if (cleanAvatar) {
          client.avatarUrl = cleanAvatar;
          avatarUpdatedByTrainer = true;
        } else if (typeof body.avatarUrl === 'string' && body.avatarUrl.trim()) {
          return res.status(400).json({ error: 'Некорректный формат фото профиля' });
        }
        const linkedUser = client.userId ? db.users.find((u) => u.id === client.userId) : undefined;
        if (linkedUser) {
          linkedUser.avatarUrl = client.avatarUrl;
          broadcast('user:updated', stripPassword(linkedUser));
        }
      }
      saveDb(db);
      const redacted = redactClientForTrainer(client);
      if (avatarUpdatedByTrainer) {
        broadcast('client:updated', client);
      }
      broadcast('client:status-updated', {
        id: client.id,
        clientStatus: client.clientStatus || 'active',
      });
      return res.json(redacted);
    }

    // Owner / Admin full personal & profile fields (explicit whitelist)
    if (typeof body.name === 'string') {
      if (!body.name.trim()) return res.status(400).json({ error: 'ФИО клиента не может быть пустым' });
      client.name = body.name.trim();
    }
    if (Array.isArray(body.phones)) {
      const pPayload = buildPhonePayload(body.phones, typeof body.phone === 'string' ? body.phone : undefined);
      client.phone = pPayload.phone;
      client.phones = pPayload.phones;
    } else if (typeof body.phone === 'string') {
      const pPayload = buildPhonePayload([body.phone]);
      client.phone = pPayload.phone;
      client.phones = pPayload.phones;
    }
    const linkedStaffEditUser = client.userId ? db.users.find((u) => u.id === client.userId) : undefined;
    if (linkedStaffEditUser && (Array.isArray(body.phones) || typeof body.phone === 'string')) {
      linkedStaffEditUser.phone = client.phone;
      linkedStaffEditUser.phones = client.phones ? [...client.phones] : client.phone ? [client.phone] : [];
      broadcast('user:updated', stripPassword(linkedStaffEditUser));
    }
    if (typeof body.email === 'string') client.email = body.email.trim().toLowerCase();
    if (typeof body.telegram === 'string') client.telegram = body.telegram.trim();
    if (body.gender === 'male' || body.gender === 'female') client.gender = body.gender;
    if (typeof body.studioId === 'string' && db.studios.some((s) => s.id === body.studioId)) {
      client.studioId = body.studioId;
    }
    if (typeof body.goal === 'string') client.goal = body.goal.trim();
    if (typeof body.contraindications === 'string') {
      client.contraindications = body.contraindications.trim();
    }
    if (body.anamnesis !== undefined) {
      const sanitizedAnamnesis = sanitizeAnamnesisInput(body.anamnesis, currentUser.name);
      if (sanitizedAnamnesis) {
        client.anamnesis = {
          ...(client.anamnesis || {}),
          ...sanitizedAnamnesis,
        };
      }
    }
    if (body.clientStatus === 'active' || body.clientStatus === 'inactive') {
      client.clientStatus = body.clientStatus;
    }
    if (body.assignedTrainerId !== undefined) {
      if (!body.assignedTrainerId) {
        client.assignedTrainerId = undefined;
        client.assignedTrainerName = undefined;
      } else {
        const nextTrainer = db.users.find(
          (u) => u.id === body.assignedTrainerId && u.role === 'trainer'
        );
        if (!nextTrainer) {
          return res.status(400).json({ error: 'Выбранный тренер не найден' });
        }
        client.assignedTrainerId = nextTrainer.id;
        client.assignedTrainerName = nextTrainer.name;
        if (Array.isArray(client.revokedTrainerIds)) {
          client.revokedTrainerIds = client.revokedTrainerIds.filter((id) => id !== nextTrainer.id);
        }
      }
    }
    if (typeof body.npsScore === 'number' && Number.isFinite(body.npsScore)) {
      client.npsScore = Math.max(0, Math.min(10, Math.round(body.npsScore)));
    }
    // Sync client phone/phones check already done above; keep birthDate below
    if (typeof body.birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.birthDate)) {
      client.birthDate = body.birthDate;
      client.birthYear = Number(body.birthDate.slice(0, 4)) || client.birthYear;
      if (body.birthDate !== prevBirthDate) {
        client.lastBirthdayGreetingYear = undefined;
      }
    }
    if (body.avatarUrl !== undefined) {
      const cleanAvatar = sanitizeAvatarUrl(body.avatarUrl);
      if (cleanAvatar === '') {
        client.avatarUrl = undefined;
      } else if (cleanAvatar) {
        client.avatarUrl = cleanAvatar;
      } else if (typeof body.avatarUrl === 'string' && body.avatarUrl.trim()) {
        return res.status(400).json({ error: 'Некорректный формат фото профиля' });
      }
    }

    const linkedUser = client.userId ? db.users.find((u) => u.id === client.userId) : undefined;
    if (linkedUser) {
      linkedUser.name = client.name;
      linkedUser.avatarInitials = makeAvatarInitials(client.name);
      linkedUser.phone = client.phone;
      if (client.email !== (linkedUser.email || '').toLowerCase()) {
        linkedUser.email = client.email;
        linkedUser.emailVerified = false;
      }
      linkedUser.telegramHandle = client.telegram;
      linkedUser.studioId = client.studioId;
      if (body.avatarUrl !== undefined) {
        linkedUser.avatarUrl = client.avatarUrl;
      }
    }

    saveDb(db);
    if (linkedUser) {
      broadcast('user:updated', stripPassword(linkedUser));
    }
    broadcast('client:updated', client);
    broadcast('client:status-updated', {
      id: client.id,
      clientStatus: client.clientStatus || 'active',
    });
    runBirthdayPushDispatch({ clientIds: [client.id] });
    res.json(client);
  });

  app.post('/api/clients/:id/transfer', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });

    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
    }

    const body = (req.body || {}) as {
      toTrainerId?: string;
      toStudioId?: string;
      mode?: ClientHandoverMode;
      changeClientStudio?: boolean;
      transferUpcomingBookings?: boolean;
      revokePreviousAccess?: boolean;
      note?: string;
    };

    const mode: ClientHandoverMode = body.mode === 'guest_visit' ? 'guest_visit' : 'permanent';
    const targetTrainer = db.users.find(
      (u) =>
        u.id === body.toTrainerId &&
        u.role === 'trainer' &&
        u.active !== false &&
        u.employmentStatus !== 'fired' &&
        u.ownerApproved !== false
    );
    if (!targetTrainer) {
      return res.status(400).json({ error: 'Выберите активного тренера для передачи' });
    }

    const resolvedStudioId = body.toStudioId || targetTrainer.studioId || client.studioId;
    const targetStudio = db.studios.find((s) => s.id === resolvedStudioId);
    if (!targetStudio) {
      return res.status(400).json({ error: 'Выбранная студия не найдена' });
    }

    const prevTrainerId = client.assignedTrainerId || (currentUser.role === 'trainer' ? currentUser.id : undefined);
    const prevTrainerName =
      client.assignedTrainerName ||
      (prevTrainerId ? db.users.find((u) => u.id === prevTrainerId)?.name : undefined);
    const prevStudioId = client.studioId;
    const nowDate = new Date().toISOString().slice(0, 10);
    const cleanNote = typeof body.note === 'string' ? body.note.trim().slice(0, 600) : '';

    const revokedSet = new Set(Array.isArray(client.revokedTrainerIds) ? client.revokedTrainerIds : []);
    const guestSet = new Set(Array.isArray(client.guestTrainerIds) ? client.guestTrainerIds : []);
    revokedSet.delete(targetTrainer.id);

    const updatedBookings: Booking[] = [];

    if (mode === 'permanent') {
      client.assignedTrainerId = targetTrainer.id;
      client.assignedTrainerName = targetTrainer.name;
      guestSet.delete(targetTrainer.id);

      const shouldChangeStudio = body.changeClientStudio !== false;
      if (shouldChangeStudio) {
        client.studioId = targetStudio.id;
        const linkedUser = client.userId ? db.users.find((u) => u.id === client.userId) : undefined;
        if (linkedUser) {
          linkedUser.studioId = targetStudio.id;
          broadcast('user:updated', stripPassword(linkedUser));
        }
      }

      if (body.revokePreviousAccess && prevTrainerId && prevTrainerId !== targetTrainer.id) {
        revokedSet.add(prevTrainerId);
        guestSet.delete(prevTrainerId);
      }

      if (body.transferUpcomingBookings) {
        db.bookings.forEach((bk) => {
          if (
            bk.clientId === client.id &&
            (bk.status === 'pending' || bk.status === 'confirmed') &&
            bk.date >= nowDate &&
            (!prevTrainerId || bk.trainerId === prevTrainerId || bk.trainerId === currentUser.id)
          ) {
            bk.trainerId = targetTrainer.id;
            bk.trainerName = targetTrainer.name;
            if (shouldChangeStudio) {
              bk.studioId = targetStudio.id;
            }
            updatedBookings.push(bk);
          }
        });
      }
    } else {
      if (client.assignedTrainerId !== targetTrainer.id) {
        guestSet.add(targetTrainer.id);
      }
    }

    client.revokedTrainerIds = revokedSet.size > 0 ? Array.from(revokedSet) : undefined;
    client.guestTrainerIds = guestSet.size > 0 ? Array.from(guestSet) : undefined;

    const handoverRecord: ClientHandoverRecord = {
      id: uid('hnd'),
      date: new Date().toISOString().slice(0, 16).replace('T', ' '),
      mode,
      fromTrainerId: prevTrainerId,
      fromTrainerName: prevTrainerName,
      toTrainerId: targetTrainer.id,
      toTrainerName: targetTrainer.name,
      fromStudioId: prevStudioId,
      toStudioId: targetStudio.id,
      byUserId: currentUser.id,
      byUserName: currentUser.name,
      note: cleanNote || undefined,
      revokedPreviousAccess: mode === 'permanent' ? Boolean(body.revokePreviousAccess) : false,
      transferredBookingsCount: updatedBookings.length,
    };

    const history = Array.isArray(client.handoverHistory) ? client.handoverHistory : [];
    client.handoverHistory = [handoverRecord, ...history].slice(0, 50);

    const modeLabel =
      mode === 'permanent'
        ? `Передача клиента тренеру ${targetTrainer.name} (${targetStudio.name})`
        : `Гостевое занятие с тренером ${targetTrainer.name} (${targetStudio.name})`;
    client.notes.unshift({
      id: uid('cn'),
      date: nowDate,
      authorName: currentUser.name,
      text: cleanNote ? `${modeLabel}. Комментарий: ${cleanNote}` : modeLabel,
    });

    saveDb(db);
    updatedBookings.forEach((bk) => broadcast('booking:updated', bk));
    broadcast('client:transferred', {
      clientId: client.id,
      mode,
      assignedTrainerId: client.assignedTrainerId,
      assignedTrainerName: client.assignedTrainerName,
      studioId: client.studioId,
      toTrainerId: targetTrainer.id,
      toStudioId: targetStudio.id,
    });

    res.json({
      client: currentUser.role === 'trainer' ? redactClientForTrainer(client) : client,
      updatedBookings,
      handoverRecord,
    });
  });

  app.post('/api/clients/:id/anthropometry', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });
    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
    }
    const body = req.body as Partial<AnthropometryRecord> & { rawWeightKg?: number; rawImpedanceOhm?: number };
    const scaleDev = db.equipment.find((d) => d.type === 'xiaomi_scale');
    const ageYears = new Date().getFullYear() - (client.birthYear || 1990);

    const rawHBefore = Number(body.heightBeforeCm ?? body.heightCm);
    const heightBeforeCm =
      Number.isFinite(rawHBefore) && rawHBefore > 0 ? Number(rawHBefore.toFixed(1)) : 0;
    const heightAfterCm =
      body.heightAfterCm !== undefined && body.heightAfterCm !== null && Number(body.heightAfterCm) > 0
        ? Number(Number(body.heightAfterCm).toFixed(1))
        : undefined;
    const heightDeltaCm =
      heightAfterCm !== undefined && heightBeforeCm > 0
        ? Number((heightAfterCm - heightBeforeCm).toFixed(1))
        : undefined;
    const heightCm = heightAfterCm ?? heightBeforeCm;

    const computed = calculateMiScale2Metrics({
      rawWeightKg: Number(body.rawWeightKg ?? body.weightKg) || 75,
      heightCm: heightBeforeCm,
      ageYears,
      gender: client.gender || 'male',
      rawImpedanceOhm: body.impedanceOhm ?? body.rawImpedanceOhm,
      balanceTestSec: body.balanceTestSec,
      calibration: scaleDev?.calibration,
    });

    const rec: AnthropometryRecord = {
      id: uid('an'),
      date: new Date().toISOString().slice(0, 10),
      phase: heightAfterCm !== undefined ? 'paired' : body.phase || 'before',
      heightCm,
      heightBeforeCm,
      heightAfterCm,
      heightDeltaCm,
      weightKg: body.weightKg !== undefined ? Number(body.weightKg) : computed.weightKg,
      bmi: body.bmi !== undefined ? Number(body.bmi) : computed.bmi,
      bodyFatPct: body.bodyFatPct !== undefined ? Number(body.bodyFatPct) : computed.bodyFatPct,
      muscleMassKg: body.muscleMassKg !== undefined ? Number(body.muscleMassKg) : computed.muscleMassKg,
      waterPct: body.waterPct !== undefined ? Number(body.waterPct) : computed.waterPct,
      proteinPct: body.proteinPct !== undefined ? Number(body.proteinPct) : computed.proteinPct,
      visceralFatLevel: body.visceralFatLevel !== undefined ? Number(body.visceralFatLevel) : computed.visceralFatLevel,
      boneMassKg: body.boneMassKg !== undefined ? Number(body.boneMassKg) : computed.boneMassKg,
      bmrKcal: body.bmrKcal !== undefined ? Number(body.bmrKcal) : computed.bmrKcal,
      idealWeightKg: body.idealWeightKg !== undefined ? Number(body.idealWeightKg) : computed.idealWeightKg,
      bodyAgeYears: body.bodyAgeYears !== undefined ? Number(body.bodyAgeYears) : computed.bodyAgeYears,
      bodyScore: body.bodyScore !== undefined ? Number(body.bodyScore) : computed.bodyScore,
      bodyType: body.bodyType || computed.bodyType,
      impedanceOhm: body.impedanceOhm !== undefined ? Number(body.impedanceOhm) : computed.impedanceOhm,
      balanceTestSec: body.balanceTestSec !== undefined ? Number(body.balanceTestSec) : computed.balanceTestSec,
      bpSys: Number(body.bpSys) || 120,
      bpDia: Number(body.bpDia) || 80,
      pulseRest: Number(body.pulseRest) || 68,
      flexibilityScore: Number(body.flexibilityScore) || 70,
      painIndex: Number(body.painIndex ?? 3),
      calibratedScale: body.calibratedScale ?? (scaleDev?.calibration?.calibrated ?? true),
      notes: body.notes || 'Синхронизация Mi Body Composition Scale 2 + замер роста',
    };
    client.anthropometry.push(rec);
    saveDb(db);
    broadcast('client:updated', client);
    res.json(rec);
  });

  app.patch('/api/clients/:id/anthropometry/:recId', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });
    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
    }
    const rec = client.anthropometry.find((a) => a.id === req.params.recId);
    if (!rec) return res.status(404).json({ error: 'Замер не найден' });

    const body = req.body as Partial<AnthropometryRecord> & { heightAfterCm?: number | null };
    if (typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())) {
      rec.date = body.date.trim();
    }
    if (body.heightBeforeCm !== undefined && Number.isFinite(Number(body.heightBeforeCm)) && Number(body.heightBeforeCm) > 0) {
      rec.heightBeforeCm = Number(Number(body.heightBeforeCm).toFixed(1));
    }
    if ('heightAfterCm' in body) {
      if (body.heightAfterCm === null || body.heightAfterCm === undefined || String(body.heightAfterCm) === '') {
        rec.heightAfterCm = undefined;
        rec.heightDeltaCm = undefined;
        rec.heightCm = rec.heightBeforeCm;
        rec.phase = body.phase === 'after' ? 'after' : 'before';
      } else if (Number.isFinite(Number(body.heightAfterCm)) && Number(body.heightAfterCm) > 0) {
        rec.heightAfterCm = Number(Number(body.heightAfterCm).toFixed(1));
        rec.heightDeltaCm =
          rec.heightBeforeCm > 0
            ? Number((rec.heightAfterCm - rec.heightBeforeCm).toFixed(1))
            : undefined;
        rec.heightCm = rec.heightAfterCm;
        rec.phase = 'paired';
      }
    } else if (rec.heightAfterCm !== undefined) {
      rec.heightDeltaCm =
        rec.heightBeforeCm > 0
          ? Number((rec.heightAfterCm - rec.heightBeforeCm).toFixed(1))
          : undefined;
      rec.heightCm = rec.heightAfterCm;
    } else {
      rec.heightCm = rec.heightBeforeCm;
    }

    const numKeys: Array<keyof AnthropometryRecord> = [
      'weightKg',
      'bmi',
      'bodyFatPct',
      'muscleMassKg',
      'waterPct',
      'proteinPct',
      'visceralFatLevel',
      'boneMassKg',
      'bmrKcal',
      'idealWeightKg',
      'bodyAgeYears',
      'bodyScore',
      'impedanceOhm',
      'balanceTestSec',
      'bpSys',
      'bpDia',
      'pulseRest',
      'flexibilityScore',
      'painIndex',
    ];
    for (const key of numKeys) {
      const val = body[key];
      if (val !== undefined && val !== null && Number.isFinite(Number(val))) {
        (rec as unknown as Record<string, unknown>)[key] = Number(val);
      }
    }
    if (typeof body.bodyType === 'string' && body.bodyType.trim()) {
      rec.bodyType = body.bodyType.trim();
    }
    if (typeof body.calibratedScale === 'boolean') {
      rec.calibratedScale = body.calibratedScale;
    }
    if (typeof body.notes === 'string') {
      rec.notes = body.notes;
    }

    // Keep BMI consistent if weight or height changed and BMI wasn't explicitly fixed
    if (body.bmi === undefined && rec.heightCm > 0 && rec.weightKg > 0) {
      rec.bmi = Number((rec.weightKg / Math.pow(rec.heightCm / 100, 2)).toFixed(1));
    }

    saveDb(db);
    broadcast('client:updated', client);
    res.json(rec);
  });

  app.delete('/api/clients/:id/anthropometry/:recId', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });
    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
    }
    const exists = client.anthropometry.some((a) => a.id === req.params.recId);
    if (!exists) return res.status(404).json({ error: 'Замер не найден' });
    client.anthropometry = client.anthropometry.filter((a) => a.id !== req.params.recId);
    saveDb(db);
    broadcast('client:updated', client);
    res.json({ ok: true, id: req.params.recId, clientId: client.id });
  });

  app.post('/api/clients/:id/notes', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });
    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
    }
    const note = {
      id: uid('cn'),
      date: new Date().toISOString().slice(0, 10),
      authorName: currentUser.name,
      text: req.body.text || '',
    };
    client.notes.unshift(note);
    saveDb(db);
    res.json(note);
  });

  // Client Anamnesis Medical Files (MRI scans, doctor conclusions, X-rays, analyses)
  app.post(
    '/api/clients/:id/anamnesis-files',
    requireAuth(['owner', 'admin', 'trainer', 'client']),
    (req, res) => {
      const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
      const db = getDb();
      const client = db.clients.find((c) => c.id === req.params.id);
      if (!client) return res.status(404).json({ error: 'Клиент не найден' });

      if (currentUser.role === 'client') {
        if (client.userId !== currentUser.id) {
          return res.status(403).json({ error: 'Можно загружать документы только в свой профиль' });
        }
      } else if (currentUser.role === 'trainer') {
        const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
        if (!allowed.has(client.id)) {
          return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
        }
      }

      const body = (req.body || {}) as {
        fileName?: string;
        mimeType?: string;
        dataBase64?: string;
        category?: ClientMedicalFileCategory;
        title?: string;
        documentDate?: string;
        notes?: string;
      };

      const rawName = path.basename(String(body.fileName || '').trim()).slice(0, 180);
      if (!rawName) {
        return res.status(400).json({ error: 'Укажите имя загружаемого файла' });
      }
      const ext = path.extname(rawName).toLowerCase();
      if (!ALLOWED_ANAMNESIS_EXTS.has(ext)) {
        return res.status(400).json({
          error:
            'Неподдерживаемый формат файла. Допустимы: изображения (JPG, PNG, WEBP), PDF, DOC/DOCX, TXT и DICOM (.dcm).',
        });
      }

      const rawData = String(body.dataBase64 || '').trim();
      if (!rawData) {
        return res.status(400).json({ error: 'Содержимое файла отсутствует' });
      }
      const base64Body = rawData.includes(',') ? rawData.slice(rawData.indexOf(',') + 1) : rawData;
      let fileBuffer: Buffer;
      try {
        fileBuffer = Buffer.from(base64Body, 'base64');
      } catch {
        return res.status(400).json({ error: 'Некорректное содержимое файла' });
      }
      if (!fileBuffer.length) {
        return res.status(400).json({ error: 'Файл пустой' });
      }
      if (fileBuffer.length > MAX_ANAMNESIS_FILE_BYTES) {
        return res.status(400).json({
          error: 'Размер файла превышает 12 МБ. Сожмите изображение или PDF и повторите загрузку.',
        });
      }

      const fileId = uid('medf');
      const safeClientDirName = client.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const storedFileName = `${fileId}${ext}`;
      const clientDir = path.join(CLIENT_FILES_DIR, safeClientDirName);
      fs.mkdirSync(clientDir, { recursive: true });
      fs.writeFileSync(path.join(clientDir, storedFileName), fileBuffer);

      const category: ClientMedicalFileCategory =
        body.category && ALLOWED_ANAMNESIS_CATEGORIES.has(body.category)
          ? body.category
          : 'other';

      const mimeType =
        typeof body.mimeType === 'string' && body.mimeType.trim()
          ? body.mimeType.trim().slice(0, 120)
          : ext === '.pdf'
          ? 'application/pdf'
          : ext === '.png'
          ? 'image/png'
          : ext === '.webp'
          ? 'image/webp'
          : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : 'application/octet-stream';

      const fileRecord: ClientAnamnesisFile = {
        id: fileId,
        fileName: rawName,
        mimeType,
        sizeBytes: fileBuffer.length,
        category,
        title: typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 160) : rawName,
        documentDate:
          typeof body.documentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.documentDate)
            ? body.documentDate
            : undefined,
        notes: typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 500) : undefined,
        storedFileName,
        uploadedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        uploadedByName: currentUser.name,
        uploadedByRole: currentUser.role,
      };

      if (!Array.isArray(client.anamnesisFiles)) {
        client.anamnesisFiles = [];
      }
      client.anamnesisFiles.unshift(fileRecord);
      saveDb(db);

      const responseClient = currentUser.role === 'trainer' ? redactClientForTrainer(client) : client;
      broadcast('client:updated', client);
      res.json({ file: fileRecord, client: responseClient });
    }
  );

  app.get(
    '/api/clients/:id/anamnesis-files/:fileId',
    requireAuth(['owner', 'admin', 'trainer', 'client']),
    (req, res) => {
      const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
      const db = getDb();
      const client = db.clients.find((c) => c.id === req.params.id);
      if (!client) return res.status(404).json({ error: 'Клиент не найден' });

      if (currentUser.role === 'client') {
        if (client.userId !== currentUser.id) {
          return res.status(403).json({ error: 'Нет доступа к файлам другого клиента' });
        }
      } else if (currentUser.role === 'trainer') {
        const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
        if (!allowed.has(client.id)) {
          return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
        }
      }

      const fileRecord = (client.anamnesisFiles || []).find((f) => f.id === req.params.fileId);
      if (!fileRecord) return res.status(404).json({ error: 'Файл не найден' });

      const safeClientDirName = client.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const filePath = path.join(
        CLIENT_FILES_DIR,
        safeClientDirName,
        path.basename(fileRecord.storedFileName)
      );
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'Файл отсутствует на сервере' });
      }

      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', fileRecord.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename*=UTF-8''${encodeURIComponent(fileRecord.fileName)}`
      );
      res.sendFile(filePath);
    }
  );

  app.delete(
    '/api/clients/:id/anamnesis-files/:fileId',
    requireAuth(['owner', 'admin', 'trainer', 'client']),
    (req, res) => {
      const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
      const db = getDb();
      const client = db.clients.find((c) => c.id === req.params.id);
      if (!client) return res.status(404).json({ error: 'Клиент не найден' });

      if (currentUser.role === 'client') {
        if (client.userId !== currentUser.id) {
          return res.status(403).json({ error: 'Нет доступа к файлам другого клиента' });
        }
      } else if (currentUser.role === 'trainer') {
        const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
        if (!allowed.has(client.id)) {
          return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
        }
      }

      if (!Array.isArray(client.anamnesisFiles)) client.anamnesisFiles = [];
      const target = client.anamnesisFiles.find((f) => f.id === req.params.fileId);
      if (!target) return res.status(404).json({ error: 'Файл не найден' });

      const safeClientDirName = client.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const filePath = path.join(
        CLIENT_FILES_DIR,
        safeClientDirName,
        path.basename(target.storedFileName)
      );
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // Ignore disk unlink errors if already gone
      }

      client.anamnesisFiles = client.anamnesisFiles.filter((f) => f.id !== req.params.fileId);
      saveDb(db);
      broadcast('client:updated', client);
      res.json({
        ok: true,
        id: req.params.fileId,
        client: currentUser.role === 'trainer' ? redactClientForTrainer(client) : client,
      });
    }
  );

  // Posture Laser Level & Photo Angle Assessments (Before / After Correction)
  app.post('/api/clients/:id/posture-assessments', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });
    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
    }
    const parsed = sanitizePostureAssessmentInput(req.body, uid('posture'), currentUser.name);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    if (!Array.isArray(client.postureAssessments)) {
      client.postureAssessments = [];
    }
    client.postureAssessments.unshift(parsed.record);
    saveDb(db);
    broadcast('client:posture-updated', {
      clientId: client.id,
      postureAssessments: client.postureAssessments,
    });
    res.json({
      assessment: parsed.record,
      client: currentUser.role === 'trainer' ? redactClientForTrainer(client) : client,
    });
  });

  app.patch('/api/clients/:id/posture-assessments/:aid', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });
    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
    }
    if (!Array.isArray(client.postureAssessments)) client.postureAssessments = [];
    const idx = client.postureAssessments.findIndex((a) => a.id === req.params.aid);
    if (idx === -1) return res.status(404).json({ error: 'Замер осанки не найден' });

    const existing = client.postureAssessments[idx];
    const mergedRaw = { ...existing, ...(req.body || {}), id: existing.id };
    const parsed = sanitizePostureAssessmentInput(
      mergedRaw,
      existing.id,
      existing.recordedBy || currentUser.name
    );
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    client.postureAssessments[idx] = parsed.record;
    saveDb(db);
    broadcast('client:posture-updated', {
      clientId: client.id,
      postureAssessments: client.postureAssessments,
    });
    res.json({
      assessment: parsed.record,
      client: currentUser.role === 'trainer' ? redactClientForTrainer(client) : client,
    });
  });

  app.delete('/api/clients/:id/posture-assessments/:aid', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const client = db.clients.find((c) => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });
    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к карточке этого клиента' });
      }
    }
    if (!Array.isArray(client.postureAssessments)) client.postureAssessments = [];
    const beforeLen = client.postureAssessments.length;
    client.postureAssessments = client.postureAssessments.filter((a) => a.id !== req.params.aid);
    if (client.postureAssessments.length === beforeLen) {
      return res.status(404).json({ error: 'Замер осанки не найден' });
    }
    saveDb(db);
    broadcast('client:posture-updated', {
      clientId: client.id,
      postureAssessments: client.postureAssessments,
    });
    res.json({
      ok: true,
      id: req.params.aid,
      client: currentUser.role === 'trainer' ? redactClientForTrainer(client) : client,
    });
  });

  // Equipment status, configuration, calibration & real hardware bridge telemetry
  app.get('/api/hardware/bridge-info', requireAuth(['owner', 'admin', 'trainer']), (_req, res) => {
    const key = process.env.HARDWARE_BRIDGE_KEY || 'etalon-studio-bridge';
    res.json({
      telemetryEndpoint: '/api/hardware/telemetry',
      bridgeKey: key,
    });
  });

  app.patch('/api/equipment/:id', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const db = getDb();
    const dev = db.equipment.find((d) => d.id === req.params.id);
    if (!dev) return res.status(404).json({ error: 'Устройство не найдено' });
    const body = req.body as Partial<typeof dev>;
    if (body.hardwareConfig) {
      dev.hardwareConfig = { ...(dev.hardwareConfig || { transport: 'web_bluetooth' }), ...body.hardwareConfig };
    }
    if (body.calibration) {
      dev.calibration = { ...(dev.calibration || { tareOffsetKg: 0, gainFactor: 1, impedanceOffsetOhm: 0, referenceWeightKg: 50, calibrated: true, lastCalibratedAt: '' }), ...body.calibration };
    }
    const { hardwareConfig: _hc, calibration: _cal, ...rest } = body;
    Object.assign(dev, rest, { lastSyncAt: new Date().toISOString() });
    saveDb(db);
    broadcast('equipment:updated', dev);
    res.json(dev);
  });

  app.get('/api/hardware/native-bluetooth/devices', requireAuth(['owner', 'admin', 'trainer']), async (_req, res) => {
    const summary = await listNativeBluetoothDevices();
    res.json({
      ...summary,
      activeConnections: getActiveNativeBluetoothSummary(),
    });
  });

  app.post('/api/hardware/native-bluetooth/connect', requireAuth(['owner', 'admin', 'trainer']), async (req, res) => {
    const body = (req.body || {}) as {
      type?: EquipmentType;
      deviceId?: string;
      deviceName?: string;
      address?: string;
      addressType?: 'public' | 'random' | 'unspecified';
      port?: string;
      protocol?: NativeBluetoothProtocol;
      baudRate?: number;
    };
    const validTypes: EquipmentType[] = [
      'esp32_limbs',
      'myoblue_emg',
      'wahoo_tickr',
      'xiaomi_scale',
      'bp_b05',
      'winch_controller',
    ];
    if (!body.type || !validTypes.includes(body.type)) {
      return res.status(400).json({ error: 'Укажите корректный тип датчика (type).' });
    }
    const db = getDb();
    const dev = db.equipment.find((d) => d.type === body.type);
    if (!dev) {
      return res.status(404).json({ error: 'Датчик не найден в конфигурации студии.' });
    }

    const result = await connectNativeBluetoothDevice({
      type: body.type,
      deviceId: String(body.deviceId || body.port || body.address || '').slice(0, 180),
      deviceName: body.deviceName ? String(body.deviceName).slice(0, 90) : undefined,
      address: body.address ? String(body.address).slice(0, 180) : undefined,
      addressType:
        body.addressType === 'random' || body.addressType === 'public'
          ? body.addressType
          : undefined,
      port: body.port ? String(body.port).slice(0, 120) : undefined,
      protocol: body.protocol || 'auto',
      baudRate: body.baudRate,
      callbacks: {
        onPacket: (packet) => {
          const curDb = getDb();
          const curDev = curDb.equipment.find((d) => d.type === packet.type);
          if (!curDev) return;
          curDev.connected = true;
          curDev.streaming = true;
          curDev.connectionMode = 'native_bluetooth';
          curDev.lastError = '';
          curDev.lastSyncAt = packet.timestamp;
          if (typeof packet.batteryPct === 'number') curDev.batteryPct = packet.batteryPct;
          curDev.signalQualityPct = 96;
          if (curDev.type === 'esp32_limbs') {
            curDev.lastReadingText = `ЛР ${(packet.lh ?? 0).toFixed(1)} · ПР ${(packet.rh ?? 0).toFixed(1)} · ЛН ${(packet.lf ?? 0).toFixed(1)} · ПН ${(packet.rf ?? 0).toFixed(1)} кг`;
          } else if (curDev.type === 'myoblue_emg') {
            curDev.lastReadingText = `CH1: ${(packet.emgCh1Mv ?? 0).toFixed(2)} мВ · CH2: ${(packet.emgCh2Mv ?? 0).toFixed(2)} мВ`;
          } else if (curDev.type === 'wahoo_tickr' && packet.heartRateBpm !== undefined) {
            curDev.lastReadingText =
              packet.heartRateBpm > 0
                ? `${Math.round(packet.heartRateBpm)} уд/мин`
                : 'Подключён — определение оптического пульса...';
          } else if (curDev.type === 'xiaomi_scale' && packet.weightKg) {
            curDev.lastReadingText = `${packet.weightKg.toFixed(1)} кг${packet.impedanceOhm ? ` · BIA ${packet.impedanceOhm} Ω` : ''}`;
          } else if (curDev.type === 'bp_b05' && packet.sys && packet.dia) {
            curDev.lastReadingText = `${packet.sys}/${packet.dia} мм рт. ст.${packet.pulse ? ` · ${packet.pulse} уд/мин` : ''}`;
          }
          saveDb(curDb);
          broadcast('hardware:telemetry', packet);
          broadcast('equipment:updated', curDev);
        },
        onStatus: (statusMsg) => {
          const curDb = getDb();
          const curDev = curDb.equipment.find((d) => d.type === body.type);
          if (!curDev) return;
          curDev.connected = true;
          curDev.streaming = true;
          curDev.connectionMode = 'native_bluetooth';
          curDev.lastReadingText = statusMsg;
          saveDb(curDb);
          broadcast('equipment:updated', curDev);
        },
        onDisconnect: (reason) => {
          const curDb = getDb();
          const curDev = curDb.equipment.find((d) => d.type === body.type);
          if (!curDev) return;
          if (curDev.type === 'bp_b05' || curDev.type === 'xiaomi_scale') {
            curDev.connected = true;
            curDev.streaming = false;
            curDev.lastError = '';
            curDev.lastReadingText =
              curDev.type === 'bp_b05'
                ? `${curDev.lastReadingText && !curDev.lastReadingText.includes('Отключено') ? `${curDev.lastReadingText.split(' · готов')[0]} · ` : ''}готов к замеру (нажмите START/MEM)`
                : `${curDev.lastReadingText && !curDev.lastReadingText.includes('Отключено') ? `${curDev.lastReadingText.split(' · готов')[0]} · ` : ''}готов (встаньте на весы)`;
            saveDb(curDb);
            broadcast('equipment:updated', curDev);
            return;
          }
          curDev.connected = false;
          curDev.streaming = false;
          curDev.connectionMode = 'disconnected';
          curDev.lastError = reason || 'Штатный Bluetooth отключён.';
          saveDb(curDb);
          broadcast('equipment:updated', curDev);
        },
      },
    });

    if (result.success) {
      dev.connected = true;
      dev.streaming = true;
      dev.connectionMode = 'native_bluetooth';
      dev.lastError = '';
      dev.lastReadingText = result.message;
      dev.lastSyncAt = new Date().toISOString();
      dev.hardwareConfig = {
        ...(dev.hardwareConfig || { transport: 'native_bluetooth' }),
        transport: 'native_bluetooth',
        nativeAddress: String(body.port || body.address || body.deviceId || ''),
        nativeProtocol: result.protocol,
        lastDeviceName: result.deviceName,
      };
      saveDb(db);
      broadcast('equipment:updated', dev);
      return res.json({ ...result, device: dev });
    }

    if (result.fallbackToWebBluetooth) {
      return res.json({ ...result, device: dev });
    }

    dev.connected = false;
    dev.streaming = false;
    dev.connectionMode = 'disconnected';
    dev.lastError = result.message;
    saveDb(db);
    broadcast('equipment:updated', dev);
    return res.status(400).json({ ...result, device: dev });
  });

  app.post('/api/hardware/native-bluetooth/disconnect', requireAuth(['owner', 'admin', 'trainer']), async (req, res) => {
    const body = (req.body || {}) as { type?: EquipmentType };
    if (!body.type) return res.status(400).json({ error: 'Укажите type датчика.' });
    await disconnectNativeBluetoothDevice(body.type);
    const db = getDb();
    const dev = db.equipment.find((d) => d.type === body.type);
    if (dev) {
      dev.connected = false;
      dev.streaming = false;
      dev.connectionMode = 'disconnected';
      dev.lastReadingText = 'Отключено оператором';
      dev.lastError = '';
      saveDb(db);
      broadcast('equipment:updated', dev);
    }
    res.json({ ok: true, device: dev });
  });

  app.post('/api/hardware/native-bluetooth/write', requireAuth(['owner', 'admin', 'trainer']), async (req, res) => {
    const body = (req.body || {}) as { type?: EquipmentType; command?: string };
    if (!body.type || typeof body.command !== 'string') {
      return res.status(400).json({ error: 'Укажите type и command.' });
    }
    const ok = await writeNativeBluetoothCommand(body.type, body.command);
    res.json({ ok });
  });

  app.post('/api/hardware/telemetry', (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    const payload = token ? verifyToken(token) : null;
    const bridgeKey = req.headers['x-hardware-key'] || (typeof req.query.key === 'string' ? req.query.key : '');
    const expectedKey = process.env.HARDWARE_BRIDGE_KEY || 'etalon-studio-bridge';

    if (!payload && bridgeKey !== expectedKey) {
      return res.status(401).json({ error: 'Требуется токен персонала или x-hardware-key шлюза' });
    }

    const db = getDb();
    const body = (req.body || {}) as Partial<LiveHardwarePacket> & { deviceId?: string };
    const dev =
      (body.deviceId && db.equipment.find((d) => d.id === body.deviceId)) ||
      (body.type && db.equipment.find((d) => d.type === body.type));
    if (!dev) {
      return res.status(404).json({ error: 'Датчик с указанным type/deviceId не найден' });
    }

    const sourceMode =
      body.source === 'native_bluetooth' ||
      body.source === 'websocket_bridge' ||
      body.source === 'web_serial' ||
      body.source === 'web_bluetooth' ||
      body.source === 'virtual_test'
        ? body.source
        : 'http_bridge';

    const packet: LiveHardwarePacket = {
      type: dev.type,
      source: sourceMode,
      timestamp: new Date().toISOString(),
      deviceName: body.deviceName || dev.name,
      batteryPct: typeof body.batteryPct === 'number' ? body.batteryPct : undefined,
      lh: typeof body.lh === 'number' ? body.lh : undefined,
      rh: typeof body.rh === 'number' ? body.rh : undefined,
      lf: typeof body.lf === 'number' ? body.lf : undefined,
      rf: typeof body.rf === 'number' ? body.rf : undefined,
      emgCh1Mv: typeof body.emgCh1Mv === 'number' ? body.emgCh1Mv : undefined,
      emgCh2Mv: typeof body.emgCh2Mv === 'number' ? body.emgCh2Mv : undefined,
      heartRateBpm: typeof body.heartRateBpm === 'number' ? body.heartRateBpm : undefined,
      weightKg: typeof body.weightKg === 'number' ? body.weightKg : undefined,
      impedanceOhm: typeof body.impedanceOhm === 'number' ? body.impedanceOhm : undefined,
      stabilized: typeof body.stabilized === 'boolean' ? body.stabilized : undefined,
      sys: typeof body.sys === 'number' ? body.sys : undefined,
      dia: typeof body.dia === 'number' ? body.dia : undefined,
      map: typeof body.map === 'number' ? body.map : undefined,
      pulse: typeof body.pulse === 'number' ? body.pulse : undefined,
      winchState: body.winchState,
      winchTensionKg: typeof body.winchTensionKg === 'number' ? body.winchTensionKg : undefined,
      winchSpeedPct: typeof body.winchSpeedPct === 'number' ? body.winchSpeedPct : undefined,
      winchMotorHz: typeof body.winchMotorHz === 'number' ? body.winchMotorHz : undefined,
      winchRopeTravelCm: typeof body.winchRopeTravelCm === 'number' ? body.winchRopeTravelCm : undefined,
      winchTargetKg: typeof body.winchTargetKg === 'number' ? body.winchTargetKg : undefined,
      winchMaxKg: typeof body.winchMaxKg === 'number' ? body.winchMaxKg : undefined,
    };

    dev.connected = true;
    dev.streaming = true;
    dev.connectionMode =
      sourceMode === 'native_bluetooth'
        ? 'native_bluetooth'
        : sourceMode === 'web_serial'
        ? 'web_serial'
        : sourceMode === 'virtual_test'
        ? 'virtual_test'
        : 'websocket_bridge';
    dev.lastError = '';
    dev.lastSyncAt = packet.timestamp;
    if (typeof packet.batteryPct === 'number') dev.batteryPct = packet.batteryPct;
    dev.signalQualityPct = 95;

    if (dev.type === 'esp32_limbs') {
      dev.lastReadingText = `ЛР ${(packet.lh ?? 0).toFixed(1)} · ПР ${(packet.rh ?? 0).toFixed(1)} · ЛН ${(packet.lf ?? 0).toFixed(1)} · ПН ${(packet.rf ?? 0).toFixed(1)} кг`;
    } else if (dev.type === 'myoblue_emg') {
      dev.lastReadingText = `CH1: ${(packet.emgCh1Mv ?? 0).toFixed(2)} мВ · CH2: ${(packet.emgCh2Mv ?? 0).toFixed(2)} мВ`;
    } else if (dev.type === 'wahoo_tickr' && packet.heartRateBpm) {
      dev.lastReadingText = `${Math.round(packet.heartRateBpm)} уд/мин`;
    } else if (dev.type === 'xiaomi_scale' && packet.weightKg) {
      dev.lastReadingText = `${packet.weightKg.toFixed(1)} кг${packet.impedanceOhm ? ` · BIA ${packet.impedanceOhm} Ω` : ''}`;
    } else if (dev.type === 'bp_b05' && packet.sys && packet.dia) {
      dev.lastReadingText = `${packet.sys}/${packet.dia} мм рт. ст.${packet.pulse ? ` · ${packet.pulse} уд/мин` : ''}`;
    } else if (dev.type === 'winch_controller') {
      dev.lastReadingText = `220В ПЧ [${packet.winchState || 'IDLE'}] · ${(packet.winchTensionKg ?? 0).toFixed(1)} кг · ${(packet.winchMotorHz ?? 0).toFixed(1)} Гц`;
    }

    saveDb(db);
    broadcast('hardware:telemetry', packet);
    broadcast('equipment:updated', dev);
    res.json({ ok: true, packet, device: dev });
  });

  // Complete Live Training Session + Payment + Subscription Deduction + Auto Notification
  app.post('/api/sessions', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const body = req.body as Partial<TrainingSessionRecord> & {
      subscriptionId?: string;
      assignTrainerAndStudio?: boolean;
    };
    const client = db.clients.find((c) => c.id === body.clientId);
    if (!client) return res.status(404).json({ error: 'Клиент не найден' });

    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к проведению сессии с этим клиентом' });
      }
    }

    const requestedStudioId = typeof body.studioId === 'string' && body.studioId ? body.studioId : client.studioId;
    const sessionStudio = db.studios.find((s) => s.id === requestedStudioId);
    if (!sessionStudio) {
      return res.status(400).json({ error: 'Выбранная студия не найдена' });
    }

    let resolvedTrainer: UserAccount = currentUser;
    if (currentUser.role !== 'trainer' && typeof body.trainerId === 'string' && body.trainerId) {
      const picked = db.users.find(
        (u) =>
          u.id === body.trainerId &&
          u.active !== false &&
          u.employmentStatus !== 'fired' &&
          (u.role === 'trainer' || u.id === currentUser.id)
      );
      if (!picked) {
        return res.status(400).json({ error: 'Выбранный тренер не найден или неактивен' });
      }
      resolvedTrainer = picked;
    }

    const isGuestStudioSession =
      sessionStudio.id !== client.studioId ||
      (Boolean(client.assignedTrainerId) && client.assignedTrainerId !== resolvedTrainer.id);

    const sanitizeLimbs = (raw?: Partial<{ lh: number; rh: number; lf: number; rf: number }>) => ({
      lh: Number(raw?.lh) || 0,
      rh: Number(raw?.rh) || 0,
      lf: Number(raw?.lf) || 0,
      rf: Number(raw?.rf) || 0,
    });

    const sanitizedExercises = Array.isArray(body.completedExercises)
      ? body.completedExercises.map((ex) => ({
          exerciseId: String(ex.exerciseId || uid('ex')),
          title: String(ex.title || 'Упражнение').slice(0, 180),
          durationSec: Math.max(0, Number(ex.durationSec) || 0),
          minWinchKg: typeof ex.minWinchKg === 'number' ? Number(ex.minWinchKg.toFixed(1)) : undefined,
          maxWinchKg: Number(ex.maxWinchKg) || 0,
          minLimbLoads: ex.minLimbLoads ? sanitizeLimbs(ex.minLimbLoads) : undefined,
          maxLimbLoads: ex.maxLimbLoads ? sanitizeLimbs(ex.maxLimbLoads) : undefined,
          minEmgMv: typeof ex.minEmgMv === 'number' ? Number(ex.minEmgMv.toFixed(2)) : undefined,
          avgEmgMv: Number(ex.avgEmgMv) || 0,
          maxEmgMv: typeof ex.maxEmgMv === 'number' ? Number(ex.maxEmgMv.toFixed(2)) : undefined,
          minEmgCh2Mv: typeof ex.minEmgCh2Mv === 'number' ? Number(ex.minEmgCh2Mv.toFixed(2)) : undefined,
          avgEmgCh2Mv: typeof ex.avgEmgCh2Mv === 'number' ? Number(ex.avgEmgCh2Mv.toFixed(2)) : undefined,
          maxEmgCh2Mv: typeof ex.maxEmgCh2Mv === 'number' ? Number(ex.maxEmgCh2Mv.toFixed(2)) : undefined,
          minHrBpm: typeof ex.minHrBpm === 'number' && ex.minHrBpm > 0 ? Math.round(ex.minHrBpm) : undefined,
          avgHrBpm: typeof ex.avgHrBpm === 'number' && ex.avgHrBpm > 0 ? Math.round(ex.avgHrBpm) : undefined,
          maxHrBpm: typeof ex.maxHrBpm === 'number' && ex.maxHrBpm > 0 ? Math.round(ex.maxHrBpm) : undefined,
          clientRating:
            typeof ex.clientRating === 'number'
              ? Math.max(1, Math.min(5, Math.round(ex.clientRating)))
              : undefined,
          discomfortLevel:
            typeof ex.discomfortLevel === 'number'
              ? Math.max(0, Math.min(10, Math.round(ex.discomfortLevel)))
              : undefined,
          clientFeeling:
            typeof ex.clientFeeling === 'string' ? ex.clientFeeling.trim().slice(0, 400) : undefined,
          trainerNote:
            typeof ex.trainerNote === 'string' ? ex.trainerNote.trim().slice(0, 600) : undefined,
        }))
      : [];

    const rawSeries = Array.isArray(body.telemetrySeries) ? body.telemetrySeries.slice(0, 600) : undefined;
    const sanitizedSeries = rawSeries
      ? rawSeries.map((pt, idx) => ({
          t: typeof pt.t === 'number' ? pt.t : idx,
          leftHandKg: Number(pt.leftHandKg) || 0,
          rightHandKg: Number(pt.rightHandKg) || 0,
          leftFootKg: Number(pt.leftFootKg) || 0,
          rightFootKg: Number(pt.rightFootKg) || 0,
          totalWinchKg: Number(pt.totalWinchKg) || 0,
          heartRateBpm: Number(pt.heartRateBpm) || 0,
          emgCh1Mv: Number(pt.emgCh1Mv) || 0,
          emgCh2Mv: Number(pt.emgCh2Mv) || 0,
        }))
      : undefined;

    const sessionRecord: TrainingSessionRecord = {
      id: uid('ses'),
      bookingId: body.bookingId,
      studioId: sessionStudio.id,
      studioName: sessionStudio.name,
      isGuestStudioSession,
      clientId: client.id,
      clientName: client.name,
      trainerId: resolvedTrainer.id,
      trainerName: resolvedTrainer.name,
      programId: body.programId,
      programTitle: body.programTitle || 'Индивидуальная тренировка',
      startedAt: body.startedAt || new Date().toISOString(),
      endedAt: new Date().toISOString(),
      durationSec: typeof body.durationSec === 'number' ? body.durationSec : 1800,
      completedExercises: sanitizedExercises,
      minWinchKg: typeof body.minWinchKg === 'number' ? Number(body.minWinchKg.toFixed(1)) : undefined,
      peakWinchKg: typeof body.peakWinchKg === 'number' ? body.peakWinchKg : 0,
      avgSymmetryPct: typeof body.avgSymmetryPct === 'number' ? body.avgSymmetryPct : 0,
      minLimbLoads: body.minLimbLoads ? sanitizeLimbs(body.minLimbLoads) : undefined,
      maxLimbLoads: sanitizeLimbs(body.maxLimbLoads),
      emgStats: body.emgStats
        ? {
            ch1MinMv: Number(body.emgStats.ch1MinMv) || 0,
            ch1AvgMv: Number(body.emgStats.ch1AvgMv) || 0,
            ch1MaxMv: Number(body.emgStats.ch1MaxMv) || 0,
            ch2MinMv: Number(body.emgStats.ch2MinMv) || 0,
            ch2AvgMv: Number(body.emgStats.ch2AvgMv) || 0,
            ch2MaxMv: Number(body.emgStats.ch2MaxMv) || 0,
          }
        : undefined,
      minHrBpm: typeof body.minHrBpm === 'number' ? Math.round(body.minHrBpm) : undefined,
      avgHrBpm: typeof body.avgHrBpm === 'number' ? Math.round(body.avgHrBpm) : 0,
      maxHrBpm: typeof body.maxHrBpm === 'number' ? Math.round(body.maxHrBpm) : undefined,
      bpBefore: typeof body.bpBefore === 'string' ? body.bpBefore.trim().slice(0, 20) : '',
      bpAfter: typeof body.bpAfter === 'string' ? body.bpAfter.trim().slice(0, 20) : '',
      heightBeforeCm: body.heightBeforeCm ? Number(body.heightBeforeCm) : undefined,
      heightAfterCm: body.heightAfterCm ? Number(body.heightAfterCm) : undefined,
      weightBeforeKg: body.weightBeforeKg ? Number(body.weightBeforeKg) : undefined,
      weightAfterKg: body.weightAfterKg ? Number(body.weightAfterKg) : undefined,
      postureBeforeSummary:
        typeof body.postureBeforeSummary === 'string'
          ? body.postureBeforeSummary.trim().slice(0, 300)
          : undefined,
      postureAfterSummary:
        typeof body.postureAfterSummary === 'string'
          ? body.postureAfterSummary.trim().slice(0, 300)
          : undefined,
      telemetrySeries: sanitizedSeries,
      notes: body.notes || '',
      paymentMethod: body.paymentMethod || 'paid_card',
      amountPaidRub: typeof body.amountPaidRub === 'number' ? body.amountPaidRub : 0,
    };
    db.sessions.unshift(sessionRecord);

    client.totalSessions += 1;
    client.lastVisitDate = new Date().toISOString().slice(0, 10);

    let assignedBySession = false;
    if (body.assignTrainerAndStudio && resolvedTrainer.role === 'trainer') {
      const prevTId = client.assignedTrainerId;
      const prevTName = client.assignedTrainerName;
      const prevSId = client.studioId;
      client.assignedTrainerId = resolvedTrainer.id;
      client.assignedTrainerName = resolvedTrainer.name;
      client.studioId = sessionStudio.id;
      if (Array.isArray(client.revokedTrainerIds)) {
        client.revokedTrainerIds = client.revokedTrainerIds.filter((id) => id !== resolvedTrainer.id);
      }
      if (Array.isArray(client.guestTrainerIds)) {
        client.guestTrainerIds = client.guestTrainerIds.filter((id) => id !== resolvedTrainer.id);
      }
      const linkedUser = client.userId ? db.users.find((u) => u.id === client.userId) : undefined;
      if (linkedUser) {
        linkedUser.studioId = sessionStudio.id;
        broadcast('user:updated', stripPassword(linkedUser));
      }
      const handoverEntry: ClientHandoverRecord = {
        id: uid('hnd'),
        date: new Date().toISOString().slice(0, 16).replace('T', ' '),
        mode: 'permanent',
        fromTrainerId: prevTId,
        fromTrainerName: prevTName,
        toTrainerId: resolvedTrainer.id,
        toTrainerName: resolvedTrainer.name,
        fromStudioId: prevSId,
        toStudioId: sessionStudio.id,
        byUserId: currentUser.id,
        byUserName: currentUser.name,
        note: 'Закрепление при проведении сессии в новой студии/у нового тренера',
      };
      client.handoverHistory = [handoverEntry, ...(client.handoverHistory || [])].slice(0, 50);
      assignedBySession = true;
    } else if (resolvedTrainer.role === 'trainer' && client.assignedTrainerId !== resolvedTrainer.id) {
      const guestSet = new Set(Array.isArray(client.guestTrainerIds) ? client.guestTrainerIds : []);
      guestSet.add(resolvedTrainer.id);
      client.guestTrainerIds = Array.from(guestSet);
      if (Array.isArray(client.revokedTrainerIds)) {
        client.revokedTrainerIds = client.revokedTrainerIds.filter((id) => id !== resolvedTrainer.id);
      }
    }

    // Record pre/post height or weight dynamics into client's anthropometry history if provided
    if (
      (sessionRecord.heightBeforeCm && sessionRecord.heightBeforeCm > 100) ||
      (sessionRecord.weightBeforeKg && sessionRecord.weightBeforeKg > 20)
    ) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const latest = client.anthropometry[client.anthropometry.length - 1];
      const hBefore =
        sessionRecord.heightBeforeCm && sessionRecord.heightBeforeCm > 100
          ? Number(sessionRecord.heightBeforeCm.toFixed(1))
          : latest?.heightBeforeCm && latest.heightBeforeCm > 0
          ? latest.heightBeforeCm
          : latest?.heightCm && latest.heightCm > 0
          ? latest.heightCm
          : 0;
      const hAfter =
        sessionRecord.heightAfterCm && sessionRecord.heightAfterCm > 100
          ? Number(sessionRecord.heightAfterCm.toFixed(1))
          : undefined;
      const hDelta =
        hAfter !== undefined && hBefore > 0 ? Number((hAfter - hBefore).toFixed(1)) : undefined;
      const bpSource = (sessionRecord.bpAfter || sessionRecord.bpBefore || '').trim();
      const bpMatch = bpSource.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
      const measuredBpSys = bpMatch ? Number(bpMatch[1]) : undefined;
      const measuredBpDia = bpMatch ? Number(bpMatch[2]) : undefined;
      const scaleDev = db.equipment.find((d) => d.type === 'xiaomi_scale');
      const ageYears = new Date().getFullYear() - (client.birthYear || 1990);
      const baseWeight = sessionRecord.weightAfterKg || sessionRecord.weightBeforeKg || latest?.weightKg || 75;
      const computed = calculateMiScale2Metrics({
        rawWeightKg: baseWeight,
        heightCm: hBefore,
        ageYears,
        gender: client.gender || 'male',
        rawImpedanceOhm: latest?.impedanceOhm,
        calibration: scaleDev?.calibration,
      });

      if (latest && latest.date === todayStr && latest.phase === 'before' && hAfter !== undefined) {
        latest.heightBeforeCm = hBefore;
        latest.heightAfterCm = hAfter;
        latest.heightDeltaCm = hDelta;
        latest.heightCm = hAfter;
        latest.phase = 'paired';
        if (sessionRecord.weightAfterKg || sessionRecord.weightBeforeKg) {
          latest.weightKg = sessionRecord.weightAfterKg || sessionRecord.weightBeforeKg || latest.weightKg;
        }
        if (measuredBpSys && measuredBpDia) {
          latest.bpSys = measuredBpSys;
          latest.bpDia = measuredBpDia;
        }
      } else {
        client.anthropometry.push({
          ...computed,
          id: uid('an'),
          date: todayStr,
          phase: hAfter !== undefined ? 'paired' : 'before',
          heightCm: hAfter ?? hBefore,
          heightBeforeCm: hBefore,
          heightAfterCm: hAfter,
          heightDeltaCm: hDelta,
          bpSys: measuredBpSys ?? latest?.bpSys ?? 0,
          bpDia: measuredBpDia ?? latest?.bpDia ?? 0,
          pulseRest: sessionRecord.avgHrBpm || latest?.pulseRest || 68,
          flexibilityScore: latest?.flexibilityScore || 72,
          painIndex: latest?.painIndex ?? 2,
          calibratedScale: true,
          notes:
            hDelta !== undefined
              ? `Замер роста до/после сессии «${sessionRecord.programTitle}» (${hDelta >= 0 ? '+' : ''}${hDelta.toFixed(1)} см)`
              : `Замер параметров на сессии «${sessionRecord.programTitle}»`,
        });
      }
    }

    if (sessionRecord.notes) {
      client.notes.unshift({
        id: uid('cn'),
        date: client.lastVisitDate,
        authorName: sessionRecord.trainerName,
        text: sessionRecord.notes,
      });
    }

    if (sessionRecord.bookingId) {
      const booking = db.bookings.find((b) => b.id === sessionRecord.bookingId);
      if (booking) {
        booking.studioId = sessionRecord.studioId;
        booking.trainerId = sessionRecord.trainerId;
        booking.trainerName = sessionRecord.trainerName;
        booking.status = 'completed';
        booking.paymentStatus = sessionRecord.paymentMethod;
        booking.finalAmountRub = sessionRecord.amountPaidRub;
        broadcast('booking:updated', booking);
      }
    }

    // Deduct from subscription / certificate if used
    if ((sessionRecord.paymentMethod === 'paid_subscription' || sessionRecord.paymentMethod === 'paid_certificate') && body.subscriptionId) {
      const csub = db.clientSubscriptions.find((s) => s.id === body.subscriptionId);
      if (csub && csub.remainingSessions > 0) {
        csub.remainingSessions -= 1;
        if (csub.remainingSessions === 0) csub.status = 'used';
        broadcast('client-subscription:updated', csub);
        db.subscriptionUsages.unshift({
          id: uid('su'),
          clientSubscriptionId: csub.id,
          clientId: client.id,
          clientName: client.name,
          planName: csub.planName,
          bookingId: sessionRecord.bookingId,
          sessionId: sessionRecord.id,
          usedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          delta: -1,
          note: `Списание за сессию «${sessionRecord.programTitle}»`,
          studioId: sessionRecord.studioId,
        });
      }
    }

    // Create automatic session-completed notification
    const remainingSub = db.clientSubscriptions.find((s) => s.clientId === client.id && s.status === 'active');
    const log: NotificationLog = {
      id: uid('nlog'),
      templateId: 'tpl-session-done',
      channel: 'push',
      recipientName: client.name,
      recipientContact: client.telegram || client.email,
      clientId: client.id,
      subject: 'Отчёт по тренировке ПравИло готов',
      messagePreview: `${client.name}, сессия «${sessionRecord.programTitle}» завершена! Макс. тяга: ${sessionRecord.peakWinchKg.toFixed(1)} кг, симметрия ${sessionRecord.avgSymmetryPct}%. Осталось по абонементу: ${remainingSub ? remainingSub.remainingSessions : 0}.`,
      cabinetLink: buildServerCabinetUrl(db, client.id, req),
      status: 'delivered',
      sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    db.notificationLogs.unshift(log);

    saveDb(db);
    if (assignedBySession) {
      broadcast('client:transferred', {
        clientId: client.id,
        mode: 'permanent',
        assignedTrainerId: client.assignedTrainerId,
        assignedTrainerName: client.assignedTrainerName,
        studioId: client.studioId,
        toTrainerId: resolvedTrainer.id,
        toStudioId: sessionStudio.id,
      });
    }
    broadcast('session:completed', sessionRecord);
    broadcast('notification:push', log);
    res.json(sessionRecord);
  });

  // Notifications & Templates
  app.post('/api/notifications/templates', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const body = req.body as Partial<NotificationTemplate>;
    const tpl: NotificationTemplate = {
      id: uid('tpl'),
      name: body.name || 'Новый шаблон',
      channel: body.channel || 'telegram',
      trigger: body.trigger || 'manual',
      subject: body.subject || 'Уведомление от студии ЭТАЛОН ПРАВИЛО',
      body: body.body || '',
    };
    db.templates.unshift(tpl);
    saveDb(db);
    res.json(tpl);
  });

  app.post('/api/notifications/send', requireAuth(['owner', 'admin', 'trainer']), async (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const { clientIds, channel, subject, message, templateId } = req.body as {
      clientIds: string[];
      channel: 'email' | 'telegram' | 'whatsapp' | 'max' | 'vk' | 'push';
      subject: string;
      message: string;
      templateId?: string;
    };
    const targets = db.clients.filter((c) => clientIds.includes(c.id));
    const createdLogs: NotificationLog[] = [];
    if (!db.messengerMessages) db.messengerMessages = [];

    for (const cl of targets) {
      const nextBooking = db.bookings.find((b) => b.clientId === cl.id && b.status !== 'completed' && b.status !== 'cancelled');
      const studio = db.studios.find((s) => s.id === (nextBooking?.studioId || cl.studioId)) || db.studios[0];
      const activeSub = db.clientSubscriptions.find((s) => s.clientId === cl.id && s.status === 'active');
      const cabinetLink = buildServerCabinetUrl(db, cl.id, req);

      const rendered = message
        .replace(/\{\{client_name\}\}/g, cl.name)
        .replace(/\{\{session_date\}\}/g, nextBooking?.date || new Date().toISOString().slice(0, 10))
        .replace(/\{\{session_time\}\}/g, nextBooking?.time || '12:00')
        .replace(/\{\{trainer_name\}\}/g, nextBooking?.trainerName || 'Дмитрий Волков')
        .replace(/\{\{service_name\}\}/g, nextBooking?.serviceName || 'Индивидуальная сессия ПравИло')
        .replace(/\{\{studio_address\}\}/g, studio?.address || '')
        .replace(/\{\{amount\}\}/g, String(nextBooking?.finalAmountRub || 4200))
        .replace(/\{\{remaining_sessions\}\}/g, String(activeSub?.remainingSessions ?? 0))
        .replace(/\{\{cabinet_link\}\}/g, cabinetLink);

      const contact =
        channel === 'email'
          ? cl.email
          : channel === 'telegram'
          ? cl.telegram || cl.phone
          : channel === 'max'
          ? cl.max || cl.maxUserId || cl.phone
          : channel === 'vk'
          ? cl.vk || cl.vkUserId || cl.phone
          : cl.phone;

      const delivery = await deliverExternalNotification({
        settings: db.messagingSettings,
        channel,
        client: cl,
        subject,
        text: rendered,
      });

      const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const log: NotificationLog = {
        id: uid('nlog'),
        templateId,
        channel,
        recipientName: cl.name,
        recipientContact: contact,
        clientId: cl.id,
        subject,
        messagePreview: rendered,
        cabinetLink,
        status: delivery.deliveryStatus === 'failed' ? 'sent' : 'delivered',
        sentAt: nowStr,
      };
      db.notificationLogs.unshift(log);
      createdLogs.push(log);
      broadcast('notification:push', log);

      if (channel === 'telegram' || channel === 'whatsapp' || channel === 'max' || channel === 'vk') {
        const mmsg: MessengerMessage = {
          id: uid('mmsg'),
          clientId: cl.id,
          clientName: cl.name,
          channel,
          direction: 'outbound',
          senderName: `${currentUser.name} (Рассылка)`,
          contactHandle: contact || cl.name,
          text: rendered,
          sentAt: nowStr,
          readByAdmin: true,
          deliveryStatus: delivery.deliveryStatus,
          deliveryNote: delivery.deliveryNote,
        };
        db.messengerMessages.push(mmsg);
        broadcast('messenger:message', mmsg);
      }
    }

    saveDb(db);
    res.json({ sentCount: createdLogs.length, logs: createdLogs });
  });

  app.post('/api/notifications/birthday-check', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const { force, clientIds } = (req.body || {}) as { force?: boolean; clientIds?: string[] };
    const logs = runBirthdayPushDispatch({ force, clientIds });
    res.json({ sentCount: logs.length, logs });
  });

  app.patch('/api/notifications/settings', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const { birthdayAutomationEnabled } = req.body as { birthdayAutomationEnabled?: boolean };
    if (typeof birthdayAutomationEnabled === 'boolean') {
      db.birthdayAutomationEnabled = birthdayAutomationEnabled;
      saveDb(db);
      if (birthdayAutomationEnabled) {
        runBirthdayPushDispatch();
      }
    }
    res.json({ birthdayAutomationEnabled: db.birthdayAutomationEnabled ?? true });
  });

  // Messaging Integrations Configuration (Email SMTP, Telegram Bot, WhatsApp)
  app.get('/api/messaging/settings', requireAuth(['owner', 'admin']), (_req, res) => {
    const db = getDb();
    res.json(sanitizeMessagingSettings(db.messagingSettings));
  });

  app.patch('/api/messaging/settings', requireAuth(['owner', 'admin']), (req, res) => {
    const db = getDb();
    const current = db.messagingSettings || {
      email: { enabled: false, host: '', port: 465, secure: true, user: '', password: '', fromName: 'ЭТАЛОН ПРАВИЛО', fromEmail: '' },
      telegram: { enabled: false, botUsername: '', botToken: '', webhookSecret: '', autoConfirmBooking: true },
      whatsapp: { enabled: false, provider: 'cloud_api' as const, phoneNumberId: '', accessToken: '', webhookUrl: '', businessPhone: '' },
      max: { enabled: false, botUsername: '', botToken: '', webhookSecret: '' },
      vk: { enabled: false, groupId: '', groupName: '', accessToken: '', confirmationCode: '', secret: '' },
    };
    const body = req.body as Partial<MessagingSettings>;

    if (body.email) {
      const incomingPwd = body.email.password;
      const keepPwd = incomingPwd === '••••••••' || incomingPwd === undefined;
      current.email = {
        ...current.email,
        ...body.email,
        port: Number(body.email.port ?? current.email.port) || 465,
        password: keepPwd ? current.email.password : incomingPwd,
      };
    }
    if (body.telegram) {
      const incomingToken = body.telegram.botToken;
      const keepToken = incomingToken === '••••••••' || incomingToken === undefined;
      current.telegram = {
        ...current.telegram,
        ...body.telegram,
        botToken: keepToken ? current.telegram.botToken : incomingToken,
      };
    }
    if (body.whatsapp) {
      const incomingWa = body.whatsapp.accessToken;
      const keepWa = incomingWa === '••••••••' || incomingWa === undefined;
      current.whatsapp = {
        ...current.whatsapp,
        ...body.whatsapp,
        accessToken: keepWa ? current.whatsapp.accessToken : incomingWa,
      };
    }
    if (body.max) {
      const prevMax = current.max || { enabled: false, botUsername: '', botToken: '', webhookSecret: '' };
      const incomingMax = body.max.botToken;
      const keepMax = incomingMax === '••••••••' || incomingMax === undefined;
      current.max = {
        ...prevMax,
        ...body.max,
        botToken: keepMax ? prevMax.botToken : incomingMax,
      };
    }
    if (body.vk) {
      const prevVk = current.vk || { enabled: false, groupId: '', groupName: '', accessToken: '', confirmationCode: '', secret: '' };
      const incomingVk = body.vk.accessToken;
      const keepVk = incomingVk === '••••••••' || incomingVk === undefined;
      current.vk = {
        ...prevVk,
        ...body.vk,
        accessToken: keepVk ? prevVk.accessToken : incomingVk,
      };
    }

    db.messagingSettings = current;
    saveDb(db);
    res.json(sanitizeMessagingSettings(current));
  });

  app.post('/api/messaging/test-email', requireAuth(['owner', 'admin']), async (req, res) => {
    const db = getDb();
    const cfg = db.messagingSettings?.email;
    const { toEmail } = (req.body || {}) as { toEmail?: string };
    if (!cfg || !cfg.host || !cfg.user || !cfg.password) {
      return res.status(400).json({ error: 'Укажите SMTP хост, логин и пароль приложения, затем сохраните настройки.' });
    }
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: Number(cfg.port) || 465,
        secure: Boolean(cfg.secure),
        auth: { user: cfg.user, pass: cfg.password },
      });
      await transporter.verify();
      if (toEmail && toEmail.includes('@')) {
        await transporter.sendMail({
          from: `"${cfg.fromName || 'ЭТАЛОН ПРАВИЛО'}" <${cfg.fromEmail || cfg.user}>`,
          to: toEmail,
          subject: 'Тестовое письмо · ЭТАЛОН ПРАВИЛО',
          text: 'Подключение SMTP настроено успешно. Уведомления о записях, оплатах и отчёты тренировок будут отправляться с этого адреса.',
        });
      }
      cfg.lastVerifiedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
      cfg.lastError = undefined;
      saveDb(db);
      res.json({
        ok: true,
        message: toEmail
          ? `SMTP проверен, тестовое письмо отправлено на ${toEmail}`
          : 'Соединение с SMTP-сервером подтверждено.',
        settings: sanitizeMessagingSettings(db.messagingSettings),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка подключения SMTP';
      cfg.lastError = msg;
      saveDb(db);
      res.status(400).json({ error: `Ошибка SMTP: ${msg}` });
    }
  });

  app.post('/api/messaging/test-telegram', requireAuth(['owner', 'admin']), async (_req, res) => {
    const db = getDb();
    const tg = db.messagingSettings?.telegram;
    if (!tg || !tg.botToken) {
      return res.status(400).json({ error: 'Введите Bot Token от @BotFather и сохраните настройки Telegram.' });
    }
    try {
      const resp = await fetch(`https://api.telegram.org/bot${tg.botToken}/getMe`);
      const data = (await resp.json()) as { ok: boolean; result?: { username?: string; first_name?: string }; description?: string };
      if (!data.ok || !data.result) {
        tg.lastError = data.description || 'Неверный Bot Token';
        saveDb(db);
        return res.status(400).json({ error: `Telegram API отклонил токен: ${tg.lastError}` });
      }
      tg.botUsername = data.result.username ? `@${data.result.username}` : tg.botUsername;
      tg.lastVerifiedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
      tg.lastError = undefined;
      saveDb(db);
      res.json({
        ok: true,
        message: `Бот ${tg.botUsername} (${data.result.first_name || 'OK'}) успешно подключён.`,
        settings: sanitizeMessagingSettings(db.messagingSettings),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Сетевая ошибка';
      tg.lastError = msg;
      saveDb(db);
      res.status(400).json({ error: `Не удалось подключиться к Telegram API: ${msg}` });
    }
  });

  app.post('/api/messaging/test-max', requireAuth(['owner', 'admin']), async (_req, res) => {
    const db = getDb();
    const maxCfg = db.messagingSettings?.max;
    if (!maxCfg || !maxCfg.botToken) {
      return res.status(400).json({ error: 'Введите Bot Token MAX и сохраните настройки.' });
    }
    try {
      const resp = await fetch('https://platform-api.max.ru/me', {
        method: 'GET',
        headers: { Authorization: maxCfg.botToken },
      });
      const data = (await resp.json()) as {
        user_id?: number;
        username?: string;
        first_name?: string;
        name?: string;
        message?: string;
        code?: string;
      };
      if (!resp.ok || !data.user_id) {
        maxCfg.lastError = data.message || data.code || `HTTP ${resp.status}`;
        saveDb(db);
        return res.status(400).json({ error: `MAX API отклонил токен: ${maxCfg.lastError}` });
      }
      maxCfg.botUsername = data.username ? `@${data.username.replace(/^@/, '')}` : maxCfg.botUsername;
      maxCfg.lastVerifiedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
      maxCfg.lastError = undefined;
      saveDb(db);
      res.json({
        ok: true,
        message: `Бот MAX ${maxCfg.botUsername || data.first_name || data.name || 'OK'} успешно подключён.`,
        settings: sanitizeMessagingSettings(db.messagingSettings),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Сетевая ошибка';
      maxCfg.lastError = msg;
      saveDb(db);
      res.status(400).json({ error: `Не удалось подключиться к MAX API: ${msg}` });
    }
  });

  app.post('/api/messaging/test-vk', requireAuth(['owner', 'admin']), async (_req, res) => {
    const db = getDb();
    const vkCfg = db.messagingSettings?.vk;
    if (!vkCfg || !vkCfg.accessToken) {
      return res.status(400).json({ error: 'Введите ключ доступа сообщества VK и сохраните настройки.' });
    }
    try {
      const cleanGroupId = (vkCfg.groupId || '').trim().replace(/^(?:club|public|-)/i, '');
      const form = new URLSearchParams({
        access_token: vkCfg.accessToken,
        v: '5.199',
        ...(cleanGroupId ? { group_id: cleanGroupId } : {}),
      });
      const resp = await fetch('https://api.vk.com/method/groups.getById', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const data = (await resp.json()) as {
        response?:
          | { groups?: Array<{ id?: number; name?: string; screen_name?: string }> }
          | Array<{ id?: number; name?: string; screen_name?: string }>;
        error?: { error_msg?: string };
      };
      if (!resp.ok || data.error) {
        vkCfg.lastError = data.error?.error_msg || `HTTP ${resp.status}`;
        saveDb(db);
        return res.status(400).json({ error: `VK API отклонил ключ: ${vkCfg.lastError}` });
      }
      const groupObj = Array.isArray(data.response)
        ? data.response[0]
        : data.response?.groups?.[0];
      if (groupObj?.id) vkCfg.groupId = String(groupObj.id);
      if (groupObj?.name) vkCfg.groupName = groupObj.name;
      vkCfg.lastVerifiedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
      vkCfg.lastError = undefined;
      saveDb(db);
      res.json({
        ok: true,
        message: `Сообщество VK «${vkCfg.groupName || vkCfg.groupId || 'OK'}» успешно подключено.`,
        settings: sanitizeMessagingSettings(db.messagingSettings),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Сетевая ошибка';
      vkCfg.lastError = msg;
      saveDb(db);
      res.status(400).json({ error: `Не удалось подключиться к VK API: ${msg}` });
    }
  });

  // Admin / Trainer <-> Client Messenger Correspondence (Real-time WebSocket)
  app.post('/api/messenger/messages', requireAuth(), async (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    if (!db.messengerMessages) db.messengerMessages = [];
    const { clientId, channel, text } = req.body as {
      clientId?: string;
      channel?: MessengerChannel;
      text?: string;
    };
    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'Введите текст сообщения' });
    }

    const isGeneralChat = clientId === 'general_chat';
    if (isGeneralChat) {
      const isClientSender = currentUser.role === 'client';
      const clientProfile = isClientSender
        ? resolveClientProfileForUser(db, currentUser)
        : undefined;
      const direction: 'inbound' | 'outbound' = isClientSender ? 'inbound' : 'outbound';
      if (direction === 'outbound') {
        db.messengerMessages.forEach((m) => {
          if (m.clientId === 'general_chat' && m.direction === 'inbound') {
            m.readByAdmin = true;
          }
        });
      }
      const msg: MessengerMessage = {
        id: uid('mmsg'),
        clientId: 'general_chat',
        clientName: 'Общий чат клиентов',
        channel: 'web_chat',
        direction,
        senderName: isClientSender ? clientProfile?.name || currentUser.name : currentUser.name,
        contactHandle: 'Общий чат PWA',
        text: text.trim(),
        sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        readByAdmin: direction === 'outbound',
        deliveryStatus: 'delivered',
        deliveryNote:
          direction === 'inbound'
            ? 'Сообщение клиента в общий чат'
            : currentUser.role === 'trainer'
            ? 'Отправлено тренером в общий чат'
            : 'Отправлено в общий чат',
      };
      db.messengerMessages.push(msg);
      saveDb(db);
      broadcast('messenger:message', msg);
      return res.json(msg);
    }

    let client: ClientProfile | undefined;
    let direction: 'inbound' | 'outbound' = 'outbound';
    if (currentUser.role === 'client') {
      client = resolveClientProfileForUser(db, currentUser);
      direction = 'inbound';
    } else {
      client = db.clients.find((c) => c.id === clientId);
    }
    if (!client) {
      return res.status(404).json({ error: 'Клиент не найден' });
    }

    if (currentUser.role === 'trainer') {
      const allowed = getTrainerAssignedClientIds(db, currentUser.id, currentUser.name);
      if (!allowed.has(client.id)) {
        return res.status(403).json({ error: 'Нет доступа к чату этого клиента' });
      }
    }

    const chosenChannel: MessengerChannel =
      channel || (currentUser.role === 'trainer' ? 'web_chat' : 'telegram');
    const contactHandle =
      chosenChannel === 'telegram'
        ? client.telegram || client.phone
        : chosenChannel === 'whatsapp'
        ? client.phone
        : chosenChannel === 'max'
        ? client.max || client.maxUserId || client.phone
        : chosenChannel === 'vk'
        ? client.vk || client.vkUserId || client.phone
        : 'Кабинет PWA';

    let deliveryStatus: MessengerMessage['deliveryStatus'] = 'delivered';
    let deliveryNote =
      direction === 'inbound'
        ? 'Отправлено из кабинета клиента'
        : currentUser.role === 'trainer'
        ? 'Отправлено тренером'
        : 'Отправлено администратором';

    if (direction === 'outbound') {
      const delivery = await deliverExternalNotification({
        settings: db.messagingSettings,
        channel: chosenChannel,
        client,
        subject: 'Сообщение от студии ЭТАЛОН ПРАВИЛО',
        text: text.trim(),
      });
      deliveryStatus = delivery.deliveryStatus;
      deliveryNote = delivery.deliveryNote;

      db.messengerMessages.forEach((m) => {
        if (m.clientId === client!.id && m.direction === 'inbound') {
          m.readByAdmin = true;
        }
      });
    }

    const msg: MessengerMessage = {
      id: uid('mmsg'),
      clientId: client.id,
      clientName: client.name,
      channel: chosenChannel,
      direction,
      senderName: direction === 'inbound' ? client.name : currentUser.name,
      contactHandle,
      text: text.trim(),
      sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      readByAdmin: direction === 'outbound',
      deliveryStatus,
      deliveryNote,
    };

    db.messengerMessages.push(msg);
    saveDb(db);
    broadcast('messenger:message', msg);
    res.json(msg);
  });

  app.post('/api/messenger/mark-read', requireAuth(['owner', 'admin', 'trainer']), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const { clientId, channel } = (req.body || {}) as { clientId?: string; channel?: MessengerChannel };
    if (!db.messengerMessages) db.messengerMessages = [];
    const allowedIds =
      currentUser.role === 'trainer'
        ? getTrainerAssignedClientIds(db, currentUser.id, currentUser.name)
        : null;
    let updated = 0;
    db.messengerMessages.forEach((m) => {
      if (
        allowedIds &&
        m.clientId !== 'general_chat' &&
        !allowedIds.has(m.clientId)
      ) {
        return;
      }
      if ((!clientId || m.clientId === clientId) && (!channel || m.channel === channel) && !m.readByAdmin) {
        m.readByAdmin = true;
        updated += 1;
      }
    });
    if (updated > 0) {
      saveDb(db);
      broadcast('messenger:read', { clientId, channel });
    }
    res.json({ updated });
  });

  // Inbound Messenger Webhooks (Telegram & WhatsApp)
  app.post('/api/webhooks/telegram', (req, res) => {
    const db = getDb();
    if (!db.messengerMessages) db.messengerMessages = [];
    const update = req.body as {
      message?: {
        chat?: { id?: number | string };
        from?: { username?: string; first_name?: string; last_name?: string };
        text?: string;
      };
    };
    const msgObj = update?.message;
    if (!msgObj?.text) return res.json({ ok: true });

    const chatId = msgObj.chat?.id ? String(msgObj.chat.id) : undefined;
    const username = msgObj.from?.username ? `@${msgObj.from.username}` : '';
    let client = db.clients.find(
      (c) =>
        (chatId && c.telegramChatId === chatId) ||
        (username && c.telegram.toLowerCase() === username.toLowerCase())
    );
    if (!client) {
      const fullName = [msgObj.from?.first_name, msgObj.from?.last_name].filter(Boolean).join(' ') || username || 'Telegram Клиент';
      client = {
        id: uid('cl'),
        name: fullName,
        gender: 'male',
        phone: '',
        email: '',
        telegram: username || `tg:${chatId}`,
        telegramChatId: chatId,
        studioId: db.studios[0]?.id || 'st-tverskaya',
        birthYear: 1990,
        birthDate: '1990-05-14',
        goal: 'Обращение через Telegram',
        contraindications: 'Уточнить перед первой сессией',
        anthropometry: [],
        notes: [],
        npsScore: 95,
        totalSessions: 0,
        lastVisitDate: new Date().toISOString().slice(0, 10),
      };
      db.clients.unshift(client);
    } else if (chatId && !client.telegramChatId) {
      client.telegramChatId = chatId;
    }

    const inbound: MessengerMessage = {
      id: uid('mmsg'),
      clientId: client.id,
      clientName: client.name,
      channel: 'telegram',
      direction: 'inbound',
      senderName: client.name,
      contactHandle: client.telegram || username || `chat:${chatId}`,
      text: msgObj.text,
      sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      readByAdmin: false,
      deliveryStatus: 'delivered',
      deliveryNote: 'Входящее из Telegram Webhook',
    };
    db.messengerMessages.push(inbound);
    saveDb(db);
    broadcast('messenger:message', inbound);
    res.json({ ok: true });
  });

  app.post('/api/webhooks/whatsapp', (req, res) => {
    const db = getDb();
    if (!db.messengerMessages) db.messengerMessages = [];
    const { fromPhone, senderName, text } = (req.body || {}) as {
      fromPhone?: string;
      senderName?: string;
      text?: string;
    };
    if (!text) return res.json({ ok: true });
    const normalizedDigits = (fromPhone || '').replace(/\D/g, '').slice(-10);
    let client = normalizedDigits
      ? db.clients.find((c) => c.phone.replace(/\D/g, '').endsWith(normalizedDigits))
      : undefined;
    if (!client) {
      client = {
        id: uid('cl'),
        name: senderName || fromPhone || 'WhatsApp Клиент',
        gender: 'male',
        phone: fromPhone || '',
        email: '',
        telegram: '',
        studioId: db.studios[0]?.id || 'st-tverskaya',
        birthYear: 1990,
        birthDate: '1990-05-14',
        goal: 'Обращение через WhatsApp',
        contraindications: 'Уточнить перед первой сессией',
        anthropometry: [],
        notes: [],
        npsScore: 95,
        totalSessions: 0,
        lastVisitDate: new Date().toISOString().slice(0, 10),
      };
      db.clients.unshift(client);
    }
    const inbound: MessengerMessage = {
      id: uid('mmsg'),
      clientId: client.id,
      clientName: client.name,
      channel: 'whatsapp',
      direction: 'inbound',
      senderName: client.name,
      contactHandle: client.phone || fromPhone || 'WhatsApp',
      text,
      sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      readByAdmin: false,
      deliveryStatus: 'delivered',
      deliveryNote: 'Входящее из WhatsApp Webhook',
    };
    db.messengerMessages.push(inbound);
    saveDb(db);
    broadcast('messenger:message', inbound);
    res.json({ ok: true });
  });

  app.post('/api/webhooks/max', (req, res) => {
    const db = getDb();
    if (!db.messengerMessages) db.messengerMessages = [];
    const expectedSecret = db.messagingSettings?.max?.webhookSecret?.trim();
    if (expectedSecret) {
      const headerSecret = req.header('x-max-bot-api-secret') || '';
      if (headerSecret !== expectedSecret) {
        return res.status(403).json({ error: 'Invalid MAX webhook secret' });
      }
    }

    const payload = (req.body || {}) as {
      update_type?: string;
      message?: {
        sender?: { user_id?: number | string; name?: string; first_name?: string; last_name?: string; username?: string };
        recipient?: { chat_id?: number | string };
        body?: { text?: string };
      };
      userId?: number | string;
      chatId?: number | string;
      senderName?: string;
      username?: string;
      text?: string;
    };

    if (payload.update_type && payload.update_type !== 'message_created') {
      return res.json({ ok: true });
    }

    const text = payload.message?.body?.text || payload.text;
    if (!text) return res.json({ ok: true });

    const sender = payload.message?.sender;
    const rawUserId = sender?.user_id ?? payload.userId;
    const rawChatId = payload.message?.recipient?.chat_id ?? payload.chatId;
    const maxUserId = rawUserId !== undefined ? String(rawUserId) : undefined;
    const maxChatId = rawChatId !== undefined ? String(rawChatId) : undefined;
    const username = sender?.username || payload.username || '';
    const maxHandle = username ? `@${username.replace(/^@/, '')}` : maxUserId ? `max:${maxUserId}` : '';

    let client = db.clients.find(
      (c) =>
        (maxChatId && c.maxChatId === maxChatId) ||
        (maxUserId && c.maxUserId === maxUserId) ||
        (maxHandle && c.max?.toLowerCase() === maxHandle.toLowerCase())
    );
    if (!client) {
      const fullName =
        sender?.name ||
        [sender?.first_name, sender?.last_name].filter(Boolean).join(' ') ||
        payload.senderName ||
        maxHandle ||
        'MAX Клиент';
      client = {
        id: uid('cl'),
        name: fullName,
        gender: 'male',
        phone: '',
        email: '',
        telegram: '',
        max: maxHandle,
        maxUserId,
        maxChatId,
        studioId: db.studios[0]?.id || 'st-tverskaya',
        birthYear: 1990,
        birthDate: '1990-05-14',
        goal: 'Обращение через MAX',
        contraindications: 'Уточнить перед первой сессией',
        anthropometry: [],
        notes: [],
        npsScore: 95,
        totalSessions: 0,
        lastVisitDate: new Date().toISOString().slice(0, 10),
      };
      db.clients.unshift(client);
    } else {
      if (maxChatId && !client.maxChatId) client.maxChatId = maxChatId;
      if (maxUserId && !client.maxUserId) client.maxUserId = maxUserId;
      if (maxHandle && !client.max) client.max = maxHandle;
    }

    const inbound: MessengerMessage = {
      id: uid('mmsg'),
      clientId: client.id,
      clientName: client.name,
      channel: 'max',
      direction: 'inbound',
      senderName: client.name,
      contactHandle: client.max || maxHandle || `max:${maxUserId || maxChatId || ''}`,
      text,
      sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      readByAdmin: false,
      deliveryStatus: 'delivered',
      deliveryNote: 'Входящее из MAX Webhook',
    };
    db.messengerMessages.push(inbound);
    saveDb(db);
    broadcast('messenger:message', inbound);
    res.json({ ok: true });
  });

  app.post('/api/webhooks/vk', async (req, res) => {
    const db = getDb();
    if (!db.messengerMessages) db.messengerMessages = [];
    const vkCfg = db.messagingSettings?.vk;
    const body = (req.body || {}) as {
      type?: string;
      group_id?: number | string;
      secret?: string;
      object?: {
        message?: { from_id?: number | string; peer_id?: number | string; text?: string; out?: number };
        from_id?: number | string;
        peer_id?: number | string;
        text?: string;
        out?: number;
      };
      fromId?: number | string;
      senderName?: string;
      text?: string;
    };

    const expectedSecret = vkCfg?.secret?.trim();
    if (expectedSecret && body.secret !== expectedSecret) {
      return res.status(403).type('text/plain').send('forbidden');
    }

    if (body.type === 'confirmation') {
      return res.status(200).type('text/plain').send(vkCfg?.confirmationCode || '');
    }

    const msgObj = body.object?.message || body.object;
    const isVkMessageEvent = !body.type || body.type === 'message_new';
    if (!isVkMessageEvent) {
      return res.status(200).type('text/plain').send('ok');
    }
    if (msgObj?.out === 1) {
      return res.status(200).type('text/plain').send('ok');
    }

    const text = msgObj?.text || body.text;
    if (!text) {
      return res.status(200).type('text/plain').send('ok');
    }

    const rawFromId = msgObj?.from_id ?? msgObj?.peer_id ?? body.fromId;
    const vkUserId = rawFromId !== undefined ? String(rawFromId) : undefined;
    const vkHandle = vkUserId ? `id${vkUserId}` : '';

    let client = db.clients.find(
      (c) =>
        (vkUserId && c.vkUserId === vkUserId) ||
        (vkHandle && c.vk?.toLowerCase() === vkHandle.toLowerCase())
    );

    if (!client) {
      let resolvedName = body.senderName || '';
      if (!resolvedName && vkUserId && vkCfg?.accessToken) {
        try {
          const uForm = new URLSearchParams({
            access_token: vkCfg.accessToken,
            v: '5.199',
            user_ids: vkUserId,
          });
          const uResp = await fetch('https://api.vk.com/method/users.get', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: uForm.toString(),
          });
          const uData = (await uResp.json()) as {
            response?: Array<{ first_name?: string; last_name?: string }>;
          };
          const u = uData.response?.[0];
          if (u) {
            resolvedName = [u.first_name, u.last_name].filter(Boolean).join(' ');
          }
        } catch {
          // fallback name below
        }
      }
      client = {
        id: uid('cl'),
        name: resolvedName || (vkHandle ? `VK ${vkHandle}` : 'VK Клиент'),
        gender: 'male',
        phone: '',
        email: '',
        telegram: '',
        vk: vkHandle,
        vkUserId,
        studioId: db.studios[0]?.id || 'st-tverskaya',
        birthYear: 1990,
        birthDate: '1990-05-14',
        goal: 'Обращение через VK',
        contraindications: 'Уточнить перед первой сессией',
        anthropometry: [],
        notes: [],
        npsScore: 95,
        totalSessions: 0,
        lastVisitDate: new Date().toISOString().slice(0, 10),
      };
      db.clients.unshift(client);
    } else {
      if (vkUserId && !client.vkUserId) client.vkUserId = vkUserId;
      if (vkHandle && !client.vk) client.vk = vkHandle;
    }

    const inbound: MessengerMessage = {
      id: uid('mmsg'),
      clientId: client.id,
      clientName: client.name,
      channel: 'vk',
      direction: 'inbound',
      senderName: client.name,
      contactHandle: client.vk || vkHandle || 'VK',
      text,
      sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      readByAdmin: false,
      deliveryStatus: 'delivered',
      deliveryNote: 'Входящее из VK Callback API',
    };
    db.messengerMessages.push(inbound);
    saveDb(db);
    broadcast('messenger:message', inbound);
    res.status(200).type('text/plain').send('ok');
  });

  // Public Brand & Start Screen Config (no login required)
  app.get('/api/public/brand-about', (_req, res) => {
    const db = getDb();
    res.json(db.brandAbout || DEFAULT_BRAND_ABOUT);
  });

  app.get('/api/public/legal-agreements', (_req, res) => {
    const db = getDb();
    res.json({
      bundleVersion: db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION,
      documents: mergeLegalAgreements(db.legalDocuments),
    });
  });

  // Public Online Booking Link Endpoints (no login required for client booking link /?book=1)
  app.get('/api/public/booking-info', (req, res) => {
    const db = getDb();
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : '';
    const matchedClient = clientId ? db.clients.find((c) => c.id === clientId) : undefined;
    res.json({
      studios: db.studios
        .filter((s) => s.active)
        .map(
          ({
            id,
            name,
            city,
            address,
            phone,
            phones,
            email,
            routeHint,
            socials,
            openHours,
            weekdayOpenHours,
            weekendOpenHours,
            weekendMode,
            holidays,
            framesCount,
            description,
            photos,
          }) => ({
            id,
            name,
            city,
            address,
            phone,
            phones: normalizePhoneList(phone, phones),
            email: email || '',
            routeHint: routeHint || '',
            socials,
            openHours,
            weekdayOpenHours,
            weekendOpenHours,
            weekendMode: normalizeWeekendMode(weekendMode),
            holidays: sanitizeStudioHolidays(holidays),
            framesCount,
            description: description || '',
            photos: Array.isArray(photos) ? photos : [],
          })
        ),
      services: db.services.filter((s) => s.active),
      trainers: db.users
        .filter((u) => u.role === 'trainer' && u.active)
        .map(({ id, name, studioId, avatarInitials, trainerProfile }) => ({
          id,
          name,
          studioId,
          avatarInitials,
          trainerProfile,
        })),
      promos: db.promos
        .filter((p) => {
          if (!p.active) return false;
          const todayStr = new Date().toISOString().slice(0, 10);
          return !p.validUntil || p.validUntil >= todayStr;
        })
        .map(({ code, title, discountPercent, studioId, validUntil }) => ({
          code,
          title,
          discountPercent,
          studioId,
          validUntil,
        })),
      reviews: db.reviews || [],
      brandAbout: db.brandAbout || DEFAULT_BRAND_ABOUT,
      prefillClient: matchedClient
        ? {
            id: matchedClient.id,
            name: matchedClient.name,
            phone: matchedClient.phone,
            phones: normalizePhoneList(matchedClient.phone, matchedClient.phones),
            email: matchedClient.email,
            telegram: matchedClient.telegram,
            studioId: matchedClient.studioId,
          }
        : undefined,
    });
  });

  app.post('/api/public/bookings', async (req, res) => {
    const db = getDb();
    if (!db.messengerMessages) db.messengerMessages = [];
    const body = req.body as {
      studioId?: string;
      serviceId?: string;
      trainerId?: string;
      date?: string;
      time?: string;
      promoCode?: string;
      clientId?: string;
      clientName?: string;
      clientPhone?: string;
      clientEmail?: string;
      clientTelegram?: string;
    };

    const studio = db.studios.find((s) => s.id === body.studioId && s.active) || db.studios[0];
    const service = db.services.find((s) => s.id === body.serviceId && s.active) || db.services[0];
    const trainer =
      db.users.find((u) => u.id === body.trainerId && u.role === 'trainer') ||
      db.users.find((u) => u.role === 'trainer');
    if (!studio || !service || !trainer) {
      return res.status(400).json({ error: 'Студия, услуга или тренер недоступны для записи' });
    }
    if (!body.clientName?.trim() || !body.clientPhone?.trim()) {
      return res.status(400).json({ error: 'Укажите имя и телефон для подтверждения записи' });
    }

    const bookingDate = body.date || new Date().toISOString().slice(0, 10);
    const bookingTime = body.time || '12:00';
    if (!isTimeWithinOpenHours(bookingTime, studio, bookingDate)) {
      const daySchedule = getStudioDaySchedule(studio, bookingDate);
      if (!daySchedule.isOpen) {
        return res.status(400).json({
          error: `На ${bookingDate} приём в студии закрыт (${daySchedule.label})`,
        });
      }
      const range = getStudioHoursForDate(studio, bookingDate);
      const dayTypeLabel = daySchedule.label || (isWeekendDate(bookingDate) ? 'выходные' : 'будни');
      return res.status(400).json({
        error: `Время записи (${bookingTime}) выходит за часы приёма студии (${dayTypeLabel}: ${range.start} – ${range.end})`,
      });
    }

    const formattedBookingPhone = formatStoredPhone(body.clientPhone.trim());
    const phoneDigits = normalizeClientPhoneDigits(formattedBookingPhone || body.clientPhone);
    let client =
      (body.clientId && db.clients.find((c) => c.id === body.clientId)) ||
      (phoneDigits.length >= 7
        ? db.clients.find((c) =>
            normalizePhoneList(c.phone, c.phones).some(
              (p) => normalizeClientPhoneDigits(p) === phoneDigits
            )
          )
        : undefined);

    if (!client) {
      client = {
        id: uid('cl'),
        name: body.clientName.trim(),
        gender: 'male',
        phone: formattedBookingPhone || body.clientPhone.trim(),
        phones: formattedBookingPhone ? [formattedBookingPhone] : [body.clientPhone.trim()],
        email: body.clientEmail?.trim() || '',
        telegram: body.clientTelegram?.trim() || '',
        studioId: studio.id,
        birthYear: 1990,
        birthDate: '1990-05-14',
        goal: 'Онлайн-запись по публичной ссылке',
        contraindications: 'Уточнить перед сессией',
        anthropometry: [],
        notes: [],
        npsScore: 95,
        totalSessions: 0,
        lastVisitDate: new Date().toISOString().slice(0, 10),
      };
      db.clients.unshift(client);
    }

    let finalAmount = service.priceRub;
    let appliedPromo: string | undefined;
    if (body.promoCode?.trim()) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const promo = db.promos.find(
        (p) =>
          p.code.toUpperCase() === body.promoCode!.trim().toUpperCase() &&
          p.active &&
          (p.studioId === 'all' || p.studioId === studio.id) &&
          (!p.validUntil || p.validUntil >= todayStr)
      );
      if (promo) {
        finalAmount = Math.round(service.priceRub * (1 - promo.discountPercent / 100));
        promo.usageCount += 1;
        appliedPromo = promo.code;
      }
    }

    const booking: Booking = {
      id: uid('bk'),
      studioId: studio.id,
      clientId: client.id,
      clientName: client.name,
      trainerId: trainer.id,
      trainerName: trainer.name,
      serviceId: service.id,
      serviceName: service.name,
      priceRub: service.priceRub,
      date: bookingDate,
      time: bookingTime,
      durationMin: service.durationMin,
      status: 'pending',
      paymentStatus: 'unpaid',
      promoCode: appliedPromo,
      finalAmountRub: finalAmount,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    db.bookings.unshift(booking);

    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const confirmText = `Новая онлайн-запись: ${client.name}, ${bookingDate} в ${bookingTime} (${service.name}, студия ${studio.name}, тренер ${trainer.name}, к оплате ${finalAmount} ₽).`;
    const confirmChannel: 'telegram' | 'email' | 'push' = client.telegram
      ? 'telegram'
      : client.email
      ? 'email'
      : 'push';
    const clientCabinetUrl = buildServerCabinetUrl(db, client.id, req);
    const delivery = await deliverExternalNotification({
      settings: db.messagingSettings,
      channel: confirmChannel,
      client,
      subject: 'Подтверждение онлайн-записи · ЭТАЛОН ПРАВИЛО',
      text: `${client.name}, ваша заявка на ${bookingDate} в ${bookingTime} (${studio.address}, тренер ${trainer.name}) принята! Кабинет: ${clientCabinetUrl}`,
    });

    const log: NotificationLog = {
      id: uid('nlog'),
      channel: confirmChannel,
      recipientName: client.name,
      recipientContact: client.telegram || client.email || client.phone,
      clientId: client.id,
      subject: 'Онлайн-запись по ссылке',
      messagePreview: confirmText,
      cabinetLink: clientCabinetUrl,
      status: delivery.deliveryStatus === 'failed' ? 'sent' : 'delivered',
      sentAt: nowStr,
    };
    db.notificationLogs.unshift(log);

    const mmsg: MessengerMessage = {
      id: uid('mmsg'),
      clientId: client.id,
      clientName: client.name,
      channel: confirmChannel === 'telegram' ? 'telegram' : 'web_chat',
      direction: 'inbound',
      senderName: client.name,
      contactHandle: client.telegram || client.phone,
      text: `Запись по онлайн-ссылке на ${bookingDate} в ${bookingTime} (${service.name})`,
      sentAt: nowStr,
      readByAdmin: false,
      deliveryStatus: 'delivered',
      deliveryNote: 'Автособытие из формы онлайн-записи',
    };
    db.messengerMessages.push(mmsg);

    saveDb(db);
    broadcast('booking:created', booking);
    broadcast('notification:push', log);
    broadcast('messenger:message', mmsg);

    res.json({
      booking,
      clientId: client.id,
      studioAddress: studio.address,
      cabinetLink: clientCabinetUrl,
    });
  });

  // System Updates, Backups & Domain Tunnel Settings (Owner only)
  const readPkgVersion = (): string => {
    try {
      const pkgRaw = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8');
      const pkg = JSON.parse(pkgRaw) as { version?: string };
      return pkg.version || '1.2.0';
    } catch {
      return '1.2.0';
    }
  };

  const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]{1,60}\/[A-Za-z0-9_.-]{1,100}$/;
  const GITHUB_BRANCH_RE = /^[A-Za-z0-9._/-]{1,80}$/;
  const ALLOWED_GITHUB_HOSTS = new Set([
    'api.github.com',
    'github.com',
    'codeload.github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
  ]);

  const validateGithubRepo = (raw: unknown): string => {
    const val = String(raw || '').trim();
    if (!val) return '';
    // Allow pasting full https://github.com/owner/repo(.git) URL and normalize cleanly
    const urlMatch = /^https?:\/\/github\.com\/([A-Za-z0-9_.-]{1,60}\/[A-Za-z0-9_.-]{1,100}?)(?:\.git|\/)?$/i.exec(val);
    const normalized = (urlMatch ? urlMatch[1] : val).replace(/\.git$/i, '');
    if (!GITHUB_REPO_RE.test(normalized) || normalized.includes('..')) {
      throw new Error('Укажите GitHub-репозиторий строго в формате owner/repo');
    }
    return normalized;
  };

  const validateGithubBranch = (raw: unknown): string => {
    const val = String(raw || '').trim() || 'main';
    if (
      !GITHUB_BRANCH_RE.test(val) ||
      val.startsWith('-') ||
      val.startsWith('/') ||
      val.endsWith('/') ||
      val.includes('..') ||
      val.includes('//')
    ) {
      throw new Error('Некорректное имя ветки GitHub');
    }
    return val;
  };

  const detectOriginGithubRepo = async (): Promise<string> => {
    try {
      if (!fs.existsSync(path.resolve(process.cwd(), '.git'))) return '';
      const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin']);
      const raw = stdout.trim();
      const httpsMatch = /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(raw);
      if (httpsMatch && GITHUB_REPO_RE.test(httpsMatch[1])) return httpsMatch[1];
      const sshMatch = /^git@github\.com:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(raw);
      if (sshMatch && GITHUB_REPO_RE.test(sshMatch[1])) return sshMatch[1];
    } catch {
      // ignore missing git remote
    }
    return '';
  };

  const githubHttpsRequest = (
    rawUrl: string,
    opts: { accept?: string; timeoutMs?: number; hops?: number } = {}
  ): Promise<{ statusCode: number; body: Buffer }> =>
    new Promise((resolve, reject) => {
      const hops = opts.hops || 0;
      if (hops > 5) return reject(new Error('Превышен лимит перенаправлений GitHub'));
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return reject(new Error('Некорректный URL GitHub'));
      }
      if (parsed.protocol !== 'https:' || !ALLOWED_GITHUB_HOSTS.has(parsed.hostname)) {
        return reject(new Error('Запрос разрешён только к официальным доменам GitHub HTTPS'));
      }
      const headers: Record<string, string> = {
        'User-Agent': `EtalonPraviloStudio/${readPkgVersion()}`,
      };
      if (opts.accept) headers.Accept = opts.accept;
      const ghToken = (process.env.GITHUB_TOKEN || '').trim();
      if (
        ghToken &&
        (parsed.hostname === 'api.github.com' ||
          parsed.hostname === 'codeload.github.com' ||
          parsed.hostname === 'github.com')
      ) {
        headers.Authorization = `Bearer ${ghToken}`;
      }

      const req = https.get(
        parsed.toString(),
        { headers, timeout: opts.timeoutMs || 12000 },
        (res) => {
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            return githubHttpsRequest(res.headers.location, { ...opts, hops: hops + 1 }).then(
              resolve,
              reject
            );
          }
          const chunks: Buffer[] = [];
          let totalBytes = 0;
          const MAX_BYTES = 120 * 1024 * 1024; // 120MB safety cap
          res.on('data', (chunk: Buffer) => {
            totalBytes += chunk.length;
            if (totalBytes > MAX_BYTES) {
              req.destroy(new Error('Превышен допустимый размер архива обновления'));
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            resolve({
              statusCode: res.statusCode || 0,
              body: Buffer.concat(chunks),
            });
          });
        }
      );
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('Таймаут соединения с GitHub')));
    });

  const fetchGithubJson = async <T>(apiPath: string): Promise<{ ok: boolean; status: number; data: T | null }> => {
    const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
    const res = await githubHttpsRequest(`https://api.github.com${cleanPath}`, {
      accept: 'application/vnd.github+json',
      timeoutMs: 10000,
    });
    if (res.statusCode < 200 || res.statusCode >= 300) {
      return { ok: false, status: res.statusCode, data: null };
    }
    try {
      return { ok: true, status: res.statusCode, data: JSON.parse(res.body.toString('utf-8')) as T };
    } catch {
      return { ok: false, status: res.statusCode, data: null };
    }
  };

  const listLocalDesktopInstallers = () => {
    const releaseDir = path.resolve(process.cwd(), 'release-desktop');
    if (!fs.existsSync(releaseDir)) return [];
    const results: Array<{
      fileName: string;
      platform: 'mac-arm64' | 'win-x64';
      ext: 'dmg' | 'exe';
      sizeBytes: number;
      downloadUrl: string;
    }> = [];
    try {
      for (const entry of fs.readdirSync(releaseDir)) {
        const full = path.resolve(releaseDir, entry);
        if (!full.startsWith(releaseDir + path.sep)) continue;
        const stat = fs.statSync(full);
        if (!stat.isFile()) continue;
        if (/\.dmg$/i.test(entry)) {
          results.push({
            fileName: entry,
            platform: 'mac-arm64',
            ext: 'dmg',
            sizeBytes: stat.size,
            downloadUrl: `/api/system/download-installer/${encodeURIComponent(entry)}`,
          });
        } else if (/\.exe$/i.test(entry)) {
          results.push({
            fileName: entry,
            platform: 'win-x64',
            ext: 'exe',
            sizeBytes: stat.size,
            downloadUrl: `/api/system/download-installer/${encodeURIComponent(entry)}`,
          });
        }
      }
    } catch {
      // ignore unreadable release-desktop
    }
    return results;
  };

  const createAutomaticDbBackup = (db: StudioDatabase): string => {
    saveDb(db);
    const dataDir = process.env.STUDIO_DATA_DIR
      ? path.resolve(process.env.STUDIO_DATA_DIR)
      : path.resolve(process.cwd(), 'data');
    const backupsDir = path.resolve(dataDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const backupName = `studio-db-before-update-${stamp}.json`;
    const backupPath = path.resolve(backupsDir, backupName);
    if (!backupPath.startsWith(backupsDir + path.sep)) {
      throw new Error('Некорректный путь резервной копии');
    }
    fs.writeFileSync(backupPath, JSON.stringify(db, null, 2), 'utf-8');
    return backupName;
  };

  const copyUpdateTreeSafely = (srcRoot: string, destRoot: string) => {
    const resolvedSrcRoot = path.resolve(srcRoot);
    const resolvedDestRoot = path.resolve(destRoot);
    const SKIP_TOP_LEVEL = new Set([
      '.git',
      '.env',
      '.env.local',
      'data',
      'node_modules',
      'release-desktop',
      'dist',
    ]);
    const walk = (rel: string) => {
      const srcCurrent = rel ? path.resolve(resolvedSrcRoot, rel) : resolvedSrcRoot;
      if (srcCurrent !== resolvedSrcRoot && !srcCurrent.startsWith(resolvedSrcRoot + path.sep)) {
        return;
      }
      for (const entry of fs.readdirSync(srcCurrent, { withFileTypes: true })) {
        const entryRel = rel ? path.join(rel, entry.name) : entry.name;
        const topSeg = entryRel.split(path.sep)[0];
        if (SKIP_TOP_LEVEL.has(topSeg) || entry.name === '.DS_Store') continue;
        const srcPath = path.resolve(resolvedSrcRoot, entryRel);
        const destPath = path.resolve(resolvedDestRoot, entryRel);
        if (!srcPath.startsWith(resolvedSrcRoot + path.sep)) continue;
        if (!destPath.startsWith(resolvedDestRoot + path.sep)) continue;
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          fs.mkdirSync(destPath, { recursive: true });
          walk(entryRel);
        } else if (entry.isFile()) {
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.copyFileSync(srcPath, destPath);
        }
      }
    };
    walk('');
  };

  app.get('/api/system/info', requireAuth(['owner']), async (_req, res) => {
    const db = getDb();
    const hasGit = fs.existsSync(path.resolve(process.cwd(), '.git'));
    let commitHash = db.systemSettings?.lastUpdatedCommit || 'release-bundle';
    if (hasGit) {
      try {
        const { stdout } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD']);
        commitHash = stdout.trim() || commitHash;
      } catch {
        // ignore git error
      }
    }
    const detectedRepo = db.systemSettings?.githubRepo || (await detectOriginGithubRepo());
    const systemSettings: SystemSecuritySettings = {
      requireEmailVerificationOnLogin: false,
      domainUrl: '',
      tunnelMode: 'cloudflare',
      autoCheckUpdates: true,
      releaseChannel: 'stable',
      githubBranch: 'main',
      ...db.systemSettings,
      githubRepo: detectedRepo,
    };
    res.json({
      appName: 'ЭТАЛОН ПРАВИЛО',
      version: readPkgVersion(),
      commitHash,
      hasGit,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      uptimeSec: Math.round(process.uptime()),
      port: PORT,
      localInstallers: listLocalDesktopInstallers(),
      systemSettings,
    });
  });

  app.get('/api/system/download-installer/:fileName', requireAuth(['owner']), (req, res) => {
    const baseName = path.basename(String(req.params.fileName || ''));
    if (!baseName || !/\.(dmg|exe|zip)$/i.test(baseName)) {
      return res.status(400).json({ error: 'Недопустимый файл установщика' });
    }
    const releaseDir = path.resolve(process.cwd(), 'release-desktop');
    const targetPath = path.resolve(releaseDir, baseName);
    if (!targetPath.startsWith(releaseDir + path.sep) || !fs.existsSync(targetPath)) {
      return res.status(404).json({ error: 'Файл установщика не найден на сервере' });
    }
    res.download(targetPath, baseName);
  });

  app.patch('/api/system/settings', requireAuth(['owner']), (req, res) => {
    const db = getDb();
    const current: SystemSecuritySettings = {
      requireEmailVerificationOnLogin: false,
      domainUrl: '',
      tunnelMode: 'cloudflare',
      autoCheckUpdates: true,
      releaseChannel: 'stable',
      githubRepo: '',
      githubBranch: 'main',
      ...db.systemSettings,
    };
    const body = req.body as Partial<SystemSecuritySettings>;
    if (typeof body.requireEmailVerificationOnLogin === 'boolean') {
      current.requireEmailVerificationOnLogin = body.requireEmailVerificationOnLogin;
    }
    if (typeof body.domainUrl === 'string') {
      const normalized = body.domainUrl.trim() ? normalizeDomainOrigin(body.domainUrl) : '';
      current.domainUrl = normalized;
      current.publicDomainUrl = normalized;
    }
    if (
      body.tunnelMode === 'cloudflare' ||
      body.tunnelMode === 'nginx' ||
      body.tunnelMode === 'caddy' ||
      body.tunnelMode === 'local'
    ) {
      current.tunnelMode = body.tunnelMode;
    }
    if (typeof body.autoCheckUpdates === 'boolean') {
      current.autoCheckUpdates = body.autoCheckUpdates;
    }
    if (body.releaseChannel === 'stable' || body.releaseChannel === 'beta') {
      current.releaseChannel = body.releaseChannel;
    }
    try {
      if (typeof body.githubRepo === 'string') {
        current.githubRepo = validateGithubRepo(body.githubRepo);
      }
      if (typeof body.githubBranch === 'string') {
        current.githubBranch = validateGithubBranch(body.githubBranch);
      }
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Некорректные параметры GitHub',
      });
    }
    db.systemSettings = current;
    saveDb(db);
    broadcast('system:domain-updated', { publicDomainUrl: current.domainUrl || '' });
    res.json(current);
  });

  app.get('/api/system/backup', requireAuth(['owner']), (_req, res) => {
    const db = getDb();
    saveDb(db);
    const dateSlug = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="etalon-pravilo-backup-${dateSlug}.json"`
    );
    res.send(JSON.stringify(db, null, 2));
  });

  app.post('/api/system/check-updates', requireAuth(['owner']), async (req, res) => {
    const db = getDb();
    const version = readPkgVersion();
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const currentSettings: SystemSecuritySettings = {
      requireEmailVerificationOnLogin: false,
      domainUrl: '',
      tunnelMode: 'cloudflare',
      autoCheckUpdates: true,
      releaseChannel: 'stable',
      githubBranch: 'main',
      ...db.systemSettings,
    };

    let repo = '';
    let branch = 'main';
    try {
      repo = validateGithubRepo(
        (req.body as { githubRepo?: string })?.githubRepo ??
          currentSettings.githubRepo ??
          (await detectOriginGithubRepo())
      );
      branch = validateGithubBranch(
        (req.body as { githubBranch?: string })?.githubBranch ?? currentSettings.githubBranch ?? 'main'
      );
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Некорректный репозиторий или ветка GitHub',
      });
    }

    currentSettings.githubRepo = repo;
    currentSettings.githubBranch = branch;
    currentSettings.lastUpdateCheckAt = nowStr;

    const hasGit = fs.existsSync(path.resolve(process.cwd(), '.git'));
    let currentCommit = currentSettings.lastUpdatedCommit || (hasGit ? 'local' : 'standalone');
    let gitCommitsBehind = 0;

    if (hasGit) {
      try {
        const { stdout: hashOut } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD']);
        currentCommit = hashOut.trim() || currentCommit;
        await execFileAsync('git', ['fetch', '--quiet'], { timeout: 10000 }).catch(() => undefined);
        try {
          const { stdout: countOut } = await execFileAsync('git', ['rev-list', '--count', 'HEAD..@{u}']);
          gitCommitsBehind = Number(countOut.trim()) || 0;
        } catch {
          gitCommitsBehind = 0;
        }
      } catch {
        // ignore local git error and continue with GitHub API
      }
    }

    let remoteCommit = '';
    let remoteCommitMsg = '';
    let remoteCommitDate = '';
    let githubUpdateAvailable = false;
    let latestReleaseTag = '';
    let latestReleaseUrl = '';
    let latestDmgUrl = '';
    let latestExeUrl = '';
    let latestDmgName = '';
    let latestExeName = '';
    let githubApiError = '';

    if (repo) {
      try {
        const commitResp = await fetchGithubJson<{
          sha?: string;
          commit?: { message?: string; author?: { date?: string } };
        }>(`/repos/${repo}/commits/${encodeURIComponent(branch)}`);

        if (commitResp.ok && commitResp.data?.sha) {
          remoteCommit = commitResp.data.sha.slice(0, 7);
          remoteCommitMsg = String(commitResp.data.commit?.message || '').split('\n')[0].slice(0, 140);
          remoteCommitDate = String(commitResp.data.commit?.author?.date || '').slice(0, 16).replace('T', ' ');
          if (currentCommit && currentCommit !== 'standalone' && currentCommit !== 'local') {
            githubUpdateAvailable = remoteCommit.toLowerCase() !== currentCommit.toLowerCase();
          } else {
            // Non-git initial bundle: allow syncing directly from GitHub branch
            githubUpdateAvailable = true;
          }
        } else if (commitResp.status === 404) {
          githubApiError = `Репозиторий ${repo} (ветка ${branch}) не найден на GitHub или является приватным (укажите GITHUB_TOKEN на сервере).`;
        } else if (commitResp.status > 0) {
          githubApiError = `GitHub API вернул HTTP ${commitResp.status}.`;
        }

        const releaseResp = await fetchGithubJson<{
          tag_name?: string;
          html_url?: string;
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        }>(`/repos/${repo}/releases/latest`);

        if (releaseResp.ok && releaseResp.data) {
          latestReleaseTag = String(releaseResp.data.tag_name || '').trim();
          latestReleaseUrl = String(releaseResp.data.html_url || '').trim();
          const assets = Array.isArray(releaseResp.data.assets) ? releaseResp.data.assets : [];
          const dmgAsset =
            assets.find((a) => /\.dmg$/i.test(a.name || '') && /arm64|mac/i.test(a.name || '')) ||
            assets.find((a) => /\.dmg$/i.test(a.name || ''));
          const exeAsset =
            assets.find((a) => /\.exe$/i.test(a.name || '') && !/portable/i.test(a.name || '')) ||
            assets.find((a) => /\.exe$/i.test(a.name || ''));
          latestDmgUrl = dmgAsset?.browser_download_url || '';
          latestDmgName = dmgAsset?.name || '';
          latestExeUrl = exeAsset?.browser_download_url || '';
          latestExeName = exeAsset?.name || '';
        }
      } catch (err) {
        githubApiError = err instanceof Error ? err.message : 'Ошибка соединения с GitHub';
      }
    }

    currentSettings.latestReleaseTag = latestReleaseTag || currentSettings.latestReleaseTag;
    currentSettings.latestReleaseUrl = latestReleaseUrl || currentSettings.latestReleaseUrl;
    currentSettings.latestDmgUrl = latestDmgUrl || currentSettings.latestDmgUrl;
    currentSettings.latestExeUrl = latestExeUrl || currentSettings.latestExeUrl;
    db.systemSettings = currentSettings;
    saveDb(db);

    const updateAvailable = gitCommitsBehind > 0 || githubUpdateAvailable;
    let message = `Установлена актуальная версия ${version} (${currentCommit}).`;
    if (githubApiError && !hasGit) {
      message = githubApiError;
    } else if (!repo && !hasGit) {
      message =
        'Укажите репозиторий GitHub (owner/repo) и сохраните настройки сервера, чтобы проверять и устанавливать обновления прямо с GitHub.';
    } else if (updateAvailable) {
      const details = [
        gitCommitsBehind > 0 ? `новых коммитов: ${gitCommitsBehind}` : '',
        remoteCommit ? `GitHub ${branch}: ${remoteCommit}` : '',
        remoteCommitMsg ? `«${remoteCommitMsg}»` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      message = `Доступно обновление с GitHub (${details}). Перед установкой автоматически сохранится резервная копия базы data/backups/.`;
    } else if (remoteCommit) {
      message = `Версия ${version} (${currentCommit}) синхронизирована с GitHub (${repo}@${branch}).`;
    }

    res.json({
      currentVersion: version,
      currentCommit,
      remoteCommit,
      remoteCommitMsg,
      remoteCommitDate,
      updateAvailable,
      commitsBehind: gitCommitsBehind,
      checkedAt: nowStr,
      hasGit,
      githubRepo: repo,
      githubBranch: branch,
      latestReleaseTag,
      latestReleaseUrl,
      latestDmgUrl,
      latestDmgName,
      latestExeUrl,
      latestExeName,
      localInstallers: listLocalDesktopInstallers(),
      message,
    });
  });

  app.post('/api/system/apply-update', requireAuth(['owner']), async (req, res) => {
    const db = getDb();
    let backupFile = '';
    try {
      backupFile = createAutomaticDbBackup(db);
    } catch (err) {
      return res.status(500).json({
        error: `Не удалось создать резервную копию базы перед обновлением: ${err instanceof Error ? err.message : 'ошибка ФС'}`,
      });
    }

    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const currentSettings: SystemSecuritySettings = {
      requireEmailVerificationOnLogin: false,
      domainUrl: '',
      tunnelMode: 'cloudflare',
      autoCheckUpdates: true,
      releaseChannel: 'stable',
      githubBranch: 'main',
      ...db.systemSettings,
    };

    let repo = '';
    let branch = 'main';
    try {
      repo = validateGithubRepo(
        (req.body as { githubRepo?: string })?.githubRepo ??
          currentSettings.githubRepo ??
          (await detectOriginGithubRepo())
      );
      branch = validateGithubBranch(
        (req.body as { githubBranch?: string })?.githubBranch ?? currentSettings.githubBranch ?? 'main'
      );
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Некорректные параметры GitHub',
      });
    }

    const hasGit = fs.existsSync(path.resolve(process.cwd(), '.git'));
    if (hasGit) {
      try {
        const pullArgs = repo
          ? ['pull', '--ff-only', `https://github.com/${repo}.git`, branch]
          : ['pull', '--ff-only'];
        const { stdout: pullOut } = await execFileAsync('git', pullArgs, { timeout: 45000 });
        const { stdout: headOut } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD']).catch(() => ({
          stdout: '',
        }));
        const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
        const { stdout: buildOut } = await execFileAsync(npmCmd, ['run', 'build'], { timeout: 120000 });

        currentSettings.lastUpdatedAt = nowStr;
        if (headOut.trim()) currentSettings.lastUpdatedCommit = headOut.trim();
        if (repo) currentSettings.githubRepo = repo;
        currentSettings.githubBranch = branch;
        db.systemSettings = currentSettings;
        saveDb(db);

        return res.json({
          ok: true,
          mode: 'git',
          newCommit: headOut.trim() || undefined,
          backupFile,
          updatedAt: nowStr,
          message: `Код обновлён с GitHub (${branch}) и пересобран. Резервная копия БД: ${backupFile}. Перезапустите сервер (systemctl restart pravilo-studio или перезапуск приложения), чтобы применить изменения.`,
          log: `${pullOut}\n${buildOut}`.slice(0, 1500),
        });
      } catch (err) {
        return res.status(500).json({
          error: `Ошибка обновления через Git: ${err instanceof Error ? err.message : 'ошибка команды'}`,
        });
      }
    }

    if (!repo) {
      return res.status(400).json({
        error: 'Укажите GitHub-репозиторий (owner/repo) в настройках сервера, чтобы устанавливать обновления напрямую с GitHub.',
      });
    }

    let tmpStageDir = '';
    try {
      const pkgBefore = fs.existsSync(path.resolve(process.cwd(), 'package.json'))
        ? fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8')
        : '';

      const commitResp = await fetchGithubJson<{ sha?: string }>(
        `/repos/${repo}/commits/${encodeURIComponent(branch)}`
      );
      const latestSha = commitResp.ok && commitResp.data?.sha ? commitResp.data.sha.slice(0, 7) : '';

      const archiveRes = await githubHttpsRequest(
        `https://codeload.github.com/${repo}/tar.gz/refs/heads/${encodeURIComponent(branch)}`,
        { timeoutMs: 60000 }
      );
      if (archiveRes.statusCode < 200 || archiveRes.statusCode >= 300) {
        return res.status(502).json({
          error: `Не удалось скачать архив обновления с GitHub (HTTP ${archiveRes.statusCode}). Проверьте имя репозитория, ветку и доступ.`,
        });
      }

      tmpStageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pravilo-gh-update-'));
      const tarPath = path.resolve(tmpStageDir, 'update.tar.gz');
      const extractDir = path.resolve(tmpStageDir, 'extracted');
      fs.mkdirSync(extractDir, { recursive: true });
      fs.writeFileSync(tarPath, archiveRes.body);

      await execFileAsync('tar', ['-xzf', tarPath, '-C', extractDir], { timeout: 45000 });
      const topDirs = fs
        .readdirSync(extractDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
      if (topDirs.length !== 1) {
        throw new Error('Неожиданная структура архива GitHub');
      }
      const unpackedRoot = path.resolve(extractDir, topDirs[0]);
      copyUpdateTreeSafely(unpackedRoot, process.cwd());

      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const pkgAfter = fs.existsSync(path.resolve(process.cwd(), 'package.json'))
        ? fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8')
        : '';
      if (pkgBefore !== pkgAfter) {
        await execFileAsync(npmCmd, ['install', '--omit=dev'], { timeout: 120000 }).catch(() => undefined);
      }
      await execFileAsync(npmCmd, ['run', 'build'], { timeout: 120000 });

      currentSettings.githubRepo = repo;
      currentSettings.githubBranch = branch;
      currentSettings.lastUpdatedAt = nowStr;
      if (latestSha) currentSettings.lastUpdatedCommit = latestSha;
      db.systemSettings = currentSettings;
      saveDb(db);

      return res.json({
        ok: true,
        mode: 'github_archive',
        newCommit: latestSha || undefined,
        backupFile,
        updatedAt: nowStr,
        message: `Обновление с GitHub (${repo}@${branch}${latestSha ? ` · ${latestSha}` : ''}) установлено и пересобрано. Резервная копия БД сохранена (${backupFile}). Перезапустите сервер, чтобы активировать обновлённую версию.`,
      });
    } catch (err) {
      return res.status(500).json({
        error: `Не удалось установить обновление с GitHub: ${err instanceof Error ? err.message : 'ошибка обновления'}`,
      });
    } finally {
      if (tmpStageDir) {
        try {
          fs.rmSync(tmpStageDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup failure
        }
      }
    }
  });

  // Legal Agreements Documents Management (Owner Edit + Reset)
  app.get('/api/legal/documents', requireAuth(), (_req, res) => {
    const db = getDb();
    res.json({
      bundleVersion: db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION,
      documents: mergeLegalAgreements(db.legalDocuments),
    });
  });

  app.put('/api/legal/documents', requireAuth(['owner']), (req, res) => {
    const { documents, bumpBundleVersion } = (req.body || {}) as {
      documents?: unknown;
      bumpBundleVersion?: unknown;
    };
    const check = sanitizeLegalDocumentsInput(documents);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const db = getDb();
    db.legalDocuments = check.documents;
    if (bumpBundleVersion === true) {
      db.legalBundleVersion = incrementLegalBundleVersion(
        db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION
      );
    } else if (!db.legalBundleVersion) {
      db.legalBundleVersion = CURRENT_LEGAL_BUNDLE_VERSION;
    }
    saveDb(db);
    const merged = mergeLegalAgreements(db.legalDocuments);
    const bundleVersion = db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION;
    broadcast('legal-docs:updated', { documents: merged, bundleVersion });
    res.json({ ok: true, documents: merged, bundleVersion });
  });

  app.post('/api/legal/documents/reset', requireAuth(['owner']), (req, res) => {
    const { docId } = (req.body || {}) as { docId?: unknown };
    const db = getDb();
    if (typeof docId === 'string' && docId.trim()) {
      const targetId = docId.trim();
      const defaultDoc = LEGAL_AGREEMENTS.find((d) => d.id === targetId);
      if (!defaultDoc) {
        return res.status(404).json({ error: 'Стандартный шаблон для данного документа не найден.' });
      }
      const current = mergeLegalAgreements(db.legalDocuments);
      db.legalDocuments = current.map((d) =>
        d.id === targetId
          ? {
              ...defaultDoc,
              requiredFor: [...defaultDoc.requiredFor],
              sections: defaultDoc.sections.map((s) => ({
                heading: s.heading,
                paragraphs: [...s.paragraphs],
              })),
            }
          : d
      );
    } else {
      db.legalDocuments = undefined;
    }
    saveDb(db);
    const merged = mergeLegalAgreements(db.legalDocuments);
    const bundleVersion = db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION;
    broadcast('legal-docs:updated', { documents: merged, bundleVersion });
    res.json({ ok: true, documents: merged, bundleVersion });
  });

  // Legal Agreements Acceptance & Owner Confirmations
  app.get('/api/legal/confirmations', requireAuth(), (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const db = getDb();
    const list = db.legalAcceptances || [];
    res.json({
      confirmations:
        currentUser.role === 'owner'
          ? list
          : list.filter((r) => r.userId === currentUser.id),
    });
  });

  app.post('/api/legal/accept', requireAuth(), async (req, res) => {
    const currentUser = (req as express.Request & { currentUser: UserAccount }).currentUser;
    const { acceptedIds, confirmRead, appFlavor } = (req.body || {}) as {
      acceptedIds?: unknown;
      confirmRead?: unknown;
      appFlavor?: unknown;
    };

    if (confirmRead !== true) {
      return res.status(400).json({
        error: 'Необходимо отметить подтверждение полного прочтения юридических соглашений.',
      });
    }

    const db = getDb();
    const activeBundleVersion = db.legalBundleVersion || CURRENT_LEGAL_BUNDLE_VERSION;
    const requiredDocs = getLegalAgreementsForRole(currentUser.role, db.legalDocuments);
    const receivedIds = Array.isArray(acceptedIds)
      ? acceptedIds.filter((id): id is string => typeof id === 'string')
      : [];
    const receivedSet = new Set(receivedIds);
    const missing = requiredDocs.filter((d) => !receivedSet.has(d.id));
    if (missing.length > 0) {
      return res.status(400).json({
        error: `Необходимо принять все обязательные соглашения (осталось: ${missing.length}).`,
      });
    }

    const user = db.users.find((u) => u.id === currentUser.id);
    if (!user) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }

    const nowDisplay = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const validFlavor: LegalAcceptanceRecord['appFlavor'] =
      appFlavor === 'admin' || appFlavor === 'trainer' || appFlavor === 'client'
        ? appFlavor
        : 'web';
    const studioName = user.studioId
      ? db.studios.find((s) => s.id === user.studioId)?.name
      : 'Вся сеть';

    user.legalAcceptedAt = nowDisplay;
    user.legalAgreementsVersion = activeBundleVersion;

    const record: LegalAcceptanceRecord = {
      id: uid('legal'),
      userId: user.id,
      userName: user.name,
      userLogin: user.login,
      userRole: user.role,
      studioId: user.studioId,
      studioName,
      appFlavor: validFlavor,
      agreementsVersion: activeBundleVersion,
      acceptedItems: requiredDocs.map((doc) => ({
        agreementId: doc.id,
        title: doc.shortTitle,
        version: doc.version,
        acceptedAt: nowDisplay,
      })),
      acceptedAt: nowDisplay,
      readConfirmedAt: nowDisplay,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
      ownerNotifiedAt: nowDisplay,
      ownerNotificationStatus: 'sent',
      ownerEmailDispatched: false,
    };

    if (!Array.isArray(db.legalAcceptances)) {
      db.legalAcceptances = [];
    }
    db.legalAcceptances.unshift(record);

    const roleRu =
      user.role === 'admin'
        ? 'Администратор'
        : user.role === 'trainer'
        ? 'Тренер'
        : user.role === 'client'
        ? 'Клиент'
        : 'Владелец';
    const flavorRu =
      validFlavor === 'admin'
        ? 'Android-приложение Администратора'
        : validFlavor === 'trainer'
        ? 'Android-приложение Тренера'
        : validFlavor === 'client'
        ? 'Android-приложение Клиента'
        : 'Веб-приложение';

    const owners = db.users.filter((u) => u.role === 'owner' && u.active);
    const primaryOwner = owners[0];

    const ownerPushLog: NotificationLog = {
      id: uid('nlog'),
      templateId: 'legal-consent-confirmation',
      channel: 'push',
      recipientName: primaryOwner?.name || 'Владелец сети',
      recipientContact: primaryOwner?.email || primaryOwner?.phone || 'Владелец',
      subject: `Подтверждение юридических соглашений · ${roleRu}: ${user.name}`,
      messagePreview: `${roleRu} ${user.name} (${user.login}) подтвердил(а) прочтение и согласие со всеми ${requiredDocs.length} юридическими документами (${flavorRu}, ${nowDisplay}).`,
      cabinetLink: '/',
      status: 'delivered',
      sentAt: nowDisplay,
    };
    db.notificationLogs.unshift(ownerPushLog);

    const cfg = db.messagingSettings?.email;
    const ownerEmails = owners
      .map((o) => (o.email || '').trim())
      .filter((e) => e.includes('@'));
    if (ownerEmails.length > 0 && cfg?.enabled && cfg.host && cfg.user && cfg.password) {
      try {
        const transporter = nodemailer.createTransport({
          host: cfg.host,
          port: Number(cfg.port) || 465,
          secure: Boolean(cfg.secure),
          auth: { user: cfg.user, pass: cfg.password },
        });
        const docsListText = requiredDocs.map((d, idx) => `${idx + 1}. ${d.title} (v${d.version})`).join('\n');
        await transporter.sendMail({
          from: `"${cfg.fromName || 'ЭТАЛОН ПРАВИЛО'}" <${cfg.fromEmail || cfg.user}>`,
          to: ownerEmails.join(', '),
          subject: `[ЭТАЛОН ПРАВИЛО] Подтверждение юридических соглашений — ${roleRu} ${user.name}`,
          text:
            `Уведомление владельцу сети студий.\n\n` +
            `Пользователь: ${user.name} (логин: ${user.login})\n` +
            `Роль: ${roleRu}\n` +
            `Приложение: ${flavorRu}\n` +
            `Студия: ${studioName || 'Сеть'}\n` +
            `Дата и время подтверждения прочтения: ${nowDisplay}\n` +
            `Пакет соглашений: v${activeBundleVersion}\n\n` +
            `Принятые документы:\n${docsListText}\n`,
        });
        record.ownerEmailDispatched = true;
      } catch {
        record.ownerEmailDispatched = false;
      }
    }

    saveDb(db);
    const safeUser = stripPassword(user);
    broadcast('user:updated', safeUser);
    broadcast('legal:accepted', record);
    broadcast('notification:push', ownerPushLog);

    res.json({ ok: true, user: safeUser, record, ownerLog: ownerPushLog });
  });

  app.post('/api/legal/confirmations/:id/mark-read', requireAuth(['owner']), (req, res) => {
    const db = getDb();
    const rec = (db.legalAcceptances || []).find((r) => r.id === req.params.id);
    if (!rec) {
      return res.status(404).json({ error: 'Запись подтверждения не найдена' });
    }
    rec.ownerNotificationStatus = 'read_by_owner';
    rec.ownerReadAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    saveDb(db);
    broadcast('legal:updated', rec);
    res.json({ ok: true, record: rec });
  });

  // Separate Role-Scoped Android Web App Manifests (Admin / Trainer / Client)
  const buildRoleManifest = (flavor: 'admin' | 'trainer' | 'client', brandName: string) => {
    const cleanBrand = (brandName || 'ЭТАЛОН ПРАВИЛО').trim();
    const metaMap = {
      admin: {
        name: `${cleanBrand} — Администратор`,
        short_name: 'Админ',
        description: 'Приложение администратора студии: расписание, записи, клиенты, услуги, абонементы и рассылки.',
      },
      trainer: {
        name: `${cleanBrand} — Тренер`,
        short_name: 'Тренер',
        description: 'Приложение тренера: расписание смен, телеметрия датчиков, осанка и программы.',
      },
      client: {
        name: `${cleanBrand} — Клиент`,
        short_name: 'Клиент',
        description: 'Клиентское приложение: онлайн-запись, абонементы, результаты и методические блоки.',
      },
    }[flavor];

    return {
      id: `/?app=${flavor}`,
      name: metaMap.name,
      short_name: metaMap.short_name,
      description: metaMap.description,
      theme_color: '#0f172a',
      background_color: '#f8fafc',
      display: 'standalone',
      orientation: 'any',
      start_url: `/?app=${flavor}`,
      scope: '/',
      icons: [
        {
          src: `/android-${flavor}-192.png`,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/android-${flavor}-512.png`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/android-${flavor}-maskable-512.png`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    };
  };

  (['admin', 'trainer', 'client'] as const).forEach((flavor) => {
    app.get(`/manifest-${flavor}.webmanifest`, (_req, res) => {
      const db = getDb();
      const brandName = db.brandAbout?.brandName || DEFAULT_BRAND_ABOUT.brandName;
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.json(buildRoleManifest(flavor, brandName));
    });
  });

  // Vite Dev or Static Production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.STUDIO_DIST_DIR
      ? path.resolve(process.env.STUDIO_DIST_DIR)
      : path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pravilo Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
