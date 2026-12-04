import type { TrainerSchedule } from '../types';

/**
 * Returns 0 (Monday) .. 6 (Sunday) for YYYY-MM-DD.
 */
export function getMonDayOfWeek(dateStr: string): number {
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 0;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const jsDay = d.getDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 6 : jsDay - 1;
}

export interface ResolvedTrainerShift {
  shift: TrainerSchedule;
  isDateSpecific: boolean;
  isDayOff: boolean;
}

/**
 * Resolves trainer shifts on a specific calendar date (YYYY-MM-DD).
 * Date-specific records (`specificDate === dateStr`) override weekly recurring
 * template shifts (`!specificDate`) for the corresponding trainer.
 */
export function resolveTrainerShiftsForDate(
  schedules: TrainerSchedule[],
  dateStr: string,
  opts?: {
    studioId?: string;
    trainerId?: string;
    includeInactive?: boolean;
    includeDaysOff?: boolean;
  }
): ResolvedTrainerShift[] {
  const dayIdx = getMonDayOfWeek(dateStr);
  const studioFilter = opts?.studioId && opts.studioId !== 'all' ? opts.studioId : undefined;
  const trainerFilter = opts?.trainerId && opts.trainerId !== 'all' ? opts.trainerId : undefined;
  const includeInactive = opts?.includeInactive ?? false;
  const includeDaysOff = opts?.includeDaysOff ?? false;

  const dateSpecificAll = schedules.filter(
    (s) =>
      s.specificDate === dateStr &&
      (!trainerFilter || s.trainerId === trainerFilter) &&
      (!studioFilter || s.studioId === studioFilter)
  );

  // Track which trainers have explicit date overrides on `dateStr` (across any studio or filtered studio)
  const trainersWithDateOverride = new Set<string>();
  schedules.forEach((s) => {
    if (s.specificDate === dateStr && (!trainerFilter || s.trainerId === trainerFilter)) {
      trainersWithDateOverride.add(s.trainerId);
    }
  });

  const resolved: ResolvedTrainerShift[] = [];

  dateSpecificAll.forEach((s) => {
    const isOff = Boolean(s.isDayOff);
    if (!includeDaysOff && isOff) return;
    if (!includeInactive && s.active === false && !isOff) return;
    resolved.push({
      shift: s,
      isDateSpecific: true,
      isDayOff: isOff,
    });
  });

  schedules.forEach((s) => {
    if (s.specificDate) return;
    if (s.dayOfWeek !== dayIdx) return;
    if (trainerFilter && s.trainerId !== trainerFilter) return;
    if (studioFilter && s.studioId !== studioFilter) return;
    if (trainersWithDateOverride.has(s.trainerId)) return;
    if (!includeInactive && s.active === false) return;
    resolved.push({
      shift: s,
      isDateSpecific: false,
      isDayOff: false,
    });
  });

  return resolved;
}

/**
 * Generates an inclusive array of YYYY-MM-DD dates from `startDateIso`
 * through the last day of `(startMonth + monthsCount - 1)`.
 */
export function buildMultiMonthDateRange(startDateIso: string, monthsCount: number): string[] {
  const m = startDateIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const base = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    : new Date();
  const safeMonths = Math.max(1, Math.min(12, Math.round(monthsCount) || 1));
  const endDate = new Date(base.getFullYear(), base.getMonth() + safeMonths, 0);

  const out: string[] = [];
  const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  while (cur <= endDate) {
    const y = cur.getFullYear();
    const mo = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    out.push(`${y}-${mo}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}
