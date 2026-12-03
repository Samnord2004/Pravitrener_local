import React, { useRef, useState } from 'react';
import { ImagePlus, Sparkles, Trash2, Type, LayoutTemplate } from 'lucide-react';
import type { CertificateDesignConfig } from '../types';
import {
  CERTIFICATE_ACCENT_COLORS,
  CERTIFICATE_FONT_OPTIONS,
  CERTIFICATE_LAYOUT_OPTIONS,
  CERTIFICATE_PRESET_BACKGROUNDS,
  DEFAULT_CERTIFICATE_DESIGN,
} from '../utils/certificateDesign';
import { GiftCertificateCard } from './GiftCertificateCard';

interface GiftCertificateDesignerProps {
  design: CertificateDesignConfig;
  onChange: (next: CertificateDesignConfig) => void;
  previewTitle: string;
  previewSessions: number;
  previewPriceRub: number;
  previewValidityDays: number;
}

async function compressCertificateImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/svg+xml') {
    return dataUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 1280;
      const maxH = 800;
      let { width, height } = img;
      const ratio = Math.min(1, maxW / width, maxH / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.84));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export const GiftCertificateDesigner: React.FC<GiftCertificateDesignerProps> = ({
  design,
  onChange,
  previewTitle,
  previewSessions,
  previewPriceRub,
  previewValidityDays,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState('');
  const cfg = { ...DEFAULT_CERTIFICATE_DESIGN, ...design };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    if (!file.type.startsWith('image/')) {
      setUploadError('Выберите изображение (JPG, PNG, WebP).');
      return;
    }
    try {
      const compressed = await compressCertificateImage(file);
      onChange({ ...cfg, imageUrl: compressed });
    } catch {
      setUploadError('Не удалось обработать изображение.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/30 dark:bg-slate-950/60 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <Sparkles className="w-4 h-4 text-amber-500" />
          <span>Оформление подарочного сертификата</span>
        </div>
        <span className="text-[11px] text-slate-500">
          Картинка, шрифт и расположение надписей
        </span>
      </div>

      {/* Live Preview */}
      <GiftCertificateCard
        title={previewTitle || 'Подарочный сертификат'}
        sessionsCount={Math.max(1, previewSessions || 1)}
        priceRub={previewPriceRub}
        validityDays={previewValidityDays}
        code="GIFT-2026"
        design={cfg}
        compact
      />

      {/* Image Upload & Presets */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <ImagePlus className="w-3.5 h-3.5 text-cyan-600" />
            <span>Фоновая картинка</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-[11px] font-medium cursor-pointer"
            >
              Загрузить фото
            </button>
            {cfg.imageUrl && (
              <button
                type="button"
                onClick={() => onChange({ ...cfg, imageUrl: '' })}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] text-rose-600 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Убрать</span>
              </button>
            )}
          </div>
        </div>

        {/* Presets */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {CERTIFICATE_PRESET_BACKGROUNDS.map((preset) => {
            const active = cfg.imageUrl === preset.url;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  onChange({
                    ...cfg,
                    imageUrl: preset.url,
                    textTone: preset.recommendedTone,
                  })
                }
                className={`p-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-cyan-600 ring-1 ring-cyan-500 bg-white dark:bg-slate-900'
                    : 'border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 hover:border-slate-300'
                }`}
              >
                <img
                  src={preset.url}
                  alt={preset.label}
                  className="w-full h-10 object-cover rounded mb-1"
                />
                <div className="text-[10px] font-medium truncate">{preset.label}</div>
              </button>
            );
          })}
        </div>

        <input
          type="text"
          placeholder="Или вставьте ссылку на картинку (https://...)"
          value={cfg.imageUrl && !cfg.imageUrl.startsWith('data:') ? cfg.imageUrl : ''}
          onChange={(e) => onChange({ ...cfg, imageUrl: e.target.value })}
          className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        />
        {uploadError && <div className="text-[11px] text-rose-600">{uploadError}</div>}
      </div>

      {/* Font Selection & Label Placement */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
            <Type className="w-3.5 h-3.5 text-cyan-600" />
            <span>Шрифт надписей</span>
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {CERTIFICATE_FONT_OPTIONS.map((f) => {
              const active = cfg.fontFamily === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onChange({ ...cfg, fontFamily: f.id })}
                  style={{ fontFamily: f.cssFamily }}
                  className={`px-2.5 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
                    active
                      ? 'border-cyan-600 bg-cyan-50/70 dark:bg-cyan-950/30 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold truncate">{f.label}</div>
                  <div className="text-[10px] opacity-75 truncate">{f.sample}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
            <LayoutTemplate className="w-3.5 h-3.5 text-cyan-600" />
            <span>Расположение надписей</span>
          </label>
          <div className="space-y-1.5">
            {CERTIFICATE_LAYOUT_OPTIONS.map((loc) => {
              const active = cfg.textLayout === loc.id;
              return (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => onChange({ ...cfg, textLayout: loc.id })}
                  className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 cursor-pointer ${
                    active
                      ? 'border-cyan-600 bg-cyan-50/70 dark:bg-cyan-950/30 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span className="text-xs font-semibold">{loc.label}</span>
                  <span className="text-[10px] opacity-75 truncate">{loc.hint}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Subtitle, Tone, Scrim, Accent Color */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
        <div className="sm:col-span-2">
          <label className="block text-[11px] text-slate-500 mb-1">Верхний подзаголовок</label>
          <input
            type="text"
            maxLength={120}
            value={cfg.subtitleText ?? ''}
            onChange={(e) => onChange({ ...cfg, subtitleText: e.target.value })}
            placeholder="Подарочный сертификат · Студия ПравИло"
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-500 mb-1">Цвет текста</label>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
            <button
              type="button"
              onClick={() => onChange({ ...cfg, textTone: 'light' })}
              className={`py-1 rounded font-medium cursor-pointer ${
                cfg.textTone !== 'dark'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-500'
              }`}
            >
              Светлый
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...cfg, textTone: 'dark' })}
              className={`py-1 rounded font-medium cursor-pointer ${
                cfg.textTone === 'dark'
                  ? 'bg-amber-100 text-slate-900'
                  : 'text-slate-500'
              }`}
            >
              Тёмный
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
        <div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
            <span>Затемнение / подложка</span>
            <span className="font-mono tabular-nums">{cfg.overlayOpacity ?? 45}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={85}
            step={5}
            value={cfg.overlayOpacity ?? 45}
            onChange={(e) => onChange({ ...cfg, overlayOpacity: Number(e.target.value) })}
            className="w-full accent-cyan-600 cursor-pointer"
          />
        </div>
        <div>
          <div className="text-[11px] text-slate-500 mb-1">Акцентный цвет надписей</div>
          <div className="flex items-center gap-2">
            {CERTIFICATE_ACCENT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onChange({ ...cfg, accentColor: hex })}
                style={{ backgroundColor: hex }}
                className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                  cfg.accentColor === hex
                    ? 'border-slate-900 dark:border-white scale-110'
                    : 'border-transparent'
                }`}
                title={hex}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
