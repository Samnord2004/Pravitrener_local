import type {
  CertificateDesignConfig,
  CertificateFontFamily,
  CertificateTextLayout,
  ClientSubscription,
} from '../types';

export const DEFAULT_CERTIFICATE_DESIGN: CertificateDesignConfig = {
  imageUrl: '',
  fontFamily: 'playfair',
  textLayout: 'center',
  textTone: 'light',
  accentColor: '#f59e0b',
  overlayOpacity: 45,
  subtitleText: 'Подарочный сертификат · Студия ПравИло',
};

export const CERTIFICATE_FONT_OPTIONS: {
  id: CertificateFontFamily;
  label: string;
  cssFamily: string;
  sample: string;
}[] = [
  {
    id: 'playfair',
    label: 'Playfair Display',
    cssFamily: "'Playfair Display', Georgia, serif",
    sample: 'Классика с засечками',
  },
  {
    id: 'cormorant',
    label: 'Cormorant Infant',
    cssFamily: "'Cormorant Infant', Georgia, serif",
    sample: 'Торжественный шрифт',
  },
  {
    id: 'manrope',
    label: 'Manrope',
    cssFamily: "'Manrope', system-ui, sans-serif",
    sample: 'Чистый современный',
  },
  {
    id: 'oswald',
    label: 'Oswald',
    cssFamily: "'Oswald', sans-serif",
    sample: 'Выразительный гротеск',
  },
  {
    id: 'exo2',
    label: 'Exo 2',
    cssFamily: "'Exo 2', sans-serif",
    sample: 'Технологичный акцент',
  },
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    cssFamily: "'JetBrains Mono', monospace",
    sample: 'Моноширинный стиль',
  },
];

export const CERTIFICATE_LAYOUT_OPTIONS: {
  id: CertificateTextLayout;
  label: string;
  hint: string;
}[] = [
  {
    id: 'center',
    label: 'По центру',
    hint: 'Заголовок и номинал в центре, код внизу',
  },
  {
    id: 'top_left',
    label: 'Сверху слева',
    hint: 'Надписи выровнены в левый верхний угол',
  },
  {
    id: 'bottom_left',
    label: 'Снизу слева',
    hint: 'Воздух сверху для фото, текст снизу',
  },
  {
    id: 'split_edges',
    label: 'По краям',
    hint: 'Заголовок сверху, номинал и код в нижних углах',
  },
  {
    id: 'bottom_banner',
    label: 'Нижняя плашка',
    hint: 'Фото сверху, контрастная лента с текстом снизу',
  },
];

export const CERTIFICATE_ACCENT_COLORS = [
  '#f59e0b',
  '#06b6d4',
  '#10b981',
  '#e2e8f0',
  '#fb7185',
  '#a78bfa',
];

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const CERTIFICATE_PRESET_BACKGROUNDS: {
  id: string;
  label: string;
  url: string;
  recommendedTone: 'light' | 'dark';
}[] = [
  {
    id: 'obsidian_gold',
    label: 'Графит и золото',
    recommendedTone: 'light',
    url: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="55%" stop-color="#1e293b"/><stop offset="100%" stop-color="#090d16"/></linearGradient><radialGradient id="r" cx="80%" cy="20%" r="60%"><stop offset="0%" stop-color="#f59e0b" stop-opacity="0.32"/><stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="675" fill="url(#g)"/><rect width="1200" height="675" fill="url(#r)"/><circle cx="960" cy="140" r="240" fill="none" stroke="#fbbf24" stroke-opacity="0.18" stroke-width="2"/><circle cx="960" cy="140" r="320" fill="none" stroke="#fbbf24" stroke-opacity="0.1" stroke-width="1.5"/><path d="M0 540 Q320 450 640 535 T1200 480 L1200 675 L0 675 Z" fill="#f59e0b" fill-opacity="0.06"/></svg>`
    ),
  },
  {
    id: 'ocean_studio',
    label: 'Изумруд и бирюза',
    recommendedTone: 'light',
    url: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#082f49"/><stop offset="50%" stop-color="#0f766e"/><stop offset="100%" stop-color="#042f2e"/></linearGradient><radialGradient id="r" cx="25%" cy="25%" r="55%"><stop offset="0%" stop-color="#22d3ee" stop-opacity="0.32"/><stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="675" fill="url(#g)"/><rect width="1200" height="675" fill="url(#r)"/><path d="M-40 420 C240 280 540 540 860 360 C1020 270 1140 310 1240 240" fill="none" stroke="#67e8f9" stroke-opacity="0.22" stroke-width="3"/><path d="M-40 480 C240 340 540 600 860 420 C1020 330 1140 370 1240 300" fill="none" stroke="#5eead4" stroke-opacity="0.15" stroke-width="2"/></svg>`
    ),
  },
  {
    id: 'warm_linen',
    label: 'Светлый шёлк',
    recommendedTone: 'dark',
    url: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#faf7f2"/><stop offset="50%" stop-color="#f3ece0"/><stop offset="100%" stop-color="#e7dcc8"/></linearGradient><radialGradient id="r" cx="85%" cy="18%" r="55%"><stop offset="0%" stop-color="#d97706" stop-opacity="0.16"/><stop offset="100%" stop-color="#d97706" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="675" fill="url(#g)"/><rect width="1200" height="675" fill="url(#r)"/><circle cx="180" cy="540" r="220" fill="none" stroke="#b45309" stroke-opacity="0.14" stroke-width="2"/><circle cx="1010" cy="145" r="190" fill="none" stroke="#b45309" stroke-opacity="0.14" stroke-width="1.5"/></svg>`
    ),
  },
  {
    id: 'royal_terracotta',
    label: 'Бордо и бронза',
    recommendedTone: 'light',
    url: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2b1215"/><stop offset="55%" stop-color="#4c1d24"/><stop offset="100%" stop-color="#1a0d10"/></linearGradient><radialGradient id="r" cx="50%" cy="45%" r="60%"><stop offset="0%" stop-color="#fbbf24" stop-opacity="0.22"/><stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="675" fill="url(#g)"/><rect width="1200" height="675" fill="url(#r)"/><rect x="38" y="38" width="1124" height="599" rx="22" fill="none" stroke="#fcd34d" stroke-opacity="0.24" stroke-width="2"/></svg>`
    ),
  },
];

export function getCertificateFontCss(font?: CertificateFontFamily): string {
  const found = CERTIFICATE_FONT_OPTIONS.find((f) => f.id === font);
  return found ? found.cssFamily : CERTIFICATE_FONT_OPTIONS[0].cssFamily;
}

export function sanitizeCertificateDesign(
  input: unknown
): CertificateDesignConfig | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Partial<CertificateDesignConfig>;

  const validFonts: CertificateFontFamily[] = [
    'playfair',
    'cormorant',
    'manrope',
    'oswald',
    'exo2',
    'jetbrains',
  ];
  const validLayouts: CertificateTextLayout[] = [
    'center',
    'top_left',
    'bottom_left',
    'split_edges',
    'bottom_banner',
  ];

  const fontFamily: CertificateFontFamily = validFonts.includes(
    raw.fontFamily as CertificateFontFamily
  )
    ? (raw.fontFamily as CertificateFontFamily)
    : 'playfair';

  const textLayout: CertificateTextLayout = validLayouts.includes(
    raw.textLayout as CertificateTextLayout
  )
    ? (raw.textLayout as CertificateTextLayout)
    : 'center';

  const textTone = raw.textTone === 'dark' ? 'dark' : 'light';

  let imageUrl = '';
  if (typeof raw.imageUrl === 'string') {
    const trimmed = raw.imageUrl.trim();
    const isAllowed =
      trimmed === '' ||
      trimmed.startsWith('data:image/') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('/');
    if (isAllowed && trimmed.length <= 2_500_000) {
      imageUrl = trimmed;
    }
  }

  const accentColor =
    typeof raw.accentColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.accentColor.trim())
      ? raw.accentColor.trim()
      : '#f59e0b';

  const overlayOpacity =
    typeof raw.overlayOpacity === 'number' && Number.isFinite(raw.overlayOpacity)
      ? Math.min(85, Math.max(0, Math.round(raw.overlayOpacity)))
      : 45;

  const subtitleText =
    typeof raw.subtitleText === 'string'
      ? raw.subtitleText.trim().slice(0, 120)
      : DEFAULT_CERTIFICATE_DESIGN.subtitleText;

  return {
    imageUrl,
    fontFamily,
    textLayout,
    textTone,
    accentColor,
    overlayOpacity,
    subtitleText,
  };
}

export function getSubscriptionStatusInfo(sub: ClientSubscription): {
  key: 'pending' | 'active' | 'used' | 'expired' | 'archived';
  label: string;
  usedSessions: number;
  remainingSessions: number;
  totalSessions: number;
} {
  const totalSessions = Math.max(1, sub.totalSessions || 1);
  const remainingSessions = Math.max(0, sub.remainingSessions || 0);
  const usedSessions = Math.max(0, totalSessions - remainingSessions);

  const today = new Date().toISOString().slice(0, 10);
  if (sub.status === 'pending') {
    return {
      key: 'pending',
      label: 'Ожидает активации',
      usedSessions: 0,
      remainingSessions,
      totalSessions,
    };
  }
  if (sub.status === 'archived') {
    return {
      key: 'archived',
      label: 'В архиве',
      usedSessions,
      remainingSessions,
      totalSessions,
    };
  }
  if (sub.status === 'expired' || (sub.expiresAt && sub.expiresAt < today && sub.status !== 'used')) {
    return {
      key: 'expired',
      label: 'Истёк',
      usedSessions,
      remainingSessions,
      totalSessions,
    };
  }
  if (sub.status === 'used' || remainingSessions <= 0) {
    return {
      key: 'used',
      label: 'Отработан',
      usedSessions,
      remainingSessions,
      totalSessions,
    };
  }
  return {
    key: 'active',
    label: 'Активен',
    usedSessions,
    remainingSessions,
    totalSessions,
  };
}
