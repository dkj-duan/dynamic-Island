import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  defaultPomodoroSettings,
  emptyProgress,
  normalizeProgress,
  parsePomodoroProgress,
  parsePomodoroSettings,
  pomodoroVersion,
  type PomodoroProgress,
  type PomodoroSettings,
} from "../domain/pomodoro";

export async function loadPomodoroSettingsStrict(): Promise<PomodoroSettings> {
  if (!isTauri()) return defaultPomodoroSettings;
  const value = await invoke<unknown>("load_pomodoro");
  if (value === null) return defaultPomodoroSettings;
  const parsed = parsePomodoroSettings(value);
  if (!parsed) throw new Error("Invalid pomodoro settings");
  return parsed;
}

// Only the read-only island and preview may fall back when storage fails.
export function loadPomodoroSettings(): Promise<PomodoroSettings> {
  return loadPomodoroSettingsStrict().catch(() => defaultPomodoroSettings);
}

export async function savePomodoroSettings(
  settings: PomodoroSettings,
): Promise<void> {
  if (!isTauri()) throw new Error("浏览器预览不支持保存设置");
  await invoke("save_pomodoro", {
    value: { version: pomodoroVersion, ...settings },
  });
}

export async function loadPomodoroProgress(
  now = Date.now(),
): Promise<PomodoroProgress> {
  if (!isTauri()) return emptyProgress(now);
  try {
    const value = await invoke<unknown | null>("load_pomodoro_progress");
    return normalizeProgress(parsePomodoroProgress(value), now);
  } catch {
    return emptyProgress(now);
  }
}

export async function savePomodoroProgress(
  progress: PomodoroProgress,
): Promise<void> {
  if (!isTauri()) return;
  await invoke("save_pomodoro_progress", {
    value: { version: pomodoroVersion, ...progress },
  });
}
