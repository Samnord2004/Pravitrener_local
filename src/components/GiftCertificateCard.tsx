import React from 'react';
import { Download, Gift, Sparkles } from 'lucide-react';
import type { CertificateDesignConfig } from '../types';
import {
  DEFAULT_CERTIFICATE_DESIGN,
  getCertificateFontCss,
} from '../utils/certificateDesign';

export interface GiftCertificateCardProps {
  title: string;
  sessionsCount: number;
  remainingSessions?: number;
  priceRub?: number;
  code?: string;
  expiresAt?: string;
  validityDays?: number;
  recipientName?: string;
  giftMessage?: string;
  studioName?: string;
  design?: CertificateDesignConfig;
  compact?: boolean;
  downloadable?: boolean;
}

export async function downloadCertificateAsPng(
  props: GiftCertificateCardProps
): Promise<void> {
  const cfg = { ...DEFAULT_CERTIFICATE_DESIGN, ...(props.design || {}) };
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isLight = cfg.textTone !== 'dark';
  const accent = cfg.accentColor || '#f59e0b';
  const fontCss = getCertificateFontCss(cfg.fontFamily);

  // Base gradient background
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  if (isLight) {
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.55, '#1e293b');
    grad.addColorStop(1, '#090d16');
  } else {
    grad.addColorStop(0, '#faf7f2');
    grad.addColorStop(1, '#e7dcc8');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Draw custom image if present
  if (cfg.imageUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = cfg.imageUrl!;
    });
  }

  // Scrim overlay
  const alpha = (cfg.overlayOpacity ?? 45) / 100;
  ctx.fillStyle = isLight ? `rgba(10, 15, 28, ${alpha})` : `rgba(255, 251, 245, ${alpha})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Bottom banner scrim if layout === 'bottom_banner'
  if (cfg.textLayout === 'bottom_banner') {
    ctx.fillStyle = isLight ? 'rgba(9, 13, 22, 0.82)' : 'rgba(255, 255, 255, 0.88)';
    ctx.fillRect(0, 440, canvas.width, 280);
  }

  // Hairline frame
  ctx.strokeStyle = isLight ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);

  const primaryText = isLight ? '#ffffff' : '#0f172a';
  const secondaryText = isLight ? 'rgba(255,255,255,0.78)' : 'rgba(30,41,59,0.82)';

  const subtitle = (cfg.subtitleText || 'Подарочный сертификат · ЭТАЛОН ПРАВИЛО').toUpperCase();
  const sessionsLabel =
    typeof props.remainingSessions === 'number' && props.remainingSessions !== props.sessionsCount
      ? `${props.remainingSessions} из ${props.sessionsCount} тренировок`
      : `${props.sessionsCount} ${
          props.sessionsCount === 1
            ? 'тренировка'
            : props.sessionsCount >= 2 && props.sessionsCount <= 4
            ? 'тренировки'
            : 'тренировок'
        }`;
  const metaRight = [
    props.code ? `КОД: ${props.code}` : '',
    props.expiresAt
      ? `ДО ${props.expiresAt}`
      : props.validityDays
      ? `СРОК ${props.validityDays} ДН.`
      : '',
  ]
    .filter(Boolean)
    .join('  ·  ');

  ctx.textBaseline = 'top';

  if (cfg.textLayout === 'center') {
    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = `600 20px ${fontCss}`;
    ctx.fillText(subtitle, canvas.width / 2, 110);

    ctx.fillStyle = primaryText;
    ctx.font = `700 58px ${fontCss}`;
    ctx.fillText(props.title || 'Подарочный сертификат', canvas.width / 2, 185, canvas.width - 160);

    if (props.recipientName) {
      ctx.fillStyle = accent;
      ctx.font = `600 28px ${fontCss}`;
      ctx.fillText(`Для: ${props.recipientName}`, canvas.width / 2, 275, canvas.width - 200);
    }

    if (props.giftMessage) {
      ctx.fillStyle = secondaryText;
      ctx.font = `400 24px ${fontCss}`;
      ctx.fillText(props.giftMessage, canvas.width / 2, 330, canvas.width - 220);
    }

    ctx.fillStyle = primaryText;
    ctx.font = `700 34px ${fontCss}`;
    ctx.fillText(
      [sessionsLabel, props.priceRub ? `${props.priceRub.toLocaleString('ru-RU')} ₽` : '']
        .filter(Boolean)
        .join('  ·  '),
      canvas.width / 2,
      465
    );

    if (metaRight || props.studioName) {
      ctx.fillStyle = secondaryText;
      ctx.font = `500 20px 'JetBrains Mono', monospace`;
      ctx.fillText([props.studioName, metaRight].filter(Boolean).join('  ·  '), canvas.width / 2, 575);
    }
  } else if (cfg.textLayout === 'top_left') {
    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.font = `600 20px ${fontCss}`;
    ctx.fillText(subtitle, 84, 84);

    ctx.fillStyle = primaryText;
    ctx.font = `700 54px ${fontCss}`;
    ctx.fillText(props.title || 'Подарочный сертификат', 84, 134, canvas.width - 168);

    if (props.recipientName) {
      ctx.fillStyle = accent;
      ctx.font = `600 26px ${fontCss}`;
      ctx.fillText(`Для: ${props.recipientName}`, 84, 214, canvas.width - 168);
    }

    if (props.giftMessage) {
      ctx.fillStyle = secondaryText;
      ctx.font = `400 22px ${fontCss}`;
      ctx.fillText(props.giftMessage, 84, 260, canvas.width - 168);
    }

    ctx.fillStyle = primaryText;
    ctx.font = `700 32px ${fontCss}`;
    ctx.fillText(
      [sessionsLabel, props.priceRub ? `${props.priceRub.toLocaleString('ru-RU')} ₽` : '']
        .filter(Boolean)
        .join(' · '),
      84,
      540
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = secondaryText;
    ctx.font = `500 20px 'JetBrains Mono', monospace`;
    ctx.fillText(metaRight || props.studioName || '', canvas.width - 84, 595);
  } else if (cfg.textLayout === 'bottom_banner') {
    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.font = `600 18px ${fontCss}`;
    ctx.fillText(subtitle, 84, 470);

    ctx.fillStyle = primaryText;
    ctx.font = `700 46px ${fontCss}`;
    ctx.fillText(props.title || 'Подарочный сертификат', 84, 508, 760);

    if (props.recipientName || props.giftMessage) {
      ctx.fillStyle = secondaryText;
      ctx.font = `400 22px ${fontCss}`;
      ctx.fillText(
        [props.recipientName ? `Для: ${props.recipientName}` : '', props.giftMessage || '']
          .filter(Boolean)
          .join(' — '),
        84,
        575,
        760
      );
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.font = `700 32px ${fontCss}`;
    ctx.fillText(sessionsLabel, canvas.width - 84, 490);
    if (props.priceRub) {
      ctx.fillStyle = primaryText;
      ctx.font = `700 30px ${fontCss}`;
      ctx.fillText(`${props.priceRub.toLocaleString('ru-RU')} ₽`, canvas.width - 84, 535);
    }
    ctx.fillStyle = secondaryText;
    ctx.font = `500 19px 'JetBrains Mono', monospace`;
    ctx.fillText(metaRight, canvas.width - 84, 605);
  } else {
    // bottom_left & split_edges
    const isSplit = cfg.textLayout === 'split_edges';
    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.font = `600 20px ${fontCss}`;
    ctx.fillText(subtitle, 84, isSplit ? 84 : 340);

    ctx.fillStyle = primaryText;
    ctx.font = `700 52px ${fontCss}`;
    ctx.fillText(props.title || 'Подарочный сертификат', 84, isSplit ? 128 : 386, canvas.width - 168);

    if (props.recipientName) {
      ctx.fillStyle = accent;
      ctx.font = `600 26px ${fontCss}`;
      ctx.fillText(`Для: ${props.recipientName}`, 84, isSplit ? 202 : 458, canvas.width - 168);
    }
    if (props.giftMessage) {
      ctx.fillStyle = secondaryText;
      ctx.font = `400 22px ${fontCss}`;
      ctx.fillText(props.giftMessage, 84, isSplit ? 245 : 498, canvas.width - 168);
    }

    ctx.fillStyle = primaryText;
    ctx.font = `700 32px ${fontCss}`;
    ctx.fillText(
      [sessionsLabel, props.priceRub ? `${props.priceRub.toLocaleString('ru-RU')} ₽` : '']
        .filter(Boolean)
        .join(' · '),
      84,
      565
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = secondaryText;
    ctx.font = `500 20px 'JetBrains Mono', monospace`;
    ctx.fillText(metaRight || props.studioName || '', canvas.width - 84, 580);
  }

  const link = document.createElement('a');
  link.download = `certificate-${(props.code || 'etalon').toLowerCase()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export const GiftCertificateCard: React.FC<GiftCertificateCardProps> = (props) => {
  const cfg: CertificateDesignConfig = {
    ...DEFAULT_CERTIFICATE_DESIGN,
    ...(props.design || {}),
  };

  const isLight = cfg.textTone !== 'dark';
  const accent = cfg.accentColor || '#f59e0b';
  const fontFamily = getCertificateFontCss(cfg.fontFamily);
  const overlayAlpha = (cfg.overlayOpacity ?? 45) / 100;

  const sessionsLabel =
    typeof props.remainingSessions === 'number' && props.remainingSessions !== props.sessionsCount
      ? `${props.remainingSessions} из ${props.sessionsCount} зан.`
      : `${props.sessionsCount} ${
          props.sessionsCount === 1
            ? 'тренировка'
            : props.sessionsCount >= 2 && props.sessionsCount <= 4
            ? 'тренировки'
            : 'тренировок'
        }`;

  const subtitle = cfg.subtitleText || 'Подарочный сертификат · Студия ПравИло';
  const layout = cfg.textLayout || 'center';

  return (
    <div className="space-y-2">
      <div
        style={{ fontFamily }}
        className={`relative overflow-hidden rounded-xl border ${
          isLight ? 'border-slate-700/70 text-white' : 'border-amber-900/20 text-slate-900'
        } ${props.compact ? 'min-h-[190px]' : 'min-h-[250px] sm:min-h-[290px]'} shadow-md select-none`}
      >
        {/* Base Layer */}
        <div
          className={`absolute inset-0 ${
            isLight
              ? 'bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950'
              : 'bg-gradient-to-br from-amber-50 via-stone-100 to-amber-100/70'
          }`}
        />

        {/* Custom Background Photo */}
        {cfg.imageUrl && (
          <img
            src={cfg.imageUrl}
            alt={props.title}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {/* Contrast Scrim */}
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: isLight
              ? `rgba(9, 13, 22, ${overlayAlpha})`
              : `rgba(255, 250, 242, ${overlayAlpha})`,
          }}
        />

        {/* Decorative Hairline Frame */}
        <div
          className={`pointer-events-none absolute inset-2.5 sm:inset-3 rounded-lg border ${
            isLight ? 'border-white/20' : 'border-slate-900/15'
          }`}
        />

        {/* Content Positioned by textLayout */}
        {layout === 'center' && (
          <div
            className={`relative z-10 h-full ${
              props.compact ? 'min-h-[190px] p-5' : 'min-h-[250px] sm:min-h-[290px] p-7'
            } flex flex-col items-center justify-between text-center gap-3`}
          >
            <div
              className="inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-semibold uppercase tracking-[0.2em]"
              style={{ color: accent }}
            >
              <Gift className="w-3.5 h-3.5 shrink-0" />
              <span>{subtitle}</span>
            </div>

            <div className="space-y-1.5 max-w-lg">
              <div
                className={`${
                  props.compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'
                } font-bold leading-tight`}
              >
                {props.title}
              </div>
              {props.recipientName && (
                <div className="text-sm sm:text-base font-semibold" style={{ color: accent }}>
                  Для: {props.recipientName}
                </div>
              )}
              {props.giftMessage && (
                <p
                  className={`text-xs sm:text-sm italic leading-snug ${
                    isLight ? 'text-white/80' : 'text-slate-700'
                  }`}
                >
                  «{props.giftMessage}»
                </p>
              )}
            </div>

            <div className="w-full pt-3 border-t border-current/15 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold tabular-nums text-sm sm:text-base">
                {sessionsLabel}
                {typeof props.priceRub === 'number' && props.priceRub > 0 && (
                  <span className="ml-2 opacity-85">
                    · {props.priceRub.toLocaleString('ru-RU')} ₽
                  </span>
                )}
              </div>
              <div
                className={`font-mono text-[11px] tabular-nums ${
                  isLight ? 'text-white/85' : 'text-slate-700'
                }`}
              >
                {props.code && <span className="font-semibold">Код: {props.code}</span>}
                {props.code && (props.expiresAt || props.validityDays) && <span> · </span>}
                {props.expiresAt
                  ? `до ${props.expiresAt}`
                  : props.validityDays
                  ? `срок ${props.validityDays} дн.`
                  : ''}
              </div>
            </div>
          </div>
        )}

        {layout === 'top_left' && (
          <div
            className={`relative z-10 h-full ${
              props.compact ? 'min-h-[190px] p-5' : 'min-h-[250px] sm:min-h-[290px] p-7'
            } flex flex-col justify-between text-left gap-4`}
          >
            <div className="space-y-1.5 max-w-md">
              <div
                className="inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-semibold uppercase tracking-[0.18em]"
                style={{ color: accent }}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{subtitle}</span>
              </div>
              <div
                className={`${
                  props.compact ? 'text-xl' : 'text-2xl sm:text-3xl'
                } font-bold leading-tight`}
              >
                {props.title}
              </div>
              {props.recipientName && (
                <div className="text-sm font-semibold" style={{ color: accent }}>
                  Получатель: {props.recipientName}
                </div>
              )}
              {props.giftMessage && (
                <p className={`text-xs leading-snug ${isLight ? 'text-white/80' : 'text-slate-700'}`}>
                  {props.giftMessage}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
              <div>
                <div className="text-sm sm:text-lg font-bold tabular-nums">{sessionsLabel}</div>
                {typeof props.priceRub === 'number' && props.priceRub > 0 && (
                  <div className="text-xs font-mono opacity-80">
                    Номинал {props.priceRub.toLocaleString('ru-RU')} ₽
                  </div>
                )}
              </div>
              <div
                className={`text-right font-mono text-[11px] tabular-nums ${
                  isLight ? 'text-white/85' : 'text-slate-700'
                }`}
              >
                {props.studioName && <div>{props.studioName}</div>}
                <div>
                  {props.code ? `Код: ${props.code} · ` : ''}
                  {props.expiresAt
                    ? `до ${props.expiresAt}`
                    : props.validityDays
                    ? `${props.validityDays} дн.`
                    : ''}
                </div>
              </div>
            </div>
          </div>
        )}

        {(layout === 'bottom_left' || layout === 'split_edges') && (
          <div
            className={`relative z-10 h-full ${
              props.compact ? 'min-h-[190px] p-5' : 'min-h-[250px] sm:min-h-[290px] p-7'
            } flex flex-col justify-between gap-4`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div
                className="inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-semibold uppercase tracking-[0.18em]"
                style={{ color: accent }}
              >
                <Gift className="w-3.5 h-3.5 shrink-0" />
                <span>{subtitle}</span>
              </div>
              {layout === 'split_edges' && props.code && (
                <div className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-black/25 backdrop-blur-xs">
                  {props.code}
                </div>
              )}
            </div>

            <div className="space-y-2 mt-auto">
              <div
                className={`${
                  props.compact ? 'text-xl' : 'text-2xl sm:text-3xl'
                } font-bold leading-tight`}
              >
                {props.title}
              </div>
              {props.recipientName && (
                <div className="text-sm font-semibold" style={{ color: accent }}>
                  Для: {props.recipientName}
                </div>
              )}
              {props.giftMessage && (
                <p className={`text-xs leading-snug ${isLight ? 'text-white/80' : 'text-slate-700'}`}>
                  {props.giftMessage}
                </p>
              )}
              <div className="pt-2 border-t border-current/15 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold tabular-nums text-sm sm:text-base">
                  {sessionsLabel}
                  {typeof props.priceRub === 'number' && props.priceRub > 0
                    ? ` · ${props.priceRub.toLocaleString('ru-RU')} ₽`
                    : ''}
                </div>
                <div
                  className={`font-mono text-[11px] tabular-nums ${
                    isLight ? 'text-white/85' : 'text-slate-700'
                  }`}
                >
                  {layout !== 'split_edges' && props.code ? `${props.code} · ` : ''}
                  {props.expiresAt
                    ? `действует до ${props.expiresAt}`
                    : props.validityDays
                    ? `срок ${props.validityDays} дн.`
                    : ''}
                </div>
              </div>
            </div>
          </div>
        )}

        {layout === 'bottom_banner' && (
          <div
            className={`relative z-10 h-full ${
              props.compact ? 'min-h-[190px]' : 'min-h-[250px] sm:min-h-[290px]'
            } flex flex-col justify-end`}
          >
            <div
              className={`p-4 sm:p-5 backdrop-blur-md border-t ${
                isLight
                  ? 'bg-slate-950/80 border-white/15 text-white'
                  : 'bg-white/90 border-slate-900/10 text-slate-900'
              } flex flex-col sm:flex-row sm:items-end justify-between gap-3`}
            >
              <div className="space-y-1 min-w-0">
                <div
                  className="text-[10px] font-semibold uppercase tracking-[0.18em]"
                  style={{ color: accent }}
                >
                  {subtitle}
                </div>
                <div className="text-lg sm:text-2xl font-bold leading-tight truncate">
                  {props.title}
                </div>
                {(props.recipientName || props.giftMessage) && (
                  <div className={`text-xs ${isLight ? 'text-white/80' : 'text-slate-600'}`}>
                    {[props.recipientName ? `Для: ${props.recipientName}` : '', props.giftMessage]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </div>
              <div className="text-left sm:text-right shrink-0 space-y-0.5">
                <div className="font-bold text-sm sm:text-base tabular-nums" style={{ color: accent }}>
                  {sessionsLabel}
                  {typeof props.priceRub === 'number' && props.priceRub > 0
                    ? ` · ${props.priceRub.toLocaleString('ru-RU')} ₽`
                    : ''}
                </div>
                <div className="font-mono text-[11px] opacity-80 tabular-nums">
                  {props.code ? `${props.code} · ` : ''}
                  {props.expiresAt
                    ? `до ${props.expiresAt}`
                    : props.validityDays
                    ? `${props.validityDays} дн.`
                    : ''}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {props.downloadable && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void downloadCertificateAsPng(props)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-cyan-600" />
            <span>Скачать сертификат (PNG)</span>
          </button>
        </div>
      )}
    </div>
  );
};
