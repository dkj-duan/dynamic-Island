import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import {
  IslandPreview,
  type PreviewQuota,
} from "./features/island/IslandPreview";
import {
  SettingsPage,
  type SettingsStatus,
} from "./features/settings/SettingsPage";
import { defaultAppearance } from "./domain/settings";
import { focusStreak, statForDay } from "./domain/dailyStats";
import { waterPercent } from "./domain/water";
import { useDailyStats } from "./features/stats/useDailyStats";
import {
  APPEARANCE_VERSION,
  hasDesktopStorage,
  loadAppearance,
  saveAppearance,
} from "./services/settingsRepository";
import {
  loadWaterSettings,
  loadWaterSettingsStrict,
} from "./services/waterRepository";
import { loadPomodoroSettingsStrict } from "./services/pomodoroRepository";
import { loadSedentarySettingsStrict } from "./services/sedentaryRepository";
import { loadCountdownsStrict } from "./services/countdownRepository";
import { pomodoroVersion } from "./domain/pomodoro";
import { sedentaryVersion } from "./domain/sedentary";
import { waterVersion } from "./domain/water";
import { setLanguage, t } from "./services/i18n";
import {
  resolveTheme,
  watchSystemTheme,
  type ResolvedTheme,
} from "./services/systemTheme";
import {
  displayWidth,
  settingsZoomForWidth,
  watchDisplayTier,
} from "./services/display";
import "./styles/index.css";

// The settings window is created hidden so startup resizes happen off
// screen. Once the page has real content (or a readable error) to show, we
// reveal it at its final size and start the entrance animation. This runs
// once per app start; later show/hide cycles from the tray reuse the page.
let settingsWindowRevealed = false;
function revealSettingsWindow() {
  if (settingsWindowRevealed) return;
  settingsWindowRevealed = true;
  document.documentElement.classList.add("settings-booted");
  // The native layer skips the reveal when the user already closed the
  // window while this page was still loading.
  void invoke("reveal_settings_window").catch(() => undefined);
}

/** A login launch stays in the island; only manual launches open settings. */
async function revealSettingsWhenAllowed() {
  try {
    if (await invoke<boolean>("is_autostart_launch")) return;
  } catch {
    // Browser preview or an older build: keep the normal reveal.
  }
  revealSettingsWindow();
}

export default function App() {
  const [appearance, setAppearance] = useState(defaultAppearance);
  const [status, setStatus] = useState<SettingsStatus>(() => ({
    text: t("正在读取设置…"),
    error: false,
  }));
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Single root zoom driven by logical monitor width; nested CSS zoom is
  // avoided so Ant Design popovers, selects and tooltips stay aligned.
  useEffect(() => {
    return watchDisplayTier(() => {
      document.documentElement.style.zoom = String(
        settingsZoomForWidth(displayWidth()),
      );
    });
  }, []);
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>("light");
  useEffect(() => watchSystemTheme(setSystemTheme), []);
  useEffect(() => {
    if (!hasDesktopStorage) return;
    void invoke("set_window_theme", {
      theme: resolveTheme(appearance.theme, systemTheme),
    }).catch(() => undefined);
  }, [appearance.theme, systemTheme]);
  const revision = useRef(0);
  const appearanceRef = useRef(appearance);
  const loading = useRef(true);
  const pendingDnd = useRef<boolean | null>(null);
  const [storageRevision, setStorageRevision] = useState(0);
  const dailyStats = useDailyStats(30);
  const [waterGoal, setWaterGoal] = useState(2000);
  useEffect(() => {
    if (!hasDesktopStorage) return;
    let active = true;
    void loadWaterSettings().then((settings) => {
      if (active) setWaterGoal(settings.goalMl);
    });
    return () => {
      active = false;
    };
  }, [storageRevision]);
  const todayStat = statForDay(dailyStats.stats, dailyStats.today);
  const todayWaterPercent = waterPercent(todayStat?.waterMl ?? 0, waterGoal);
  const todaySummary = {
    pomodoros: todayStat?.pomodoros ?? 0,
    focusMinutes: Math.round((todayStat?.focusSeconds ?? 0) / 60),
    waterPercent: todayWaterPercent,
    standBreaks: todayStat?.sedentaryBreaks ?? 0,
    streak: focusStreak(dailyStats.stats, dailyStats.today),
  };
  // The preview mirrors what the island actually shows: the pinned account's
  // ring. One read when settings open, no polling.
  const [previewQuota, setPreviewQuota] = useState<PreviewQuota | null>(null);
  useEffect(() => {
    if (!hasDesktopStorage) return;
    let active = true;
    void (async () => {
      try {
        const accounts =
          await invoke<{ id: string; provider: string; pinned: boolean }[]>(
            "list_ai_accounts",
          );
        const pinned = accounts.find((account) => account.pinned);
        if (!pinned) {
          if (active) setPreviewQuota(null);
          return;
        }
        const quota = await invoke<{
          items: { label: string; value: string }[];
        }>("query_ai_quota", { id: pinned.id });
        if (active)
          setPreviewQuota({
            provider: pinned.provider,
            items: quota.items ?? [],
          });
      } catch {
        if (active) setPreviewQuota(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [storageRevision]);
  useEffect(() => {
    let active = true;
    loadAppearance()
      .then((value) => {
        if (!active) return;
        const dndEnabled = pendingDnd.current ?? value.dndEnabled;
        loading.current = false;
        appearanceRef.current = { ...value, dndEnabled };
        setAppearance(appearanceRef.current);
        setDirty(dndEnabled !== value.dndEnabled);
        setReady(true);
        // Apply the stored language before writing the status text so the
        // first message already uses it.
        setLanguage(value.language);
        setStatus({
          text: hasDesktopStorage
            ? t("设置已读取")
            : t("浏览器预览：设置不会保存"),
          error: false,
        });
        void revealSettingsWhenAllowed();
      })
      .catch(() => {
        if (active) {
          setStatus({
            text: t("设置读取失败，已暂停保存以保护原有数据。请检查配置文件。"),
            error: true,
          });
          void revealSettingsWhenAllowed();
        }
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!ready || !dirty) return;
    const currentRevision = revision.current;
    const timeout = window.setTimeout(async () => {
      if (loading.current || revision.current !== currentRevision) return;
      setSaving(true);
      try {
        await saveAppearance(appearance);
        if (revision.current === currentRevision) {
          setDirty(false);
          setStatus({ text: t("已自动保存并同步"), error: false });
        }
      } catch {
        setStatus({ text: t("自动保存失败，请重试"), error: true });
      } finally {
        setSaving(false);
      }
    }, 450);
    return () => window.clearTimeout(timeout);
  }, [appearance, dirty, ready]);
  async function updateAppearance(value: typeof appearance, fromTray = false) {
    if (loading.current) return;
    const previous = appearanceRef.current;
    const normalized = {
      ...value,
      showClock: value.idleWidgets.includes("clock"),
    };
    // Sync the string table before the render this triggers, so t() calls
    // already see the new language.
    setLanguage(normalized.language);
    appearanceRef.current = normalized;
    setAppearance(normalized);
    setDirty(true);
    revision.current += 1;
    setStatus({ text: t("正在同步…"), error: false });
    // Native DND events already reach both windows. Only persist the merged
    // setting here, never echo a second command or full appearance event.
    if (fromTray) return;
    if (hasDesktopStorage && previous.dndEnabled !== normalized.dndEnabled) {
      void invoke("set_dnd_mode", { enabled: normalized.dndEnabled }).catch(
        () => {
          if (appearanceRef.current.dndEnabled === normalized.dndEnabled) {
            void updateAppearance(
              { ...appearanceRef.current, dndEnabled: previous.dndEnabled },
              true,
            );
            setStatus({ text: t("操作失败，请重试"), error: true });
          }
        },
      );
    }
    try {
      await emitTo("island", "appearance-changed", {
        version: APPEARANCE_VERSION,
        ...normalized,
      });
    } catch {
      setStatus({ text: t("预览已更新，灵动岛将在保存后同步"), error: false });
    }
  }
  const updateAppearanceRef = useRef(updateAppearance);
  useEffect(() => {
    updateAppearanceRef.current = updateAppearance;
  });
  useEffect(() => {
    if (!hasDesktopStorage) return;
    let active = true;
    const unlisteners: (() => void)[] = [];
    const register = (pending: Promise<() => void>) => {
      void pending
        .then((dispose) => {
          if (active) unlisteners.push(dispose);
          else dispose();
        })
        .catch(() => {});
    };
    register(
      listen<boolean>("island-lyrics-changed", ({ payload }) => {
        if (active) {
          void updateAppearanceRef.current({
            ...appearanceRef.current,
            islandLyrics: !!payload,
          });
        }
      }),
    );
    let received = false;
    function acceptDnd(enabled: boolean) {
      if (!active) return;
      if (loading.current) {
        pendingDnd.current = enabled;
      } else if (appearanceRef.current.dndEnabled !== enabled) {
        void updateAppearanceRef.current(
          { ...appearanceRef.current, dndEnabled: enabled },
          true,
        );
      }
    }
    register(
      listen<boolean>("dnd-changed", ({ payload }) => {
        received = true;
        acceptDnd(payload);
      }).then((dispose) => {
        // A tray click can precede WebView startup. Subscribe before reading.
        if (active)
          void invoke<boolean>("get_dnd_mode")
            .then((enabled) => {
              if (!received) acceptDnd(enabled);
            })
            .catch(() => {});
        return dispose;
      }),
    );
    return () => {
      active = false;
      unlisteners.forEach((dispose) => dispose());
    };
  }, []);
  async function reloadFromStorage(imported = false) {
    loading.current = true;
    pendingDnd.current = null;
    revision.current += 1;
    setReady(false);
    setDirty(false);
    // Validate every section before publishing any of them. A failed read
    // must never send preview defaults back to a newly selected database.
    const [value, pomodoro, water, sedentary, countdowns] = await Promise.all([
      loadAppearance(),
      loadPomodoroSettingsStrict(),
      loadWaterSettingsStrict(),
      loadSedentarySettingsStrict(),
      loadCountdownsStrict(),
    ]).catch((error: unknown) => {
      setStatus({
        text: t("设置读取失败，已暂停保存以保护原有数据。请检查配置文件。"),
        error: true,
      });
      throw error;
    });
    const next = {
      ...value,
      dndEnabled: pendingDnd.current ?? value.dndEnabled,
    };
    loading.current = false;
    appearanceRef.current = next;
    setLanguage(next.language);
    setAppearance(next);
    setWaterGoal(water.goalMl);
    setStorageRevision((current) => current + 1);
    setDirty(next.dndEnabled !== value.dndEnabled);
    setReady(true);
    setStatus({
      text: t(imported ? "设置已导入" : "已切换数据目录"),
      error: false,
    });
    await Promise.all([
      invoke("set_dnd_mode", { enabled: next.dndEnabled }),
      invoke("set_island_monitor", { monitorId: next.targetMonitorId }),
      emitTo("island", "appearance-changed", {
        version: APPEARANCE_VERSION,
        ...next,
      }),
      emitTo("island", "pomodoro-changed", {
        version: pomodoroVersion,
        ...pomodoro,
      }),
      emitTo("island", "water-changed", { version: waterVersion, ...water }),
      emitTo("island", "sedentary-changed", {
        version: sedentaryVersion,
        ...sedentary,
      }),
      emitTo("island", "countdowns-changed", countdowns),
      emitTo("island", "mail-accounts-changed"),
      emitTo("island", "ai-accounts-changed"),
    ]);
  }
  return (
    <SettingsPage
      appearance={appearance}
      storageRevision={storageRevision}
      onAppearanceChange={(value) => void updateAppearance(value)}
      preview={
        <IslandPreview
          appearance={appearance}
          quota={previewQuota}
          water={{ percent: todayWaterPercent }}
          pomodoros={todayStat?.pomodoros ?? 0}
          onReorder={(widgets) =>
            void updateAppearance({ ...appearance, idleWidgets: widgets })
          }
        />
      }
      status={status}
      canEdit={ready}
      canSwitchStorage={ready && !saving && !dirty}
      onStorageChanged={reloadFromStorage}
      onWaterGoalChange={setWaterGoal}
      onQuotaChange={setPreviewQuota}
      todaySummary={todaySummary}
    />
  );
}
