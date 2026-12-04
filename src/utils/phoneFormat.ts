export function extractRussianNationalDigits(raw: string): string {
  const trimmed = String(raw || '').trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  // Explicitly starts with +7 -> strip leading country code 7
  if (trimmed.startsWith('+7') || trimmed.startsWith('+')) {
    const afterPlus = trimmed.startsWith('+7') ? digits.slice(1) : digits;
    return afterPlus.slice(0, 10);
  }

  // 11+ digits starting with 7 or 8 -> strip Russian country/trunk code
  if (digits.length >= 11 && (digits[0] === '7' || digits[0] === '8')) {
    return digits.slice(1, 11);
  }

  // User starts typing 7 or 8 as country/trunk prefix
  if (digits[0] === '7' || digits[0] === '8') {
    return digits.slice(1, 11);
  }

  // Direct national digits (e.g. 999..., 495...)
  return digits.slice(0, 10);
}

/**
 * Formats a phone number into Russian "+7 ___ ___-__-__" (spaces & dashes) format.
 */
export function formatRussianPhone(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  const nat = extractRussianNationalDigits(trimmed);

  if (!nat) {
    // Allow starting with "8" or "7" or "+7 " while typing, but allow clearing back to empty when "+7" loses its space
    if (raw === '+7' || raw === '+') return '';
    if (digits === '7' || digits === '8') return '+7 ';
    return '';
  }

  const p1 = nat.slice(0, 3);
  const p2 = nat.slice(3, 6);
  const p3 = nat.slice(6, 8);
  const p4 = nat.slice(8, 10);

  let out = `+7 ${p1}`;
  if (p2) out += ` ${p2}`;
  if (p3) out += `-${p3}`;
  if (p4) out += `-${p4}`;
  return out;
}

export function normalizePhoneDigitsForMatch(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function formatStoredPhone(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  if (!digits) return '';
  const formatted = formatRussianPhone(s);
  return formatted || s;
}

export function normalizePhoneList(primary?: string | null, phones?: string[] | null): string[] {
  const rawList: string[] = [];
  if (Array.isArray(phones)) {
    for (const p of phones) {
      if (typeof p === 'string' && p.trim()) rawList.push(p.trim());
    }
  }
  if (typeof primary === 'string' && primary.trim()) {
    // Ensure primary is first if phones didn't already include it at index 0
    const primaryDigits = normalizePhoneDigitsForMatch(primary);
    const alreadyHasPrimary = rawList.some((item) => {
      const d = normalizePhoneDigitsForMatch(item);
      return d && primaryDigits ? d === primaryDigits : item.trim() === primary.trim();
    });
    if (!alreadyHasPrimary) {
      rawList.unshift(primary.trim());
    }
  }

  const out: string[] = [];
  const seenKeys = new Set<string>();
  for (const item of rawList) {
    const formatted = formatStoredPhone(item);
    if (!formatted) continue;
    const key = normalizePhoneDigitsForMatch(formatted) || formatted;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    out.push(formatted);
  }
  return out;
}

export function buildPhonePayload(
  phones: string[],
  fallbackPrimary?: string
): { phone: string; phones: string[] } {
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const raw of phones) {
    const formatted = formatStoredPhone(raw);
    if (!formatted) continue;
    const key = normalizePhoneDigitsForMatch(formatted) || formatted;
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(formatted);
  }
  const primary = cleaned[0] || (fallbackPrimary ? formatStoredPhone(fallbackPrimary) : '');
  const finalPhones = cleaned.length > 0 ? cleaned : primary ? [primary] : [];
  return {
    phone: primary,
    phones: finalPhones,
  };
}

export function getEntityPhones(
  entity?: { phone?: string | null; phones?: string[] | null } | null
): string[] {
  if (!entity) return [];
  return normalizePhoneList(entity.phone, entity.phones);
}

export function formatPhonesInline(
  entity?: { phone?: string | null; phones?: string[] | null } | null,
  emptyLabel = 'Телефон не указан'
): string {
  const list = getEntityPhones(entity);
  return list.length > 0 ? list.join(', ') : emptyLabel;
}

export function doesEntityMatchPhoneQuery(
  entity: { phone?: string | null; phones?: string[] | null } | null | undefined,
  queryLower: string,
  queryDigits: string
): boolean {
  const list = getEntityPhones(entity);
  return list.some((p) => {
    if (queryLower && p.toLowerCase().includes(queryLower)) return true;
    if (queryDigits && p.replace(/\D/g, '').includes(queryDigits)) return true;
    return false;
  });
}
