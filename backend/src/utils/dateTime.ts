const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

/**
 * Parses provider timestamps strictly into UTC Date objects.
 * Fixes timezone-naive strings (e.g. CricAPI `2026-12-27T13:30:00`) by assuming UTC,
 * numeric epoch seconds/ms, and `"Match starts at Dec 27, 13:30 GMT"` strings.
 */
export function parseProviderUtcDate(
  raw: string | number | Date | null | undefined,
  statusText?: string | null,
  referenceNow: Date = new Date(),
): Date | null {
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      const ms = trimmed.length <= 10 ? n * 1000 : n;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d;
    }

    const normalizedIso =
      /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)
        ? `${trimmed.replace(' ', 'T')}Z`
        : trimmed;
    const parsed = new Date(normalizedIso);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  if (statusText && statusText.trim()) {
    const gmtMatch = statusText.match(
      /(?:starts?\s+at|on)\s+([A-Za-z]{3,9})\s+(\d{1,2})(?:,?\s*(\d{4}))?(?:,|\s+at)?\s+(\d{1,2}):(\d{2})\s*(GMT|UTC|IST)?/i,
    );
    if (gmtMatch) {
      const mon = MONTHS[gmtMatch[1].toLowerCase()];
      const day = Number.parseInt(gmtMatch[2], 10);
      const yr = gmtMatch[3]
        ? Number.parseInt(gmtMatch[3], 10)
        : referenceNow.getUTCFullYear();
      let hour = Number.parseInt(gmtMatch[4], 10);
      let minute = Number.parseInt(gmtMatch[5], 10);
      const tz = (gmtMatch[6] || 'GMT').toUpperCase();

      if (mon !== undefined && day >= 1 && day <= 31 && hour <= 23 && minute <= 59) {
        if (tz === 'IST') {
          const totalMin = hour * 60 + minute - 330;
          const base = new Date(Date.UTC(yr, mon, day, 0, 0, 0));
          base.setUTCMinutes(totalMin);
          return base;
        }
        return new Date(Date.UTC(yr, mon, day, hour, minute, 0));
      }
    }
  }

  return null;
}

export function toUtcIsoString(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function formatUtcToIst(input: string | Date | null | undefined): string | null {
  if (!input) return null;
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${formatted} IST`;
}

export function isScheduledStartOverdue(
  scheduledStartAt: Date | string | null | undefined,
  nowMs: number = Date.now(),
  graceMs: number = 10 * 60_000,
): boolean {
  if (!scheduledStartAt) return false;
  const startMs =
    scheduledStartAt instanceof Date
      ? scheduledStartAt.getTime()
      : new Date(scheduledStartAt).getTime();
  if (!Number.isFinite(startMs)) return false;
  return nowMs - startMs > graceMs;
}

export function expectedMatchDurationMs(matchType?: string | null): number {
  const upper = (matchType ?? 'T20').toUpperCase();
  if (upper.includes('TEST') || upper.includes('FIRST CLASS') || upper === 'FC') {
    return 5 * 24 * 60 * 60_000;
  }
  if (upper.includes('ODI') || upper.includes('LIST A')) {
    return 10 * 60 * 60_000;
  }
  if (upper.includes('T10')) {
    return 3 * 60 * 60_000;
  }
  return 5 * 60 * 60_000;
}

export function isMatchPastExpectedCompletion(
  scheduledStartAt: Date | string | null | undefined,
  scheduledEndAt: Date | string | null | undefined,
  matchType?: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (scheduledEndAt) {
    const endMs =
      scheduledEndAt instanceof Date
        ? scheduledEndAt.getTime()
        : new Date(scheduledEndAt).getTime();
    if (Number.isFinite(endMs) && nowMs > endMs + 60 * 60_000) {
      return true;
    }
  }
  if (scheduledStartAt) {
    const startMs =
      scheduledStartAt instanceof Date
        ? scheduledStartAt.getTime()
        : new Date(scheduledStartAt).getTime();
    if (Number.isFinite(startMs)) {
      return nowMs > startMs + expectedMatchDurationMs(matchType);
    }
  }
  return false;
}
