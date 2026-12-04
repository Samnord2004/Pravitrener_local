export function normalizeDomainOrigin(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  let withProto = trimmed;
  if (!/^https?:\/\//i.test(withProto)) {
    const isLocal = /^(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
      withProto
    );
    withProto = `${isLocal ? 'http' : 'https'}://${withProto}`;
  }
  try {
    const url = new URL(withProto);
    return url.origin.replace(/\/$/, '');
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export function resolvePublicOrigin(configuredDomainUrl?: string | null): string {
  const fromConfig = normalizeDomainOrigin(configuredDomainUrl);
  if (fromConfig) return fromConfig;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/$/, '');
  }
  return '';
}

export function buildPublicBookingUrl(params: {
  domainUrl?: string | null;
  studioId?: string;
  clientId?: string;
  promo?: string;
}): string {
  const origin = resolvePublicOrigin(params.domainUrl);
  const qs = new URLSearchParams();
  qs.set('book', '1');
  if (params.studioId) qs.set('studio', params.studioId);
  if (params.clientId) qs.set('clientId', params.clientId);
  if (params.promo) qs.set('promo', params.promo);
  return `${origin}/?${qs.toString()}`;
}

export function buildClientCabinetUrl(params: {
  domainUrl?: string | null;
  clientId?: string;
}): string {
  const origin = resolvePublicOrigin(params.domainUrl);
  const qs = new URLSearchParams();
  qs.set('cabinet', 'client');
  if (params.clientId) qs.set('clientId', params.clientId);
  return `${origin}/?${qs.toString()}`;
}
