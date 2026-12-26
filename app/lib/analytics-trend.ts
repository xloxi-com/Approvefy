/** Display-only UTC bucketing. The underlying report and CSV remain unchanged. */
export type AnalyticsTrendBucket = {
  startDate: string;
  endDate: string;
  submissions: number;
};

const DAY_MS = 86_400_000;
const MAX_DAYS = 366;
const MAX_BARS = 30;

function parseUtcDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value + "T00:00:00.000Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
    ? time
    : NaN;
}

export function groupDailySubmissions(
  startDate: string,
  endDate: string,
  daily: ReadonlyArray<{ dateUtc: string; submissions: number }>,
): AnalyticsTrendBucket[] {
  const start = parseUtcDay(startDate);
  const end = parseUtcDay(endDate);
  const days = (end - start) / DAY_MS + 1;
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return [];

  const daysPerBar = Math.ceil(days / MAX_BARS);
  const buckets: AnalyticsTrendBucket[] = Array.from(
    { length: Math.ceil(days / daysPerBar) },
    (_, i) => ({
      startDate: new Date(start + i * daysPerBar * DAY_MS).toISOString().slice(0, 10),
      endDate: new Date(Math.min(end, start + ((i + 1) * daysPerBar - 1) * DAY_MS)).toISOString().slice(0, 10),
      submissions: 0,
    }),
  );

  for (const row of daily) {
    const time = parseUtcDay(row.dateUtc);
    if (!Number.isFinite(time) || time < start || time > end) continue;
    if (!Number.isSafeInteger(row.submissions) || row.submissions < 0) continue;
    const index = Math.floor((time - start) / DAY_MS / daysPerBar);
    buckets[index].submissions += row.submissions;
  }
  return buckets;
}
