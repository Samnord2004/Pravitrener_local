import type { StudioStyleTheme } from '../types';

export interface StyleThemeOption {
  id: StudioStyleTheme;
  name: string;
  subtitle: string;
  fontLabel: string;
  fontDisplayPreview: string;
  swatches: [string, string, string, string];
}

export const STYLE_THEME_OPTIONS: StyleThemeOption[] = [
  {
    id: 'apple_liquid_glass',
    name: 'Liquid Glass (Apple)',
    subtitle: 'Полупрозрачное стекло, зеркальные блики и глубина Apple iOS',
    fontLabel: 'Шрифты: Plus Jakarta Sans + JetBrains Mono',
    fontDisplayPreview: "'Plus Jakarta Sans', sans-serif",
    swatches: ['#EEF3F9', '#0071E3', '#5E5CE6', '#34C759'],
  },
  {
    id: 'apple_site',
    name: 'В стиле сайта Apple',
    subtitle: 'Чистая галерея Купертино, титан, контраст и фокус на продукте',
    fontLabel: 'Шрифты: Outfit + Manrope',
    fontDisplayPreview: "'Outfit', sans-serif",
    swatches: ['#F5F5F7', '#1D1D1F', '#0071E3', '#86868B'],
  },
  {
    id: 'gta_vi',
    name: 'Стиль GTA VI',
    subtitle: 'Закат Вайс-Сити, неоновое фламинго, терракота и бирюза',
    fontLabel: 'Шрифты: Barlow Condensed + Rubik',
    fontDisplayPreview: "'Barlow Condensed', sans-serif",
    swatches: ['#180D24', '#FF4D94', '#FF7B3B', '#2DD4BF'],
  },
  {
    id: 'hyperminimal',
    name: 'Гиперминимализм',
    subtitle: 'Швейцарская сетка 1px, строгий монохром и хирургический акцент',
    fontLabel: 'Шрифты: DM Sans + IBM Plex Mono',
    fontDisplayPreview: "'DM Sans', sans-serif",
    swatches: ['#FFFFFF', '#0A0A0A', '#E5E5E5', '#DC2626'],
  },
  {
    id: 'digital_folklore',
    name: 'Digital Folklore',
    subtitle: 'Тёплый крафт, пиксельный стежок, электрик-кобальт и дикий мох',
    fontLabel: 'Шрифты: Syne + Manrope + Space Mono',
    fontDisplayPreview: "'Syne', sans-serif",
    swatches: ['#F5F2EB', '#254EDB', '#16805C', '#D9482B'],
  },
  {
    id: 'visual_tofu',
    name: 'Стиль «Visual Tofu»',
    subtitle: 'Тактильный матовый минимализм, шёлк тофу, шалфей и тёплый камень',
    fontLabel: 'Шрифты: Plus Jakarta Sans + Manrope',
    fontDisplayPreview: "'Plus Jakarta Sans', sans-serif",
    swatches: ['#F8F6F2', '#ECE8DF', '#4A7C59', '#8C7A6B'],
  },
  {
    id: 'modern',
    name: 'Классика ЭТАЛОН',
    subtitle: 'Светлый алебастр, лазурь и тёплый янтарь',
    fontLabel: 'Шрифты: Exo 2 + Inter',
    fontDisplayPreview: "'Exo 2', sans-serif",
    swatches: ['#F3F7FA', '#08819E', '#15845D', '#D97706'],
  },
];

export const GTA_VI_SPLASH_IMAGE = '/src/assets/images/gta_vi_splash_sunset_1796316293418.jpg';
export const GTA_VI_BG_OCEAN_DRIVE = '/src/assets/images/gta_vi_bg_ocean_drive_1796316294712.jpg';
export const GTA_VI_BG_LEONIDA_PALMS = '/src/assets/images/gta_vi_bg_leonida_palms_1796316294735.jpg';

export const BACKGROUND_PRESETS: { id: string; label: string; url: string }[] = [
  { id: 'none', label: 'Без фона', url: '' },
  { id: 'gta_ocean_drive', label: 'GTA VI · Оушен-Драйв', url: GTA_VI_BG_OCEAN_DRIVE },
  { id: 'gta_leonida_palms', label: 'GTA VI · Пальмы Леониды', url: GTA_VI_BG_LEONIDA_PALMS },
  { id: 'gta_sunset_splash', label: 'GTA VI · Закат Вайс-Сити', url: GTA_VI_SPLASH_IMAGE },
  { id: 'dragon', label: 'Дракон', url: '/assets/aistudio/IMG_6064_172a7fc2.JPG' },
  { id: 'studio', label: 'Зал ПравИло', url: '/src/assets/images/studio_hero_pravilo_1795103073467.jpg' },
];

export const STYLE_STORAGE_KEY = 'atlant_style_theme';
export const THEME_STORAGE_KEY = 'atlant_theme';
export const BG_IMAGE_STORAGE_KEY = 'atlant_bg_image';
export const BG_OPACITY_STORAGE_KEY = 'atlant_bg_opacity';
export const BG_AUTO_THEME_STORAGE_KEY = 'atlant_bg_auto_theme';
export const BLOCK_OPACITY_STORAGE_KEY = 'atlant_block_opacity';
export const BLOCK_GLARE_STORAGE_KEY = 'atlant_block_glare';
export const MIN_BLOCK_OPACITY = 0.12;
export const MAX_BLOCK_OPACITY = 1;

export interface BlockAppearanceSettings {
  blockOpacity: number;
  isCustomOpacity: boolean;
  blockGlare: boolean;
  isCustomGlare: boolean;
}

export function getStyleDefaultBackground(
  styleTheme: StudioStyleTheme
): { imageUrl: string; opacity: number } | null {
  if (styleTheme === 'gta_vi') {
    return { imageUrl: GTA_VI_BG_OCEAN_DRIVE, opacity: 0.42 };
  }
  return null;
}

export function getDefaultBlockOpacity(styleTheme: StudioStyleTheme): number {
  if (styleTheme === 'apple_liquid_glass') return 0.38;
  if (styleTheme === 'gta_vi') return 0.86;
  return 1;
}

export function getDefaultBlockGlare(styleTheme: StudioStyleTheme): boolean {
  return styleTheme === 'apple_liquid_glass';
}

export function clampBlockOpacity(value: unknown, fallback = 0.38): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Number(Math.min(MAX_BLOCK_OPACITY, Math.max(MIN_BLOCK_OPACITY, num)).toFixed(2));
}

export function getInitialBlockAppearance(styleTheme: StudioStyleTheme): BlockAppearanceSettings {
  let blockOpacity = getDefaultBlockOpacity(styleTheme);
  let isCustomOpacity = false;
  let blockGlare = getDefaultBlockGlare(styleTheme);
  let isCustomGlare = false;

  try {
    const savedOp = localStorage.getItem(BLOCK_OPACITY_STORAGE_KEY);
    if (savedOp !== null) {
      const parsed = Number(savedOp);
      if (Number.isFinite(parsed)) {
        blockOpacity = clampBlockOpacity(parsed, blockOpacity);
        isCustomOpacity = true;
      }
    }
    const savedGlare = localStorage.getItem(BLOCK_GLARE_STORAGE_KEY);
    if (savedGlare === '1' || savedGlare === '0') {
      blockGlare = savedGlare === '1';
      isCustomGlare = true;
    }
  } catch {
    // ignore storage errors
  }

  return { blockOpacity, isCustomOpacity, blockGlare, isCustomGlare };
}

export function applyBlockAppearanceToDom(
  settings: BlockAppearanceSettings,
  styleTheme: StudioStyleTheme
): void {
  const root = document.documentElement;
  const clampedOpacity = clampBlockOpacity(
    settings.blockOpacity,
    getDefaultBlockOpacity(styleTheme)
  );
  const hasTransparency = styleTheme === 'apple_liquid_glass' || clampedOpacity < 0.995;

  root.style.setProperty('--st-block-opacity', String(clampedOpacity));
  if (hasTransparency && styleTheme !== 'apple_liquid_glass') {
    root.setAttribute('data-transparent-blocks', 'true');
  } else {
    root.removeAttribute('data-transparent-blocks');
  }

  if (settings.blockGlare) {
    root.setAttribute('data-block-glare', 'true');
  } else {
    root.removeAttribute('data-block-glare');
  }

  try {
    if (settings.isCustomOpacity) {
      localStorage.setItem(BLOCK_OPACITY_STORAGE_KEY, String(clampedOpacity));
    } else {
      localStorage.removeItem(BLOCK_OPACITY_STORAGE_KEY);
    }
    if (settings.isCustomGlare) {
      localStorage.setItem(BLOCK_GLARE_STORAGE_KEY, settings.blockGlare ? '1' : '0');
    } else {
      localStorage.removeItem(BLOCK_GLARE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

const VALID_STYLE_THEMES = new Set<StudioStyleTheme>([
  'apple_liquid_glass',
  'apple_site',
  'gta_vi',
  'hyperminimal',
  'digital_folklore',
  'visual_tofu',
  'modern',
]);

export function getInitialStyleTheme(): StudioStyleTheme {
  try {
    const saved = localStorage.getItem(STYLE_STORAGE_KEY) as StudioStyleTheme | null;
    if (saved && VALID_STYLE_THEMES.has(saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'apple_liquid_glass';
}

export function applyStyleThemeToDom(styleTheme: StudioStyleTheme, colorMode: 'light' | 'dark'): void {
  const root = document.documentElement;
  root.setAttribute('data-style', styleTheme);
  if (colorMode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  try {
    localStorage.setItem(STYLE_STORAGE_KEY, styleTheme);
    localStorage.setItem(THEME_STORAGE_KEY, colorMode);
  } catch {
    // ignore
  }
}

export function getInitialBackgroundSettings(): { imageUrl: string; opacity: number } {
  let imageUrl = '';
  let opacity = 0.25;
  try {
    imageUrl = localStorage.getItem(BG_IMAGE_STORAGE_KEY) || '';
    const savedOp = localStorage.getItem(BG_OPACITY_STORAGE_KEY);
    if (savedOp !== null) {
      const parsed = Number(savedOp);
      if (Number.isFinite(parsed)) {
        opacity = Math.max(0, Math.min(1, parsed));
      }
    }
  } catch {
    // ignore storage errors
  }
  return { imageUrl, opacity };
}

export function applyBackgroundSettingsToDom(imageUrl: string, opacity: number): { stored: boolean } {
  const cleanUrl = imageUrl.trim();
  const clampedOpacity = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 0.25));
  const root = document.documentElement;

  if (cleanUrl) {
    const cssSafeUrl = cleanUrl.replace(/["\\]/g, '\\$&');
    root.style.setProperty('--st-bg-image', `url("${cssSafeUrl}")`);
    root.style.setProperty('--st-bg-opacity', String(clampedOpacity));
    root.setAttribute('data-has-bg', 'true');
  } else {
    root.style.setProperty('--st-bg-image', 'none');
    root.style.setProperty('--st-bg-opacity', '0');
    root.removeAttribute('data-has-bg');
  }

  let stored = true;
  try {
    if (cleanUrl) {
      localStorage.setItem(BG_IMAGE_STORAGE_KEY, cleanUrl);
    } else {
      localStorage.removeItem(BG_IMAGE_STORAGE_KEY);
    }
    localStorage.setItem(BG_OPACITY_STORAGE_KEY, String(clampedOpacity));
  } catch {
    stored = false;
  }
  return { stored };
}

export const TAB_FONT_SCALES_STORAGE_KEY = 'atlant_tab_font_scales_v1';
export const DEFAULT_FONT_SCALE = 1;
export const MIN_FONT_SCALE = 0.85;
export const MAX_FONT_SCALE = 1.5;
export const FONT_SCALE_STEP = 0.05;

export function clampFontScale(value: unknown, fallback = DEFAULT_FONT_SCALE): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Number(Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, num)).toFixed(2));
}

function tabFontScalesKey(userId?: string): string {
  return `${TAB_FONT_SCALES_STORAGE_KEY}:${userId || 'default'}`;
}

export function getInitialTabFontScales(userId?: string): Record<string, number> {
  const result: Record<string, number> = {};
  try {
    const raw = localStorage.getItem(tabFontScalesKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([tab, val]) => {
          result[tab] = clampFontScale(val);
        });
      }
    }
    if (result.session === undefined && userId) {
      const rawSession = localStorage.getItem(`etalon_live_session_layout_v1:${userId}`);
      if (rawSession) {
        const parsedSession = JSON.parse(rawSession) as { fontScale?: unknown };
        if (parsedSession && parsedSession.fontScale !== undefined) {
          result.session = clampFontScale(parsedSession.fontScale);
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return result;
}

export function saveTabFontScales(scales: Record<string, number>, userId?: string): void {
  try {
    localStorage.setItem(tabFontScalesKey(userId), JSON.stringify(scales));
  } catch {
    // ignore storage errors
  }
}

