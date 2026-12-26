import { invoke, isTauri } from "@tauri-apps/api/core";
import type { DailyStat } from "../domain/dailyStats";
import { localDay } from "../domain/pomodoro";
import {
  defaultSedentarySettings,
  emptySedentaryProgress,
  normalizeSedentaryProgress,
  parseSedentaryProgress,
  parseSedentarySettings,
  sedentaryProgressVersion,
  sedentaryVersion,
  type SedentaryProgress,
  type SedentarySettings,
} from "../domain/sedentary";

export async function loadSedentarySettingsStrict(): Promise<SedentarySettings> {
  if (!isTauri()) return defaultSedentarySettings;
  const value = await invoke<unknown>("load_sedentary");
  if (value === null) return defaultSedentarySettings;
  const parsed = parseSedentarySettings(value);
  if (!parsed) throw new Error("Invalid sedentary settings");
  return parsed;
}

// Only the read-only island and preview may fall back when storage fails.
export function loadSedentarySettings(): Promise<SedentarySettings> {
  return loadSedentarySettingsStrict().catch(() => defaultSedentarySettings);
}

export async function saveSedentarySettings(
  settings: SedentarySettings,
): Promise<void> {
  if (!isTauri()) throw new Error("浏览器预览不支持保存设置");
  await invoke("save_sedentary", {
    value: { version: sedentaryVersion, ...settings },
  });
}

export async function loadSedentaryProgressStrict(
  now = Date.now(),
): Promise<SedentaryProgress> {
  if (!isTauri()) return emptySedentaryProgress(now);
  const value = await invoke<unknown>("load_sedentary_progress");
  if (value === null) return emptySedentaryProgress(now);
  const parsed = parseSedentaryProgress(value);
  if (!parsed) throw new Error("Invalid sedentary progress");
  return normalizeSedentaryProgress(parsed, now);
}

export function loadSedentaryProgress(now = Date.now()) {
  return loadSedentaryProgressStrict(now).catch(() =>
    emptySedentaryProgress(now),
  );
}

export async function saveSedentaryProgress(
  progress: SedentaryProgress,
): Promise<void> {
  if (!isTauri()) return;
  await invoke("save_sedentary_progress", {
    value: { version: sedentaryProgressVersion, ...progress },
  });
}

export async function recordStand(now = Date.now()): Promise<DailyStat> {
  if (!isTauri()) throw new Error("浏览器预览不支持记录起身");
  return invoke<DailyStat>("record_sedentary", { day: localDay(now) });
}

export async function resetSedentary(now = Date.now()): Promise<DailyStat> {
  if (!isTauri()) throw new Error("浏览器预览不支持重置起身数据");
  return invoke<DailyStat>("reset_sedentary", { day: localDay(now) });
}
