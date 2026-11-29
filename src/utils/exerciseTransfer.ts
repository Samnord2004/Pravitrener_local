import type { Exercise, ExerciseTransferPackage, ExerciseVisibility } from '../types';

export const EXERCISE_TRANSFER_FORMAT = 'etalon-pravilo-exercises' as const;
export const EXERCISE_TRANSFER_VERSION = 1 as const;
export const DEFAULT_EXERCISE_IMAGE_URL =
  '/src/assets/images/exercise_star_stretch_1795103073739.jpg';

export const VALID_EXERCISE_CATEGORIES: Exercise['category'][] = [
  'Базовое вытяжение',
  'Ротация',
  'Грудной отдел',
  'Силовое удержание',
  'Восстановление',
];

const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_LOCAL_ASSET_PATH_REGEX =
  /^\/(?:src\/)?assets\/[A-Za-z0-9/_\-.]+\.(?:jpg|jpeg|png|webp|gif)$/i;

export function isSafeExerciseImageUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    return trimmed.length <= 8 * 1024 * 1024;
  }
  if (
    SAFE_LOCAL_ASSET_PATH_REGEX.test(trimmed) &&
    !trimmed.includes('..') &&
    !trimmed.includes('\\')
  ) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeExerciseImageUrl(raw: unknown): string {
  if (isSafeExerciseImageUrl(raw)) {
    return raw.trim();
  }
  return DEFAULT_EXERCISE_IMAGE_URL;
}

export function sanitizeExerciseCategory(raw: unknown): Exercise['category'] {
  if (
    typeof raw === 'string' &&
    VALID_EXERCISE_CATEGORIES.includes(raw as Exercise['category'])
  ) {
    return raw as Exercise['category'];
  }
  return 'Базовое вытяжение';
}

export function parseExerciseTransferFileContent(rawText: string): ExerciseTransferPackage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Файл не является корректным JSON-документом.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Некорректная структура файла базы упражнений.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format && obj.format !== EXERCISE_TRANSFER_FORMAT) {
    throw new Error(
      'Неподдерживаемый формат файла. Выберите файл выгрузки ЭТАЛОН ПРАВИЛО (.etalon-ex.json).'
    );
  }
  if (!Array.isArray(obj.exercises) || obj.exercises.length === 0) {
    throw new Error('В выбранном файле не найдено ни одного упражнения.');
  }
  if (obj.exercises.length > 500) {
    throw new Error('В одном файле допускается не более 500 упражнений.');
  }

  const normalizedExercises: Exercise[] = [];
  for (const item of obj.exercises) {
    if (!item || typeof item !== 'object') continue;
    const rawEx = item as Partial<Exercise>;
    const title = typeof rawEx.title === 'string' ? rawEx.title.trim() : '';
    if (!title) continue;
    const vis: ExerciseVisibility = rawEx.visibility === 'hidden' ? 'hidden' : 'public';
    normalizedExercises.push({
      id: typeof rawEx.id === 'string' && rawEx.id.trim() ? rawEx.id.trim() : `import-${normalizedExercises.length + 1}`,
      title: title.slice(0, 180),
      category: sanitizeExerciseCategory(rawEx.category),
      exerciseType: rawEx.exerciseType,
      imageUrl: sanitizeExerciseImageUrl(rawEx.imageUrl),
      instructions: typeof rawEx.instructions === 'string' ? rawEx.instructions : '',
      targetMuscles: Array.isArray(rawEx.targetMuscles)
        ? rawEx.targetMuscles.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        : ['Мышцы спины'],
      limbAngles:
        rawEx.limbAngles && typeof rawEx.limbAngles === 'object'
          ? {
              wrists: String(rawEx.limbAngles.wrists || ''),
              ankles: String(rawEx.limbAngles.ankles || ''),
              torsoAngle: String(rawEx.limbAngles.torsoAngle || ''),
            }
          : { wrists: '', ankles: '', torsoAngle: '' },
      limbAngleMatrix: rawEx.limbAngleMatrix,
      safetyNotes: typeof rawEx.safetyNotes === 'string' ? rawEx.safetyNotes : '',
      defaultDurationSec: Number.isFinite(Number(rawEx.defaultDurationSec))
        ? Math.max(10, Math.min(3600, Math.round(Number(rawEx.defaultDurationSec))))
        : 120,
      recommendedLoadPct: Number.isFinite(Number(rawEx.recommendedLoadPct))
        ? Math.max(5, Math.min(250, Math.round(Number(rawEx.recommendedLoadPct))))
        : 70,
      difficulty: Number.isFinite(Number(rawEx.difficulty))
        ? Math.max(1, Math.min(5, Math.round(Number(rawEx.difficulty))))
        : 3,
      visibility: vis,
      createdBy: typeof rawEx.createdBy === 'string' ? rawEx.createdBy.trim() : undefined,
    });
  }

  if (normalizedExercises.length === 0) {
    throw new Error('В файле отсутствуют корректные записи упражнений.');
  }

  const publicCount = normalizedExercises.filter((e) => (e.visibility || 'public') === 'public').length;
  const hiddenCount = normalizedExercises.length - publicCount;

  return {
    format: EXERCISE_TRANSFER_FORMAT,
    version: EXERCISE_TRANSFER_VERSION,
    exportedAt:
      typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    exportedByName:
      typeof obj.exportedByName === 'string' && obj.exportedByName.trim()
        ? obj.exportedByName.trim()
        : 'Коллега-тренер',
    exportedByRole:
      obj.exportedByRole === 'owner' ||
      obj.exportedByRole === 'admin' ||
      obj.exportedByRole === 'trainer' ||
      obj.exportedByRole === 'client'
        ? obj.exportedByRole
        : 'trainer',
    visibilitySummary: {
      total: normalizedExercises.length,
      publicCount,
      hiddenCount,
    },
    exercises: normalizedExercises,
  };
}

/**
 * Browser-side helper: ensures every exercise photo (including local/Vite asset URLs)
 * is converted into an embedded base64 raster data URL so the exported file is 100% self-contained
 * across different desktops, even offline.
 */
export async function embedExercisePhotoAsDataUrl(imageUrl: string): Promise<string> {
  const safe = sanitizeExerciseImageUrl(imageUrl);
  if (SAFE_DATA_IMAGE_REGEX.test(safe)) {
    return safe;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return safe;
  }

  try {
    const resp = await fetch(safe);
    if (resp.ok) {
      const blob = await resp.blob();
      if (blob.type && /^image\/(jpeg|jpg|png|webp|gif)$/i.test(blob.type) && blob.size <= 5 * 1024 * 1024) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('FileReader error'));
          reader.onload = () =>
            resolve(typeof reader.result === 'string' ? reader.result : safe);
          reader.readAsDataURL(blob);
        });
        if (SAFE_DATA_IMAGE_REGEX.test(dataUrl)) {
          return dataUrl;
        }
      }
    }
  } catch {
    // Fall back to canvas conversion below
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => resolve(safe);
    img.onload = () => {
      try {
        const maxSide = 1400;
        let { width, height } = img;
        if (!width || !height) {
          resolve(safe);
          return;
        }
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(safe);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const out = canvas.toDataURL('image/jpeg', 0.86);
        resolve(SAFE_DATA_IMAGE_REGEX.test(out) ? out : safe);
      } catch {
        resolve(safe);
      }
    };
    img.src = safe;
  });
}
