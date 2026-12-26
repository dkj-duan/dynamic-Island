import { getLanguage, t, type Language } from "../services/i18n";
import {
  remainingMilliseconds,
  type TimerMode,
  type TimerState,
} from "./timer";

export const COUNTDOWN_VERSION = 2;
export const MAX_COUNTDOWNS = 8;

export type CountdownKind = "target" | "duration" | "date";

export type CountdownItem = {
  id: string;
  label: string;
  kind: CountdownKind;
  /** HH:mm for target countdowns. */
  targetTime: string | null;
  /** Whole seconds for duration countdowns. */
  durationSeconds: number | null;
  /** Local YYYY-MM-DD for calendar countdowns. */
  targetDate: string | null;
};

export type CountdownSettings = {
  version: typeof COUNTDOWN_VERSION;
  items: CountdownItem[];
  islandId: string | null;
};

export const defaultCountdowns: CountdownSettings = {
  version: COUNTDOWN_VERSION,
  items: [],
  islandId: null,
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_SECONDS = 999 * 60 + 59;
const DAY_MS = 86_400_000;

/** Round-trip the ISO date so auto-normalized dates like April 31 are rejected. */
function calendarDay(value: string): number {
  if (/^\d{4}-\d\d-\d\d$/.test(value) && !value.startsWith("0000")) {
    const date = new Date(value + "T00:00:00Z");
    if (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    )
      return date.getTime() / DAY_MS;
  }
  throw new Error("倒计时日期无效");
}

/** Compare local calendar dates on a uniform timeline, even across DST. */
export function dateRemainingDays(targetDate: string, now: number): number {
  const local = new Date(now);
  const today = new Date(0);
  today.setUTCFullYear(local.getFullYear(), local.getMonth(), local.getDate());
  return calendarDay(targetDate) - today.getTime() / DAY_MS;
}

export function formatDateCountdown(
  days: number,
  language: Language = getLanguage(),
): string {
  if (days < 0) return t("已过", language);
  if (days === 0) return t("今天", language);
  return language === "en-US" ? `${days}d` : `${days}天`;
}

export function parseCountdowns(value: unknown): CountdownSettings {
  if (typeof value !== "object" || value === null) {
    throw new Error("倒计时设置无效");
  }
  const record = value as Record<string, unknown>;
  if (
    (record.version !== 1 && record.version !== COUNTDOWN_VERSION) ||
    !Array.isArray(record.items)
  ) {
    throw new Error("倒计时设置版本无效");
  }
  if (record.items.length > MAX_COUNTDOWNS) {
    throw new Error("倒计时数量过多");
  }
  const ids = new Set<string>();
  const items: CountdownItem[] = [];
  for (const raw of record.items) {
    if (typeof raw !== "object" || raw === null) {
      throw new Error("倒计时项目无效");
    }
    const entry = raw as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    const label = typeof entry.label === "string" ? entry.label.trim() : "";
    if (
      !id ||
      id !== entry.id ||
      new TextEncoder().encode(id).length > 64 ||
      ids.has(id) ||
      !label ||
      [...label].length > 24
    ) {
      throw new Error("倒计时名称或标识无效");
    }
    ids.add(id);
    if (
      record.version === 2 &&
      ((entry.kind !== "date" && entry.targetDate !== null) ||
        (entry.kind !== "target" && entry.targetTime !== null) ||
        (entry.kind !== "duration" && entry.durationSeconds !== null))
    )
      throw new Error("倒计时项目无效");
    if (entry.kind === "target") {
      if (
        typeof entry.targetTime !== "string" ||
        !TIME_PATTERN.test(entry.targetTime)
      ) {
        throw new Error("倒计时时间无效");
      }
      items.push({
        id,
        label,
        kind: "target",
        targetTime: entry.targetTime,
        durationSeconds: null,
        targetDate: null,
      });
    } else if (entry.kind === "duration") {
      const seconds = entry.durationSeconds;
      if (
        typeof seconds !== "number" ||
        !Number.isInteger(seconds) ||
        seconds < 1 ||
        seconds > MAX_SECONDS
      ) {
        throw new Error("倒计时时长无效");
      }
      items.push({
        id,
        label,
        kind: "duration",
        targetTime: null,
        durationSeconds: seconds,
        targetDate: null,
      });
    } else if (entry.kind === "date" && record.version === 2) {
      if (typeof entry.targetDate !== "string")
        throw new Error("倒计时日期无效");
      calendarDay(entry.targetDate);
      items.push({
        id,
        label,
        kind: "date",
        targetDate: entry.targetDate,
        targetTime: null,
        durationSeconds: null,
      });
    } else {
      throw new Error("倒计时类型无效");
    }
  }
  const islandId =
    record.version === 1 && record.islandId === undefined
      ? null
      : record.islandId;
  if (
    islandId !== null &&
    (typeof islandId !== "string" || !ids.has(islandId))
  ) {
    throw new Error("岛上倒计时选择无效");
  }
  return {
    version: COUNTDOWN_VERSION,
    items,
    islandId: islandId as string | null,
  };
}

/** Today's target timestamp for a target countdown. */
export function targetTimestamp(
  item: CountdownItem,
  now: number,
): number | null {
  if (item.kind !== "target" || !item.targetTime) return null;
  const [hours, minutes] = item.targetTime.split(":").map(Number);
  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);
  return target.getTime();
}

export function targetRemainingMilliseconds(
  item: CountdownItem,
  now: number,
): number {
  const target = targetTimestamp(item, now);
  return target === null ? 0 : Math.max(0, target - now);
}

/** "1:38" above an hour (seconds stop mattering), "13:05" below. */
export function formatCountdown(milliseconds: number): string {
  const total = Math.ceil(Math.max(0, milliseconds) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const tail = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}` : tail;
}

export function formatDurationSeconds(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The idle widget view of the countdown pinned to the island, if any. */
export type IdleCountdownView = {
  label: string;
  remainingMs: number;
  reached: boolean;
  daysLeft?: number;
} | null;

/**
 * What the collapsed island shows for the pinned countdown: target
 * countdowns tick toward their time of day; duration countdowns only appear
 * while a linked timer for that same item is actually running.
 */
export function idleCountdownView(
  item: CountdownItem | null,
  timerMode: TimerMode,
  countdownId: string | null,
  timer: TimerState,
  now: number,
): IdleCountdownView {
  if (!item) return null;
  if (item.kind === "date") {
    if (!item.targetDate) return null;
    const daysLeft = dateRemainingDays(item.targetDate, now);
    const midnight = new Date(item.targetDate + "T00:00:00").getTime();
    return {
      label: item.label,
      daysLeft,
      remainingMs: Math.max(0, midnight - now),
      reached: daysLeft <= 0,
    };
  }
  if (item.kind === "target") {
    const remainingMs = targetRemainingMilliseconds(item, now);
    return {
      label: item.label,
      remainingMs,
      reached: remainingMs <= 0,
    };
  }
  if (
    timerMode === "countdown" &&
    countdownId === item.id &&
    timer.status !== "idle"
  ) {
    const remainingMs = remainingMilliseconds(timer, now);
    return {
      label: item.label,
      remainingMs,
      reached: timer.status === "finished" || remainingMs <= 0,
    };
  }
  return null;
}
