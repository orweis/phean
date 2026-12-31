import { dayOf, daysBetween } from "./dates";

export function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

const relativeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function timeAgo(date: Date | string | null | undefined, now = new Date()): string {
  if (!date) return "never";
  const seconds = Math.round((new Date(date).getTime() - now.getTime()) / 1000);
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

const dateFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** Formats a YYYY-MM-DD calendar date without shifting it across time zones. */
export function formatDueDate(isoDate: string): string {
  return dateFormat.format(dayOf(isoDate));
}

const FAR_DAYS = 300;
const yearDateFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A calendar date as `formatDueDate` has it, with its year when it is far enough from today to be mistaken for this one. */
export function formatFarDate(date: string | Date, now = new Date()): string {
  const day = typeof date === "string" ? dayOf(date) : date;
  return (Math.abs(daysBetween(now, day)) > FAR_DAYS ? yearDateFormat : dateFormat).format(day);
}

/** "Nov 3" for a moment, read as a UTC calendar day like due dates are. */
export function formatDay(date: Date): string {
  return dateFormat.format(date);
}

const longDateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "5 December 2026", read as a UTC calendar day. */
export function formatLongDay(date: Date): string {
  return longDateFormat.format(date);
}

/** "Today", "Tomorrow", "In 3 days" or "2 days late", counted in UTC calendar days. */
export function relativeDue(isoDate: string, now = new Date()): string {
  const days = daysBetween(now, dayOf(isoDate));
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return days > 0 ? `In ${days} days` : `${pluralize(-days, "day")} late`;
}

export function percent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

/** "40s", "12 min", "3 h 5 min", "2 d 4 h": how long something took, to two units at most. */
export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}
