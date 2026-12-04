import type { StudioHolidayEntry, WeekendWorkMode } from '../types';

export interface StudioHoursRange {
  start: string;
  end: string;
}

export interface StudioScheduleHours {
  weekday: StudioHoursRange;
  weekend: StudioHoursRange;
  weekendMode: WeekendWorkMode;
  holidays: StudioHolidayEntry[];
}

export type StudioHoursInput =
  | string
  | {
      openHours?: string;
      weekdayOpenHours?: string;
      weekendOpenHours?: string;
      weekendMode?: WeekendWorkMode;
      holidays?: StudioHolidayEntry[];
    };

export type StudioDayType =
  | 'weekday'
  | 'weekend'
  | 'closed_weekend'
  | 'holiday_closed'
  | 'holiday_custom';

export interface StudioDayScheduleInfo {
  isOpen: boolean;
  dayType: StudioDayType;
  label: string;
  holidayTitle?: string;
  start: string;
  end: string;
}

function normalizeTime(hhmm: string, fallback: string): string {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function normalizeWeekendMode(mode?: unknown): WeekendWorkMode {
  if (mode === 'sat_only' || mode === 'sun_only' || mode === 'both') {
    return mode;
  }
  return 'both';
}

export function sanitizeStudioHolidays(holidays?: unknown): StudioHolidayEntry[] {
  if (!Array.isArray(holidays)) return [];
  const byDate = new Map<string, StudioHolidayEntry>();
  holidays.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as Partial<StudioHolidayEntry>;
    const date = typeof item.date === 'string' ? item.date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const closed = item.closed !== false;
    const start = !closed && typeof item.start === 'string' ? normalizeTime(item.start, '10:00') : undefined;
    const end = !closed && typeof item.end === 'string' ? normalizeTime(item.end, '18:00') : undefined;
    const validCustom = !closed && start && end && end > start;
    byDate.set(date, {
      date,
      title: typeof item.title === 'string' ? item.title.trim().slice(0, 80) : '',
      closed: validCustom ? false : true,
      ...(validCustom ? { start, end } : {}),
    });
  });
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function getWeekendWorkModeLabel(mode?: WeekendWorkMode): string {
  switch (normalizeWeekendMode(mode)) {
    case 'sat_only':
      return '1 выходной (Сб, Вс — закрыто)';
    case 'sun_only':
      return '1 выходной (Вс, Сб — закрыто)';
    case 'both':
    default:
      return '2 выходных (Сб и Вс)';
  }
}

export function getWeekendShortLabel(mode?: WeekendWorkMode): string {
  switch (normalizeWeekendMode(mode)) {
    case 'sat_only':
      return 'Сб';
    case 'sun_only':
      return 'Вс';
    case 'both':
    default:
      return 'Сб–Вс';
  }
}

const RUSSIAN_FIXED_HOLIDAYS: Array<[string, string]> = [
  ['01-01', 'Новогодние каникулы'],
  ['01-02', 'Новогодние каникулы'],
  ['01-03', 'Новогодние каникулы'],
  ['01-04', 'Новогодние каникулы'],
  ['01-05', 'Новогодние каникулы'],
  ['01-06', 'Новогодние каникулы'],
  ['01-07', 'Рождество Христово'],
  ['01-08', 'Новогодние каникулы'],
  ['02-23', 'День защитника Отечества'],
  ['03-08', 'Международный женский день'],
  ['05-01', 'Праздник Весны и Труда'],
  ['05-09', 'День Победы'],
  ['06-12', 'День России'],
  ['11-04', 'День народного единства'],
];

export function getRussianHolidayTitle(dateStr?: string): string | null {
  if (!dateStr) return null;
  const m = dateStr.trim().match(/^\d{4}-(\d{2}-\d{2})$/);
  if (!m) return null;
  const found = RUSSIAN_FIXED_HOLIDAYS.find(([mmdd]) => mmdd === m[1]);
  return found ? found[1] : null;
}

export function getUpcomingRussianHolidayPresets(baseYear = new Date().getFullYear()): StudioHolidayEntry[] {
  const fixedHolidays: Array<[string, string]> = [
    ['01-01', 'Новогодние каникулы'],
    ['01-02', 'Новогодние каникулы'],
    ['01-07', 'Рождество Христово'],
    ['02-23', 'День защитника Отечества'],
    ['03-08', 'Международный женский день'],
    ['05-01', 'Праздник Весны и Труда'],
    ['05-09', 'День Победы'],
    ['06-12', 'День России'],
    ['11-04', 'День народного единства'],
  ];
  const todayIso = new Date().toISOString().slice(0, 10);
  const result: StudioHolidayEntry[] = [];
  for (const year of [baseYear, baseYear + 1]) {
    fixedHolidays.forEach(([mmdd, title]) => {
      const date = `${year}-${mmdd}`;
      if (date >= todayIso) {
        result.push({ date, title, closed: true });
      }
    });
  }
  return result.slice(0, 9);
}

export function isWeekendDate(dateStr?: string): boolean {
  if (!dateStr) return false;
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const day = d.getDay();
  return day === 0 || day === 6;
}

export function parseOpenHours(openHours?: string): StudioHoursRange {
  const m = openHours?.match(/(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2})/);
  if (!m) return { start: '09:00', end: '21:00' };
  return {
    start: normalizeTime(m[1], '09:00'),
    end: normalizeTime(m[2], '21:00'),
  };
}

export function formatOpenHours(start: string, end: string): string {
  return `${normalizeTime(start, '09:00')} – ${normalizeTime(end, '21:00')}`;
}

export function parseStudioScheduleHours(input?: StudioHoursInput): StudioScheduleHours {
  if (!input) {
    return {
      weekday: { start: '09:00', end: '21:00' },
      weekend: { start: '09:00', end: '21:00' },
      weekendMode: 'both',
      holidays: [],
    };
  }

  if (typeof input === 'string') {
    const matches = Array.from(
      input.matchAll(/(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2})/g)
    );
    let inferredMode: WeekendWorkMode = 'both';
    if (input.includes('Вс вых.') || (input.includes('Сб ') && !input.includes('Сб–Вс') && !input.includes('Вс '))) {
      inferredMode = 'sat_only';
    } else if (input.includes('Сб вых.') || (input.includes('Вс ') && !input.includes('Сб–Вс') && !input.includes('Сб '))) {
      inferredMode = 'sun_only';
    }
    if (matches.length >= 2) {
      return {
        weekday: {
          start: normalizeTime(matches[0][1], '09:00'),
          end: normalizeTime(matches[0][2], '21:00'),
        },
        weekend: {
          start: normalizeTime(matches[1][1], '09:00'),
          end: normalizeTime(matches[1][2], '21:00'),
        },
        weekendMode: inferredMode,
        holidays: [],
      };
    }
    const single = parseOpenHours(input);
    return {
      weekday: single,
      weekend: { ...single },
      weekendMode: inferredMode,
      holidays: [],
    };
  }

  const fromCombined = input.openHours
    ? parseStudioScheduleHours(input.openHours)
    : {
        weekday: { start: '09:00', end: '21:00' },
        weekend: { start: '09:00', end: '21:00' },
        weekendMode: 'both' as WeekendWorkMode,
        holidays: [],
      };

  const weekday = input.weekdayOpenHours
    ? parseOpenHours(input.weekdayOpenHours)
    : fromCombined.weekday;
  const weekend = input.weekendOpenHours
    ? parseOpenHours(input.weekendOpenHours)
    : input.weekdayOpenHours &&
      !input.openHours?.includes('Сб') &&
      !input.openHours?.includes('Вс')
    ? { ...weekday }
    : fromCombined.weekend;

  const weekendMode = input.weekendMode
    ? normalizeWeekendMode(input.weekendMode)
    : fromCombined.weekendMode;
  const holidays = sanitizeStudioHolidays(input.holidays);

  return { weekday, weekend, weekendMode, holidays };
}

export function formatStudioOpenHours(
  weekday: StudioHoursRange,
  weekend: StudioHoursRange,
  weekendMode: WeekendWorkMode = 'both'
): {
  openHours: string;
  weekdayOpenHours: string;
  weekendOpenHours: string;
  weekendMode: WeekendWorkMode;
} {
  const mode = normalizeWeekendMode(weekendMode);
  const weekdayOpenHours = formatOpenHours(weekday.start, weekday.end);
  const weekendOpenHours = formatOpenHours(weekend.start, weekend.end);

  let openHours: string;
  if (mode === 'sat_only') {
    openHours = `Пн–Пт ${weekdayOpenHours} · Сб ${weekendOpenHours} (Вс вых.)`;
  } else if (mode === 'sun_only') {
    openHours = `Пн–Пт ${weekdayOpenHours} · Вс ${weekendOpenHours} (Сб вых.)`;
  } else {
    openHours =
      weekdayOpenHours === weekendOpenHours
        ? weekdayOpenHours
        : `Пн–Пт ${weekdayOpenHours} · Сб–Вс ${weekendOpenHours}`;
  }
  return { openHours, weekdayOpenHours, weekendOpenHours, weekendMode: mode };
}

export function getStudioDaySchedule(
  input?: StudioHoursInput,
  dateStr?: string
): StudioDayScheduleInfo {
  const parsed = parseStudioScheduleHours(input);
  const cleanDate = typeof dateStr === 'string' ? dateStr.trim() : '';

  if (cleanDate) {
    const holiday = parsed.holidays.find((h) => h.date === cleanDate);
    if (holiday) {
      const titleSuffix = holiday.title ? ` (${holiday.title})` : '';
      if (holiday.closed === false && holiday.start && holiday.end) {
        return {
          isOpen: true,
          dayType: 'holiday_custom',
          label: `праздничный день${titleSuffix}`,
          holidayTitle: holiday.title || undefined,
          start: holiday.start,
          end: holiday.end,
        };
      }
      return {
        isOpen: false,
        dayType: 'holiday_closed',
        label: `праздничный день${titleSuffix} — студия не работает`,
        holidayTitle: holiday.title || undefined,
        start: '',
        end: '',
      };
    }

    const m = cleanDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      const day = d.getDay(); // 0 = Sun, 6 = Sat
      if (day === 6) {
        if (parsed.weekendMode === 'sun_only') {
          return {
            isOpen: false,
            dayType: 'closed_weekend',
            label: 'суббота — нерабочий день (студия работает в Вс)',
            start: '',
            end: '',
          };
        }
        return {
          isOpen: true,
          dayType: 'weekend',
          label: parsed.weekendMode === 'sat_only' ? 'выходной (Сб)' : 'выходные',
          start: parsed.weekend.start,
          end: parsed.weekend.end,
        };
      }
      if (day === 0) {
        if (parsed.weekendMode === 'sat_only') {
          return {
            isOpen: false,
            dayType: 'closed_weekend',
            label: 'воскресенье — нерабочий день (студия работает в Сб)',
            start: '',
            end: '',
          };
        }
        return {
          isOpen: true,
          dayType: 'weekend',
          label: parsed.weekendMode === 'sun_only' ? 'выходной (Вс)' : 'выходные',
          start: parsed.weekend.start,
          end: parsed.weekend.end,
        };
      }
    }
  }

  return {
    isOpen: true,
    dayType: 'weekday',
    label: 'будни',
    start: parsed.weekday.start,
    end: parsed.weekday.end,
  };
}

export function getStudioHoursForDate(
  input?: StudioHoursInput,
  dateStr?: string
): StudioHoursRange {
  const info = getStudioDaySchedule(input, dateStr);
  if (info.isOpen) {
    return { start: info.start, end: info.end };
  }
  const parsed = parseStudioScheduleHours(input);
  return isWeekendDate(dateStr) ? parsed.weekend : parsed.weekday;
}

export function getStudioHoursBounds(input?: StudioHoursInput): StudioHoursRange {
  const { weekday, weekend, holidays } = parseStudioScheduleHours(input);
  let start = weekday.start <= weekend.start ? weekday.start : weekend.start;
  let end = weekday.end >= weekend.end ? weekday.end : weekend.end;
  holidays.forEach((h) => {
    if (h.closed === false && h.start && h.end) {
      if (h.start < start) start = h.start;
      if (h.end > end) end = h.end;
    }
  });
  return { start, end };
}

export function isTimeWithinOpenHours(
  time: string,
  input?: StudioHoursInput,
  dateStr?: string
): boolean {
  const info = getStudioDaySchedule(input, dateStr);
  if (!info.isOpen) return false;
  const norm = normalizeTime(time, info.start);
  return norm >= info.start && norm <= info.end;
}

export function generateReceptionSlots(
  input?: StudioHoursInput,
  stepMinutes = 60,
  dateStr?: string
): string[] {
  const info = getStudioDaySchedule(input, dateStr);
  if (!info.isOpen) return [];
  const { start, end } = info;
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const startMin = toMin(start);
  const endMin = toMin(end);
  if (endMin <= startMin) return [start];

  const slots: string[] = [];
  const lastStart = Math.max(startMin, endMin - 60);
  for (let cur = startMin; cur <= lastStart; cur += stepMinutes) {
    const h = Math.floor(cur / 60);
    const m = cur % 60;
    slots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
  return slots.length ? slots : [start];
}
