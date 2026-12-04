import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Plus,
  RefreshCw,
  TicketPercent,
  Trash2,
} from 'lucide-react';
import type { ClientProfile, PromoCode, Studio, UserAccount } from '../types';
import { apiRequest } from '../utils/api';
import { buildPublicBookingUrl, resolvePublicOrigin } from '../utils/publicUrl';

interface OnlineBookingLinksViewProps {
  currentUser?: UserAccount;
  studios: Studio[];
  selectedStudioId?: string;
  clients: ClientProfile[];
  promos: PromoCode[];
  publicDomainUrl?: string;
  onPromoAdded?: (p: PromoCode) => void;
  onPromoUpdated?: (p: PromoCode) => void;
  onPromoDeleted?: (id: string) => void;
  onOpenPublicBookingPreview: (query: string) => void;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function generateRandomPromoCode(discountPercent: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  const cleanPct = Math.max(1, Math.min(99, Math.round(discountPercent || 10)));
  return `ETALON${cleanPct}-${suffix}`;
}

export const OnlineBookingLinksView: React.FC<OnlineBookingLinksViewProps> = ({
  currentUser,
  studios,
  selectedStudioId,
  clients,
  promos,
  publicDomainUrl,
  onPromoAdded,
  onPromoUpdated,
  onPromoDeleted,
  onOpenPublicBookingPreview,
}) => {
  const initialStudioId =
    selectedStudioId && selectedStudioId !== 'all'
      ? selectedStudioId
      : studios[0]?.id || '';
  const [linkStudioId, setLinkStudioId] = useState(initialStudioId);
  const [linkClientId, setLinkClientId] = useState('');
  const [linkPromo, setLinkPromo] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Promo Code Builder State (Owner & Admin)
  const isOwnerOrAdmin =
    !currentUser || currentUser.role === 'owner' || currentUser.role === 'admin';
  const [promoCodeInput, setPromoCodeInput] = useState(() => generateRandomPromoCode(15));
  const [promoDiscount, setPromoDiscount] = useState<number>(15);
  const [promoTitle, setPromoTitle] = useState('');
  const [promoStudioId, setPromoStudioId] = useState<string>('all');
  const [promoValidUntil, setPromoValidUntil] = useState<string>(() => addDaysIso(30));
  const [promoSaving, setPromoSaving] = useState(false);
  const [promoError, setPromoError] = useState('');
  const [promoSuccess, setPromoSuccess] = useState('');
  const [promoListFilter, setPromoListFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [copiedPromoId, setCopiedPromoId] = useState<string | null>(null);
  const [busyPromoId, setBusyPromoId] = useState<string | null>(null);
  const [confirmDeletePromoId, setConfirmDeletePromoId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedStudioId && selectedStudioId !== 'all') {
      setLinkStudioId(selectedStudioId);
    }
  }, [selectedStudioId]);

  const activePublicOrigin = resolvePublicOrigin(publicDomainUrl);
  const todayIso = new Date().toISOString().slice(0, 10);

  const selectedPromoObj = useMemo(
    () =>
      promos.find(
        (p) => p.active && p.code.toUpperCase() === linkPromo.trim().toUpperCase()
      ),
    [promos, linkPromo]
  );

  const availableLinkPromos = useMemo(() => {
    return promos.filter(
      (p) =>
        p.active &&
        (!p.validUntil || p.validUntil >= todayIso) &&
        (p.studioId === 'all' || !linkStudioId || p.studioId === linkStudioId)
    );
  }, [promos, todayIso, linkStudioId]);

  const filteredPromosList = useMemo(() => {
    return promos.filter((p) => {
      if (promoListFilter === 'active') return p.active;
      if (promoListFilter === 'inactive') return !p.active;
      return true;
    });
  }, [promos, promoListFilter]);

  const generatedBookingQuery = useMemo(() => {
    const params = new URLSearchParams();
    params.set('book', '1');
    if (linkStudioId) params.set('studio', linkStudioId);
    if (linkClientId) params.set('clientId', linkClientId);
    if (linkPromo) params.set('promo', linkPromo);
    return `?${params.toString()}`;
  }, [linkStudioId, linkClientId, linkPromo]);

  const fullBookingUrl = buildPublicBookingUrl({
    domainUrl: publicDomainUrl,
    studioId: linkStudioId || undefined,
    clientId: linkClientId || undefined,
    promo: linkPromo || undefined,
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullBookingUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleCopyInvite = async () => {
    const studioName = studios.find((s) => s.id === linkStudioId)?.name || 'студию ЭТАЛОН ПРАВИЛО';
    const clientObj = clients.find((c) => c.id === linkClientId);
    const greeting = clientObj ? `${clientObj.name}, приглашаем` : 'Приглашаем';
    const promoPart = selectedPromoObj
      ? `\nВаш промокод: ${selectedPromoObj.code} (скидка ${selectedPromoObj.discountPercent}%${
          selectedPromoObj.validUntil ? `, действует до ${selectedPromoObj.validUntil}` : ''
        }).`
      : '';
    const message = `${greeting} вас на тренировку в «${studioName}»!${promoPart}\nВыберите удобное время и запишитесь по ссылке:\n${fullBookingUrl}`;
    try {
      await navigator.clipboard.writeText(message);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2200);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleGenerateCode = () => {
    setPromoError('');
    setPromoCodeInput(generateRandomPromoCode(promoDiscount));
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoError('');
    setPromoSuccess('');
    const cleanCode = promoCodeInput
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 2) {
      setPromoError('Введите промокод (минимум 2 латинские буквы или цифры).');
      return;
    }

    setPromoSaving(true);
    try {
      const created = await apiRequest<PromoCode>('/api/promos', {
        method: 'POST',
        body: JSON.stringify({
          code: cleanCode,
          title:
            promoTitle.trim() ||
            `Персональная скидка ${promoDiscount}% (${cleanCode})`,
          discountPercent: promoDiscount,
          validUntil: promoValidUntil,
          studioId: promoStudioId,
          active: true,
        }),
      });
      onPromoAdded?.(created);
      if (created.studioId !== 'all') {
        setLinkStudioId(created.studioId);
      }
      setLinkPromo(created.code);
      setPromoSuccess(
        `Промокод ${created.code} (−${created.discountPercent}%) создан и сразу добавлен в ссылку для записи.`
      );
      setPromoCodeInput(generateRandomPromoCode(promoDiscount));
      setPromoTitle('');
    } catch (err) {
      setPromoError(
        err instanceof Error ? err.message : 'Не удалось создать промокод'
      );
    } finally {
      setPromoSaving(false);
    }
  };

  const handleTogglePromoActive = async (p: PromoCode) => {
    setPromoError('');
    setBusyPromoId(p.id);
    try {
      const updated = await apiRequest<PromoCode>(`/api/promos/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !p.active }),
      });
      onPromoUpdated?.(updated);
      if (!updated.active && linkPromo.toUpperCase() === updated.code.toUpperCase()) {
        setLinkPromo('');
      }
    } catch (err) {
      setPromoError(
        err instanceof Error ? err.message : 'Не удалось обновить статус промокода'
      );
    } finally {
      setBusyPromoId(null);
    }
  };

  const handleDeletePromo = async (p: PromoCode) => {
    setPromoError('');
    setBusyPromoId(p.id);
    try {
      await apiRequest(`/api/promos/${p.id}`, { method: 'DELETE' });
      onPromoDeleted?.(p.id);
      if (linkPromo.toUpperCase() === p.code.toUpperCase()) {
        setLinkPromo('');
      }
      setConfirmDeletePromoId(null);
    } catch (err) {
      setPromoError(
        err instanceof Error ? err.message : 'Не удалось удалить промокод'
      );
    } finally {
      setBusyPromoId(null);
    }
  };

  const handleApplyPromoToLink = (p: PromoCode) => {
    if (p.studioId !== 'all') {
      setLinkStudioId(p.studioId);
    }
    setLinkPromo(p.code);
  };

  const handleCopyPromoCode = async (p: PromoCode) => {
    try {
      await navigator.clipboard.writeText(p.code);
      setCopiedPromoId(p.id);
      setTimeout(() => setCopiedPromoId((prev) => (prev === p.id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Link Generator */}
        <div className="lg:col-span-7 rounded-xl st-surface border st-border p-5 space-y-4">
          <div className="space-y-1.5">
            <h3 className="font-display text-lg font-bold">
              Генератор онлайн-ссылок для записи клиентов
            </h3>
            <p className="text-xs st-muted leading-relaxed">
              Эту ссылку можно разместить на сайте, в Instagram/VK, в кнопке Telegram-бота или отправить лично клиенту в переписке. Авторизация по паролю клиенту не требуется — заявка мгновенно попадёт к администратору.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs st-muted mb-1">Студия (филиал)</label>
              <select
                value={linkStudioId}
                onChange={(e) => setLinkStudioId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border st-border st-surface"
              >
                {studios.map((s) => (
                  <option key={s.id} value={s.id} className="bg-white dark:bg-slate-900">
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs st-muted mb-1">Персонально для клиента</label>
              <select
                value={linkClientId}
                onChange={(e) => setLinkClientId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border st-border st-surface"
              >
                <option value="" className="bg-white dark:bg-slate-900">
                  Публичная ссылка (любой клиент)
                </option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id} className="bg-white dark:bg-slate-900">
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs st-muted mb-1">Промокод в ссылке</label>
              <select
                value={linkPromo}
                onChange={(e) => setLinkPromo(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border st-border st-surface"
              >
                <option value="" className="bg-white dark:bg-slate-900">
                  Без промокода
                </option>
                {availableLinkPromos.map((p) => (
                  <option key={p.id} value={p.code} className="bg-white dark:bg-slate-900">
                    {p.code} (−{p.discountPercent}%)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedPromoObj && (
            <div className="px-3 py-2 rounded-lg st-surface-muted border st-border flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <TicketPercent className="w-4 h-4 st-accent-text shrink-0" />
                <span className="font-mono font-bold st-accent-text">{selectedPromoObj.code}</span>
                <span className="truncate st-muted">
                  −{selectedPromoObj.discountPercent}% · {selectedPromoObj.title}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLinkPromo('')}
                className="text-[11px] st-muted hover:underline cursor-pointer shrink-0"
              >
                Убрать из ссылки
              </button>
            </div>
          )}

          <div className="pt-3 border-t st-border space-y-2.5">
            <div className="text-[11px] font-mono st-muted">Готовая ссылка для онлайн-записи:</div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                value={fullBookingUrl}
                className="flex-1 min-w-[220px] px-3 py-2 text-xs font-mono rounded-lg border st-border st-surface-muted"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border st-border st-surface text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Скопировано' : 'Копировать ссылку'}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border st-border st-surface text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedInvite ? 'Текст скопирован' : 'Приглашение с промокодом'}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenPublicBookingPreview(generatedBookingQuery)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg st-accent-bg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Открыть форму как клиент</span>
              </button>
            </div>
            <div className="text-[11px] st-muted">
              Активный домен ссылок: <span className="font-mono font-semibold">{activePublicOrigin}</span>{' '}
              (задаётся в «Настройки → Обновления, Android, ПК и Домен», иначе берётся текущий адрес браузера).
            </div>
          </div>
        </div>

        {/* Right: Two Booking Scenarios Explained */}
        <div className="lg:col-span-5 rounded-xl st-surface border st-border p-5 space-y-4">
          <h3 className="font-display text-lg font-bold">Два способа записи клиента</h3>
          <div className="divide-y st-border text-xs">
            <div className="pb-3.5 space-y-1.5">
              <div className="font-semibold st-accent-text">
                1. По прямой онлайн-ссылке (?book=1)
              </div>
              <p className="st-muted leading-relaxed">
                Клиент переходит по ссылке из Telegram/WhatsApp/сайта без ввода пароля, выбирает студию, тренера, слот (строго внутри ваших часов приёма) и подтверждает телефон. Если в ссылку встроен промокод — скидка применится автоматически.
              </p>
            </div>

            <div className="pt-3.5 space-y-1.5">
              <div className="font-semibold st-secondary-text">
                2. Через клиентское приложение (PWA)
              </div>
              <p className="st-muted leading-relaxed">
                Клиент открывает установленное на смартфон PWA-приложение, видит остаток абонемента, историю роста и тяги, нажимает «Записаться на сессию», может ввести сформированный промокод при записи или покупке абонемента и получает Push-напоминания.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Promo Code Builder & Registry for Owner and Admin */}
      {isOwnerOrAdmin && (
        <div className="rounded-xl st-surface border st-border p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b st-border">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <TicketPercent className="w-4 h-4 st-accent-text shrink-0" />
                <h3 className="font-display text-lg font-bold">
                  Формирование промокодов для клиентов
                </h3>
              </div>
              <p className="text-xs st-muted leading-relaxed">
                Создайте персональный или акционный промокод: он автоматически подставится в генератор ссылки выше и будет работать как в публичной форме записи, так и при оплате в кабинете клиента и в сессии.
              </p>
            </div>
            <span className="text-xs font-mono st-muted tabular-nums whitespace-nowrap">
              Всего промокодов: {promos.length} · Активных: {promos.filter((p) => p.active).length}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Form: Create / Generate Promo Code */}
            <form
              onSubmit={handleCreatePromo}
              className="lg:col-span-5 p-4 rounded-xl st-surface-muted border st-border space-y-3.5"
            >
              <div className="text-xs font-semibold">Новый промокод</div>

              <div>
                <label className="block text-[11px] st-muted mb-1">Код промокода *</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    value={promoCodeInput}
                    onChange={(e) =>
                      setPromoCodeInput(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '')
                      )
                    }
                    placeholder="ETALON15-A4K2"
                    className="flex-1 min-w-0 px-3 py-2 text-xs font-mono uppercase rounded-lg border st-border st-surface"
                  />
                  <button
                    type="button"
                    onClick={handleGenerateCode}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border st-border st-surface text-xs font-medium hover:opacity-85 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5 st-accent-text" />
                    <span>Сгенерировать</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] st-muted mb-1">Скидка (%)</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    required
                    value={promoDiscount}
                    onChange={(e) =>
                      setPromoDiscount(Math.max(1, Math.min(99, Number(e.target.value) || 10)))
                    }
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border st-border st-surface"
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {[10, 15, 20, 25, 30].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setPromoDiscount(pct)}
                        className={`px-2 py-0.5 rounded text-[11px] font-mono tabular-nums border cursor-pointer ${
                          promoDiscount === pct
                            ? 'st-accent-bg border-transparent font-semibold'
                            : 'st-surface st-border st-muted'
                        }`}
                      >
                        −{pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] st-muted mb-1">Действует до</label>
                  <input
                    type="date"
                    required
                    value={promoValidUntil}
                    onChange={(e) => setPromoValidUntil(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border st-border st-surface"
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {[
                      [7, '+7 дн.'],
                      [30, '+30 дн.'],
                      [90, '+90 дн.'],
                    ].map(([days, label]) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setPromoValidUntil(addDaysIso(Number(days)))}
                        className="px-2 py-0.5 rounded text-[11px] font-mono border st-surface st-border st-muted hover:opacity-85 cursor-pointer"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] st-muted mb-1">Студия действия</label>
                <select
                  value={promoStudioId}
                  onChange={(e) => setPromoStudioId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border st-border st-surface"
                >
                  <option value="all" className="bg-white dark:bg-slate-900">
                    Все студии сети
                  </option>
                  {studios.map((s) => (
                    <option key={s.id} value={s.id} className="bg-white dark:bg-slate-900">
                      Только: {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] st-muted mb-1">
                  Название / комментарий для клиента
                </label>
                <input
                  type="text"
                  value={promoTitle}
                  onChange={(e) => setPromoTitle(e.target.value)}
                  placeholder="Например: Скидка 15% на первый визит или подарок другу"
                  className="w-full px-3 py-2 text-xs rounded-lg border st-border st-surface"
                />
              </div>

              {promoError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {promoError}
                </div>
              )}
              {promoSuccess && (
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
                  {promoSuccess}
                </div>
              )}

              <button
                type="submit"
                disabled={promoSaving}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg st-accent-bg text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {promoSaving ? 'Создание промокода...' : 'Создать промокод и подставить в ссылку'}
                </span>
              </button>
            </form>

            {/* Right: Existing Promo Codes List */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold">Выпущенные промокоды</div>
                <div className="flex items-center gap-1 p-1 rounded-lg st-surface-muted border st-border">
                  {(
                    [
                      ['all', 'Все'],
                      ['active', 'Активные'],
                      ['inactive', 'Отключённые'],
                    ] as const
                  ).map(([fk, fl]) => (
                    <button
                      key={fk}
                      type="button"
                      onClick={() => setPromoListFilter(fk)}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                        promoListFilter === fk ? 'st-surface shadow-sm font-semibold' : 'st-muted'
                      }`}
                    >
                      {fl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y st-border border st-border rounded-xl max-h-[420px] overflow-y-auto">
                {filteredPromosList.map((p) => {
                  const isExpired = Boolean(p.validUntil && p.validUntil < todayIso);
                  const isSelectedInLink = linkPromo.toUpperCase() === p.code.toUpperCase();
                  const studioLabel =
                    p.studioId === 'all'
                      ? 'Все студии'
                      : studios.find((s) => s.id === p.studioId)?.name || 'Студия';
                  const isBusy = busyPromoId === p.id;
                  const isConfirmDelete = confirmDeletePromoId === p.id;

                  return (
                    <div
                      key={p.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono text-sm font-bold st-accent-text">
                            {p.code}
                          </span>
                          <span className="font-mono font-semibold tabular-nums">
                            −{p.discountPercent}%
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              !p.active
                                ? 'st-muted'
                                : isExpired
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {!p.active
                              ? '· Отключён'
                              : isExpired
                              ? '· Срок истёк'
                              : '· Активен'}
                          </span>
                        </div>
                        <div className="font-medium truncate">{p.title}</div>
                        <div className="text-[11px] st-muted font-mono tabular-nums">
                          {studioLabel} · до {p.validUntil || '—'} · использований: {p.usageCount || 0}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {p.active && !isExpired && (
                          <button
                            type="button"
                            onClick={() => handleApplyPromoToLink(p)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer whitespace-nowrap border ${
                              isSelectedInLink
                                ? 'st-accent-bg border-transparent font-semibold'
                                : 'st-surface st-border hover:opacity-85'
                            }`}
                          >
                            <Link2 className="w-3 h-3" />
                            <span>{isSelectedInLink ? 'В ссылке' : 'В ссылку'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyPromoCode(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border st-border st-surface text-[11px] font-medium hover:opacity-85 cursor-pointer whitespace-nowrap"
                        >
                          {copiedPromoId === p.id ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedPromoId === p.id ? 'Скопирован' : 'Код'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTogglePromoActive(p)}
                          className="px-2.5 py-1.5 rounded-lg border st-border st-surface text-[11px] font-medium hover:opacity-85 cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          {p.active ? 'Отключить' : 'Включить'}
                        </button>
                        {isConfirmDelete ? (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeletePromo(p)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Удалить
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePromoId(null)}
                              className="px-2 py-1.5 rounded-lg border st-border text-[11px] st-muted cursor-pointer"
                            >
                              Отмена
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePromoId(p.id)}
                            title="Удалить промокод"
                            aria-label={`Удалить промокод ${p.code}`}
                            className="p-1.5 rounded-lg border st-border st-surface text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {filteredPromosList.length === 0 && (
                  <div className="p-6 text-center text-xs st-muted">
                    Промокоды по выбранному фильтру отсутствуют.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
