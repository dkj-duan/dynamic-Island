import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  defaultCountdowns,
  parseCountdowns,
  type CountdownSettings,
} from "../domain/countdown";
import { parsePersistedTimer, type PersistedTimer } from "../domain/timer";

export async function loadCountdownsStrict(): Promise<CountdownSettings> {
  if (!isTauri()) return defaultCountdowns;
  const value = await invoke<unknown>("load_countdowns");
  if (value === null) return defaultCountdowns;
  return parseCountdowns(value);
}

// Only the read-only island and preview may fall back when storage fails.
export function loadCountdowns(): Promise<CountdownSettings> {
  return loadCountdownsStrict().catch(() => defaultCountdowns);
}

export async function saveCountdowns(
  settings: CountdownSettings,
): Promise<void> {
  if (!isTauri()) throw new Error("浏览器预览不支持保存倒计时");
  const value = parseCountdowns(settings);
  await invoke("save_countdowns", { value });
}

export async function loadPersistedTimer(): Promise<PersistedTimer | null> {
  if (!isTauri()) return null;
  try {
    const value = await invoke<unknown | null>("load_timer");
    return value === null ? null : parsePersistedTimer(value);
  } catch {
    return null;
  }
}

export async function savePersistedTimer(
  timer: PersistedTimer | null,
): Promise<void> {
  if (!isTauri()) return;
  await invoke("save_timer", { value: timer });
}
