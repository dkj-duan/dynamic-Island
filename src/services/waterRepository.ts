import { invoke, isTauri } from "@tauri-apps/api/core";
import type { DailyStat } from "../domain/dailyStats";
import { localDay } from "../domain/pomodoro";
import {
  defaultWaterSettings,
  parseWaterSettings,
  waterVersion,
  type WaterSettings,
} from "../domain/water";

export async function loadWaterSettingsStrict(): Promise<WaterSettings> {
  if (!isTauri()) return defaultWaterSettings;
  const value = await invoke<unknown>("load_water");
  if (value === null) return defaultWaterSettings;
  const parsed = parseWaterSettings(value);
  if (!parsed) throw new Error("Invalid water settings");
  return parsed;
}

// Only the read-only island and preview may fall back when storage fails.
export function loadWaterSettings(): Promise<WaterSettings> {
  return loadWaterSettingsStrict().catch(() => defaultWaterSettings);
}

export async function saveWaterSettings(
  settings: WaterSettings,
): Promise<void> {
  if (!isTauri()) throw new Error("浏览器预览不支持保存设置");
  await invoke("save_water", {
    value: { version: waterVersion, ...settings },
  });
}

export async function addWater(
  amountMl: number,
  now = Date.now(),
): Promise<DailyStat> {
  if (!isTauri()) throw new Error("浏览器预览不支持记录饮水");
  return invoke<DailyStat>("add_water", {
    day: localDay(now),
    amountMl,
  });
}

export async function resetWater(now = Date.now()): Promise<DailyStat> {
  if (!isTauri()) throw new Error("浏览器预览不支持重置饮水");
  return invoke<DailyStat>("reset_water", { day: localDay(now) });
}

export async function recordPomodoro(
  focusMinutes: number,
  now = Date.now(),
): Promise<DailyStat> {
  if (!isTauri()) throw new Error("浏览器预览不支持记录专注");
  return invoke<DailyStat>("record_pomodoro", {
    day: localDay(now),
    focusMinutes,
  });
}

export async function loadDailyStats(limit = 30): Promise<DailyStat[]> {
  if (!isTauri()) return [];
  try {
    const value = await invoke<unknown>("get_daily_stats", { limit });
    return Array.isArray(value) ? (value as DailyStat[]) : [];
  } catch {
    return [];
  }
}
