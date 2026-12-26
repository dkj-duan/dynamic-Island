import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { loadWaterSettingsStrict } from "./waterRepository";
import { loadPomodoroSettingsStrict } from "./pomodoroRepository";
import {
  loadSedentarySettingsStrict,
  loadSedentaryProgressStrict,
} from "./sedentaryRepository";
import { loadCountdownsStrict, saveCountdowns } from "./countdownRepository";
import { defaultAppearance } from "../domain/settings";
import { defaultCountdowns } from "../domain/countdown";
import { defaultPomodoroSettings } from "../domain/pomodoro";
import {
  defaultSedentarySettings,
  emptySedentaryProgress,
} from "../domain/sedentary";
import { defaultWaterSettings } from "../domain/water";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: vi.fn() }));

describe("versioned writes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(isTauri).mockReturnValue(true);
  });

  it("writes normalized v33 app names and derives clock visibility", async () => {
    const { saveAppearance } = await import("./settingsRepository");
    await saveAppearance({
      ...defaultAppearance,
      idleWidgets: ["perf"],
      notificationBlockedApps: [" Teams ", "teams"],
    });
    expect(invoke).toHaveBeenCalledWith("save_appearance", {
      value: {
        ...defaultAppearance,
        version: 33,
        showClock: false,
        idleWidgets: ["perf"],
        notificationBlockedApps: ["Teams"],
      },
    });
  });

  it("saves legacy countdowns in the complete v2 shape", async () => {
    const item = {
      id: "a",
      label: "Tea",
      kind: "duration",
      durationSeconds: 60,
    };
    vi.mocked(invoke).mockResolvedValueOnce({
      version: 1,
      islandId: "a",
      items: [item],
    });
    const loaded = await loadCountdownsStrict();
    await saveCountdowns(loaded);
    expect(invoke).toHaveBeenLastCalledWith("save_countdowns", {
      value: {
        version: 2,
        islandId: "a",
        items: [{ ...item, targetTime: null, targetDate: null }],
      },
    });
  });
});

describe.each([
  ["water", loadWaterSettingsStrict, defaultWaterSettings],
  ["pomodoro", loadPomodoroSettingsStrict, defaultPomodoroSettings],
  ["sedentary", loadSedentarySettingsStrict, defaultSedentarySettings],
  [
    "sedentary progress",
    () => loadSedentaryProgressStrict(100),
    emptySedentaryProgress(100),
  ],
  ["countdown", loadCountdownsStrict, defaultCountdowns],
] as const)("%s settings editor", (_, load, defaults) => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(isTauri).mockReturnValue(true);
  });

  it("refuses corrupt records and unknown versions", async () => {
    for (const value of [
      "bad",
      { version: 1 },
      { ...defaults, version: 999 },
    ]) {
      vi.mocked(invoke).mockResolvedValueOnce(value);
      await expect(load()).rejects.toThrow();
    }
  });

  it("propagates storage failures", async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error("read failed"));
    await expect(load()).rejects.toThrow("read failed");
  });

  it("accepts valid records and defaults only for missing data or preview", async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({ version: 1, ...defaults })
      .mockResolvedValueOnce(null);
    await expect(load()).resolves.toEqual(defaults);
    await expect(load()).resolves.toEqual(defaults);
    vi.mocked(isTauri).mockReturnValue(false);
    await expect(load()).resolves.toEqual(defaults);
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});
