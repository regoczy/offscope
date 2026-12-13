/** Calendar dates as `YYYY-MM-DD` strings. */

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for an existing calendar date in `YYYY-MM-DD` form. */
export function isCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day); // unlike Date.UTC, keeps years below 100 as they are
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** The local calendar date of `instant`, as `YYYY-MM-DD`. */
export function localDate(instant: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${instant.getFullYear()}-${pad(instant.getMonth() + 1)}-${pad(instant.getDate())}`;
}

/** The largest offset of a time zone ahead of UTC (UTC+14, Line Islands). */
const MAX_UTC_OFFSET_MS = 14 * 60 * 60 * 1000;

/**
 * The latest calendar date anywhere on Earth at `instant`: the UTC date 14 hours later. An entry
 * added "today" in any time zone is never after it.
 */
export function latestDate(instant: Date): string {
  return new Date(instant.getTime() + MAX_UTC_OFFSET_MS).toISOString().slice(0, 10);
}
