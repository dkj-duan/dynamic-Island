import {
  useEffect,
  useEffectEvent,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Power,
  Settings2,
  Captions,
  CaptionsOff,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  MicOff,
  Moon,
  Pin,
  PinOff,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, emitTo } from "@tauri-apps/api/event";
import {
  defaultAppearance,
  parseAppearance,
  visibleIslandPages,
} from "../../domain/settings";
import { perfWidgetSummary } from "../../domain/perf";
import { loadAppearance } from "../../services/settingsRepository";
import {
  playReminderCue,
  setWhiteNoise,
  stopWhiteNoise,
} from "../../services/sound";
import { isLargeDisplay, watchDisplayTier } from "../../services/display";
import type { IdleData } from "./idleWidgetData";
import { islandColorStyle } from "./islandColors";
import { useIdleChanges, type IdleChangeKeys } from "./useIdleChanges";
import { useMascotReaction } from "./useMascotReaction";
import { CapsuleContent, type MediaBadge } from "./CapsuleContent";
import { TimerPage } from "./TimerPage";
import { idleCountdownView } from "../../domain/countdown";
import {
  notificationDisplayPolicy,
  shouldShowNotificationFlash,
} from "../../domain/systemNotices";
import { timerProgress } from "../../domain/timer";
import "../../styles/water.css";
import "../../styles/sedentary.css";
import "../../styles/island.css";
import "../../styles/large-display.css";
import {
  alertKindFor,
  alertTokenFor,
  selectIslandDisplay,
  shouldBlockHoverExpansion,
} from "../../domain/islandDisplay";
import { useSystemNotice } from "./useSystemNotice";
import { useAudioDevices } from "./useAudioDevices";
import { useIslandMedia } from "./useIslandMedia";
import { useIslandTimer } from "./useIslandTimer";
import { useIslandWater } from "./useIslandWater";
import { useIslandSedentary } from "./useIslandSedentary";
import { useExpandCollapse } from "./useExpandCollapse";
import { useIslandPeek } from "./useIslandPeek";
import { applyMotionTokens } from "./motion";
import { ReminderBeam } from "./ReminderBeam";
import { IslandContextMenu, type ContextMenuState } from "./IslandContextMenu";
import {
  buildHotkeyPayload,
  capsuleProgressInfo,
  isEditableTarget,
  isWhiteNoiseActive,
  pageTransitionDirection,
  resolveActiveTab,
  shouldPlaySoundCue,
  tabForNumberKey,
  type PageTransitionDirection,
} from "./islandHelpers";
import { WaterPage } from "./WaterPage";
import { SedentaryPage } from "./SedentaryPage";
import { QuotaPage } from "./QuotaPage";
import { MailPage } from "./MailPage";
import { NoticePage } from "./NoticePage";
import { MessagesPage } from "./MessagesPage";
import { QQIcon } from "./QQIcon";
import { WechatIcon } from "./WechatIcon";
import { MusicPage } from "./MusicPage";
import { DevicePage } from "./DevicePage";
import { DEVICE_HINT_HEIGHT, deviceLayout } from "./deviceLayout";
import { ISLAND_PAGES, type IslandTab } from "./islandPages";
import { IslandPageIcon, NoticeIcon } from "./IslandParts";
import { useMail } from "../mail/useMail";
import { useAiQuota } from "../ai/useAiQuota";
import { quotaRings } from "../../domain/aiQuota";
import {
  waterCups,
  waterPercent,
  waterTone,
  waterToneColors,
} from "../../domain/water";
import { sedentaryTone, sedentaryToneColors } from "../../domain/sedentary";
import { useDailyStats } from "../stats/useDailyStats";
import { focusStreak } from "../../domain/dailyStats";
import { setLanguage, t } from "../../services/i18n";
import waterDrop from "../../assets/water-drop.webp";
import sedentaryChair from "../../assets/island/away-chair.png";

function messageLabel(source: "wechat" | "qq", preview = false) {
  if (source === "wechat")
    return preview ? t("微信演示提醒，点击查看") : t("有微信提醒，点击查看");
  return preview ? t("QQ演示提醒，点击查看") : t("有QQ提醒，点击查看");
}

/** The compact row and up to two 30px message marks share this width; the
 *  440px island viewport still leaves room for the fading outer shadow. */
const IDLE_PANEL_MAX_WIDTH = 400;

export function IslandWindow() {
  useEffect(() => {
    if (isTauri())
      void invoke("island_diagnostic", { event: "mounted", detail: "" }).catch(
        () => {},
      );
  }, []);
  // Fullscreen avoidance: the native watcher hides the window while a
  // fullscreen app owns the screen; reminders must not auto-expand then.
  const [fullscreenHidden, setFullscreenHidden] = useState(false);
  // The island is a big transparent surface with looping mascot, cover and
  // wave animations. While it is not on screen (browser tab or window hidden,
  // fullscreen app in front) those loops only burn GPU time, so a data
  // attribute lets island.css pause every animation.
  const [documentHidden, setDocumentHidden] = useState(() => document.hidden);
  useLayoutEffect(() => {
    applyMotionTokens();
  }, []);
  useEffect(() => {
    const onVisibility = () => setDocumentHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  const appHidden = documentHidden || fullscreenHidden;
  const ai = useAiQuota();
  const reloadAiQuota = ai.reload;
  const pinnedAi = ai.accounts.find((account) => account.pinned);
  const pinnedAiResult = pinnedAi ? ai.results[pinnedAi.id] : undefined;
  const [selectedAiId, setSelectedAiId] = useState("");
  const selectedAi =
    ai.accounts.find((account) => account.id === selectedAiId) ??
    pinnedAi ??
    ai.accounts[0];
  const selectedAiResult = selectedAi ? ai.results[selectedAi.id] : undefined;
  const selectedItems = selectedAiResult?.quota?.items ?? [];
  const selectedRings = quotaRings(selectedItems);
  const [copyStatus, setCopyStatus] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [mailIndex, setMailIndex] = useState(0);
  const [appearance, setAppearance] = useState(defaultAppearance);
  const [taskbarActive, setTaskbarActive] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [whiteNoiseMutedFor, setWhiteNoiseMutedFor] = useState<
    (typeof appearance)["whiteNoise"] | null
  >(null);
  const whiteNoiseMuted =
    appearance.whiteNoise !== "none" &&
    whiteNoiseMutedFor === appearance.whiteNoise;
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  // The tray owns DND. Delayed full appearance events must not roll it back.
  const [nativeDnd, setNativeDnd] = useState<boolean | null>(null);
  const effectiveDnd = nativeDnd ?? appearance.dndEnabled;
  const visiblePages = useMemo(
    () => visibleIslandPages(appearance),
    [appearance],
  );
  const {
    recent: recentMail,
    highlight: mailHighlight,
    dismissHighlight,
  } = useMail({ highlightSeconds: appearance.reminderDisplaySeconds });
  const selectedMail = recentMail[Math.min(mailIndex, recentMail.length - 1)];
  const capsuleMail = recentMail[0];
  const visibleCapsuleMail =
    capsuleMail && effectiveDnd
      ? { ...capsuleMail, code: null, subject: t("新邮件") }
      : (capsuleMail ?? null);
  const capsuleCopied =
    !!capsuleMail?.code &&
    copyStatus?.code === capsuleMail.code &&
    copyStatus.message === t("已复制");
  const mailKey = capsuleMail
    ? `${capsuleMail.accountId}|${capsuleMail.subject}|${capsuleMail.code ?? ""}`
    : "";
  const currentCopyStatus =
    selectedMail?.code === copyStatus?.code ? copyStatus?.message : "";
  const {
    notice,
    system,
    devices,
    notifications,
    messages,
    messageAttention,
    messageArrival,
    acknowledgeMessages,
    clearOpenedMessages,
    clearNotifications,
    clearMessages,
  } = useSystemNotice({
    notificationSeconds: appearance.noticeDisplaySeconds,
    sources: appearance.notificationSources,
    statusFilters: appearance.statusNoticeFilters,
    blockedApps: appearance.notificationBlockedApps,
    dndEnabled: effectiveDnd,
  });
  // The capsule's message mark aggregates every watched source: it shows the
  // latest arrival's icon while any source still waits to be viewed.
  const messageAttentionSources = (["wechat", "qq"] as const).filter(
    (source) => messageAttention[source] !== null,
  );
  // The mark shows the icon of the source that arrived last.
  const latestMessageSource = messageAttentionSources.length
    ? messageAttentionSources.reduce((a, b) =>
        messageArrival[b] >= messageArrival[a] ? b : a,
      )
    : undefined;
  const [largeDisplay, setLargeDisplay] = useState(isLargeDisplay);
  const [idleWidth, setIdleWidth] = useState<number | null>(null);
  const [mediaWidth, setMediaWidth] = useState<number | null>(null);
  useEffect(() => watchDisplayTier(setLargeDisplay), []);
  const {
    timer,
    minutes,
    setMinutes,
    seconds,
    setSeconds,
    durationError,
    setDurationError,
    lastDuration,
    timerMode,
    countdownOpen,
    setCountdownOpen,
    countdowns,
    countdownId,
    pomodoro,
    pomodoroProgress,
    customTimerOpen,
    setCustomTimerOpen,
    now,
    isPomodoroMode,
    timerModeLabel,
    durationCountdowns,
    remaining,
    startTimer,
    startManualTimer,
    resetTimer,
    beginFocus,
    beginBreak,
    startCountdown,
    presetMilliseconds,
    pauseOrResumeTimer,
    extendOneMinute,
  } = useIslandTimer(appHidden);
  const dailyStats = useDailyStats(30);
  const todayStat = dailyStats.stats.find(
    (stat) => stat.day === dailyStats.today,
  );
  const todayWater = todayStat?.waterMl ?? 0;
  const todayPomodoros =
    todayStat?.pomodoros ?? pomodoroProgress.completedToday;
  const todayFocusMinutes = Math.floor((todayStat?.focusSeconds ?? 0) / 60);
  const focusDays = focusStreak(dailyStats.stats, dailyStats.today);
  const todaySedentaryBreaks = todayStat?.sedentaryBreaks ?? 0;
  const {
    water,
    waterReminder,
    setWaterReminder,
    waterAdded,
    waterAddedMl,
    waterLogged,
    customWaterOpen,
    setCustomWaterOpen,
    customWaterMl,
    setCustomWaterMl,
    waterError,
    setWaterError,
    drinkWater,
    snoozeWater,
    waterTimerState,
  } = useIslandWater(
    todayWater,
    now,
    appearance.language,
    appearance.reminderDisplaySeconds,
  );
  const {
    sedentary,
    lastBreakAt,
    sedentaryReminder,
    setSedentaryReminder,
    sedentaryAdded,
    sedentaryLogged,
    sedentaryError,
    setSedentaryError,
    standNow,
    snoozeSedentary,
    sedentaryWidgetState,
  } = useIslandSedentary(
    now,
    appearance.reminderDisplaySeconds,
    todaySedentaryBreaks,
  );
  const mediaState = useIslandMedia(appHidden);
  const { media, mediaKey, artwork, mediaPosition, currentLyric } = mediaState;
  const [mediaBadge, setMediaBadge] = useState<MediaBadge>("quota");
  const [activeTab, setActiveTab] = useState<IslandTab>("timer");
  const [pageDirection, setPageDirection] =
    useState<PageTransitionDirection>("none");
  const effectiveTab = resolveActiveTab(activeTab, visiblePages);
  const effectivePageDirection: PageTransitionDirection =
    activeTab === effectiveTab ? pageDirection : "none";
  const [error, setError] = useState("");
  // Failure banners are hints, not persistent states; a fresh error restarts
  // the window, and clearing it frees the capsule for the next message.
  useEffect(() => {
    if (!error) return;
    const timeout = window.setTimeout(() => setError(""), 6_000);
    return () => window.clearTimeout(timeout);
  }, [error]);
  // Hidden WeChat messages use only the attention icon; other hidden
  // notifications still show the app name with a generic label.
  const noticePolicy = notificationDisplayPolicy(notice?.source, appearance);
  const effectiveNoticeShowText = noticePolicy.showText && !effectiveDnd;
  const displayNotice =
    notice &&
    notice.kind === "notification" &&
    (effectiveDnd ||
      !shouldShowNotificationFlash(notice.source, effectiveNoticeShowText))
      ? null
      : notice && notice.kind === "notification" && !effectiveNoticeShowText
        ? { ...notice, value: t("新通知") }
        : notice;
  const display = selectIslandDisplay({
    timer: timer.status,
    mail: !!(mailHighlight && recentMail.length),
    notice: !!displayNotice,
    water: waterReminder,
    waterLogged,
    sedentary: sedentaryReminder,
    sedentaryLogged,
    // Paused media stays in the panel but gives the island back. When island
    // lyrics are off, music only appears through the idle music widget.
    media: !!(media?.title && media.playing && appearance.islandLyrics),
  });
  // Reminder-aware chrome: the capsule pops once when a reminder arrives and
  // keeps a colour-coded breathing ring until it is acknowledged. Forwarded
  // notifications are their own kind so they can auto-expand on their own
  // switch, while volume and brightness notices never do.
  const alertKind = alertKindFor(display, displayNotice?.kind);
  const alertToken = alertTokenFor(
    alertKind,
    mailKey,
    displayNotice?.label ?? "",
    displayNotice?.value ?? "",
    displayNotice?.eventId,
  );
  useEffect(() => {
    void invoke("set_fullscreen_avoid", {
      enabled: appearance.fullscreenAvoid,
    }).catch(() => {});
  }, [appearance.fullscreenAvoid]);
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<boolean>(
      "fullscreen-changed",
      ({ payload }) => {
        if (!active) return;
        setFullscreenHidden(!!payload);
        if (payload) setContextMenu(null);
      },
      { target: "island" },
    )
      .then((dispose) => {
        if (active) unlisten = dispose;
        else dispose();
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);
  const peekEnabled =
    appearance.islandMascotPlacement !== "inline" &&
    appearance.idleWidgets.includes("mascot");
  const {
    expanded,
    transitioning,
    passiveExpansion,
    panel,
    notePageSwitch,
    handleToggleClick,
    cancelAutoCollapse,
    cancelHoverExpand,
    scheduleAutoCollapse,
    releaseReminderHold,
    handlePanelEnter,
    handlePanelLeave,
    beginDrag,
    moveDrag,
    endDrag,
    toggleExpanded,
  } = useExpandCollapse({
    expandTrigger: appearance.expandTrigger,
    autoCollapseSeconds: appearance.autoCollapseSeconds,
    reminderAutoExpand: appearance.reminderAutoExpand && !effectiveDnd,
    noticeAutoExpand: noticePolicy.expand && !effectiveDnd,
    noticeDisplaySeconds: noticePolicy.seconds,
    reminderDisplaySeconds: appearance.reminderDisplaySeconds,
    fullscreenSuppressed: fullscreenHidden,
    scale: appearance.scale,
    taskbarMode: taskbarActive,
    peekEnabled,
    openReminderPage,
    onError: (message) => setError(message),
    alertToken,
    alertKind,
    blockHoverExpand:
      !!contextMenu || shouldBlockHoverExpansion(display, displayNotice?.kind),
    pinned,
    extraBoundsRef: contextMenuRef,
    extraBoundsActive: contextMenu !== null,
  });
  const effectivePinned = expanded && pinned;
  // Bidirectional DND sync with tray menu and settings window.
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    let received = false;
    void listen<boolean>("dnd-changed", ({ payload }) => {
      received = true;
      if (active) setNativeDnd(payload);
    })
      .then(async (dispose) => {
        if (!active) return dispose();
        unlisten = dispose;
        const current = await invoke<boolean>("get_dnd_mode");
        if (active && !received) setNativeDnd(current);
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);
  function toggleDnd(next?: boolean) {
    const enabled = next ?? !effectiveDnd;
    if (!isTauri()) setNativeDnd(enabled);
    if (isTauri()) {
      void invoke("set_dnd_mode", { enabled }).catch(() => {
        setError(t("操作失败，请重试"));
      });
    }
  }
  async function toggleMicMute() {
    if (!isTauri()) return;
    try {
      await invoke<boolean>("toggle_microphone_mute");
    } catch {
      setError(t("无法切换麦克风静音"));
    }
  }
  // Sound cues on rising edges (timer finish, water/sedentary reminder).
  const prevTimerStatusRef = useRef(timer.status);
  useEffect(() => {
    const previous = prevTimerStatusRef.current;
    prevTimerStatusRef.current = timer.status;
    if (
      previous === "running" &&
      timer.status === "finished" &&
      shouldPlaySoundCue(appearance.soundEnabled, effectiveDnd)
    ) {
      playReminderCue(
        isPomodoroMode ? "pomodoro" : "countdown",
        appearance.soundVolume,
      );
    }
  }, [
    timer.status,
    isPomodoroMode,
    appearance.soundEnabled,
    appearance.soundVolume,
    effectiveDnd,
  ]);
  const prevWaterReminderRef = useRef(waterReminder);
  useEffect(() => {
    const previous = prevWaterReminderRef.current;
    prevWaterReminderRef.current = waterReminder;
    if (
      !previous &&
      waterReminder &&
      shouldPlaySoundCue(appearance.soundEnabled, effectiveDnd)
    ) {
      playReminderCue("water", appearance.soundVolume);
    }
  }, [
    waterReminder,
    appearance.soundEnabled,
    appearance.soundVolume,
    effectiveDnd,
  ]);
  const prevSedentaryReminderRef = useRef(sedentaryReminder);
  useEffect(() => {
    const previous = prevSedentaryReminderRef.current;
    prevSedentaryReminderRef.current = sedentaryReminder;
    if (
      !previous &&
      sedentaryReminder &&
      shouldPlaySoundCue(appearance.soundEnabled, effectiveDnd)
    ) {
      playReminderCue("sedentary", appearance.soundVolume);
    }
  }, [
    sedentaryReminder,
    appearance.soundEnabled,
    appearance.soundVolume,
    effectiveDnd,
  ]);
  // Pomodoro white noise follows active focus sessions and stops cleanly on pause/finish/DND/unmount.
  const whiteNoiseRunning = isWhiteNoiseActive(
    appearance.whiteNoise,
    timer.status,
    timerMode,
    effectiveDnd,
    whiteNoiseMuted,
  );
  useEffect(() => {
    setWhiteNoise(
      appearance.whiteNoise,
      whiteNoiseRunning,
      appearance.soundVolume,
    );
  }, [appearance.whiteNoise, whiteNoiseRunning, appearance.soundVolume]);
  useEffect(() => () => stopWhiteNoise(), []);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void invoke("set_taskbar_mode", {
      enabled: appearance.taskbarMode,
      monitorId: appearance.targetMonitorId ?? "",
    })
      .then(() => {
        if (active) setTaskbarActive(appearance.taskbarMode);
      })
      .catch(() => {
        if (active) {
          setTaskbarActive(false);
          setError(t("无法放置到任务栏，请检查任务栏位置和灵动岛大小。"));
        }
      });
    return () => {
      active = false;
    };
  }, [appearance.taskbarMode, appearance.targetMonitorId]);
  // Global hotkeys re-apply whenever the switches change; combos another
  // program already holds come back as failures and are surfaced in settings.
  useEffect(() => {
    void invoke("apply_hotkeys", {
      config: buildHotkeyPayload({
        hotkeyFocus: appearance.hotkeyFocus,
        hotkeyWater: appearance.hotkeyWater,
        hotkeyIsland: appearance.hotkeyIsland,
        hotkeyMicMute: appearance.hotkeyMicMute,
        hotkeyDnd: appearance.hotkeyDnd,
      }),
    }).catch(() => {});
  }, [
    appearance.hotkeyFocus,
    appearance.hotkeyWater,
    appearance.hotkeyIsland,
    appearance.hotkeyMicMute,
    appearance.hotkeyDnd,
  ]);
  // Notification forwarding follows the settings switch; the island applies
  // the runtime flag on every change, including startup.
  useEffect(() => {
    void invoke("set_notification_forwarding", {
      enabled: appearance.forwardNotifications,
    }).catch(() => {});
  }, [appearance.forwardNotifications]);
  // The Rust side snaps the capsule to the monitor top on drag release; the
  // static reads this switch so the behaviour follows the settings live.
  useEffect(() => {
    void invoke("set_island_snap_top", {
      enabled: appearance.snapToTop,
    }).catch(() => {});
  }, [appearance.snapToTop]);
  useEffect(() => {
    // Every watched source owns its scan toggle; unknown sources silently
    // no-op until their Rust command exists.
    for (const source of ["wechat", "qq"] as const) {
      const command =
        source === "wechat"
          ? "set_wechat_notifications"
          : "set_qq_notifications";
      void invoke(command, {
        enabled: appearance.notificationSources[source].enabled,
      }).catch(() => {});
    }
  }, [appearance.notificationSources]);
  // Hotkey actions must read the latest state, so the dispatch lives in a
  // per-render ref while the listener registers only once.
  const hotkeyDispatch = useRef<(action: string) => void>(() => {});
  useEffect(() => {
    hotkeyDispatch.current = (action: string) => {
      if (action === "focus") {
        if (timer.status === "idle") beginFocus(pomodoro.focusMinutes * 60_000);
        else if (timer.status === "finished") resetTimer();
        else pauseOrResumeTimer();
      } else if (action === "water") {
        void drinkWater(water.cupMl);
      } else if (action === "island") {
        // The pointer is wherever it was; engagement starts on first touch.
        if (expanded) setPinned(false);
        void toggleExpanded(false, false);
      } else if (action === "micMute") {
        void toggleMicMute();
      } else if (action === "dnd") {
        toggleDnd();
      }
    };
  });
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<string>(
      "global-hotkey",
      ({ payload }) => {
        if (active) hotkeyDispatch.current(payload);
      },
      { target: "island" },
    )
      .then((dispose) => {
        if (active) unlisten = dispose;
        else dispose();
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);
  const detailsRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // Passive reminders must leave the foreground application alone.
    if (!expanded || passiveExpansion) return;
    detailsRef.current?.focus({ preventScroll: true });
  }, [expanded, passiveExpansion]);
  const deviceState = useAudioDevices(expanded && effectiveTab === "device");
  function selectPage(tab: IslandTab, explicitDirection?: "next" | "prev") {
    const resolved = resolveActiveTab(tab, visiblePages);
    setPageDirection(
      pageTransitionDirection(
        effectiveTab,
        resolved,
        visiblePages,
        explicitDirection,
      ),
    );
    setActiveTab(resolved);
    notePageSwitch();
    if (resolved === "messages") {
      for (const source of ["wechat", "qq"] as const) {
        acknowledgeMessages(source, messageAttention[source]?.id ?? null);
      }
    }
    if (resolved === "mail") {
      setMailIndex(0);
      setCopyStatus(null);
    }
  }
  function cyclePage(direction: 1 | -1) {
    if (visiblePages.length === 0) return;
    const index = Math.max(0, visiblePages.indexOf(effectiveTab));
    const next =
      (index + direction + visiblePages.length) % visiblePages.length;
    selectPage(visiblePages[next], direction > 0 ? "next" : "prev");
  }
  function handleTabKey(event: React.KeyboardEvent, index: number) {
    const count = visiblePages.length;
    if (count === 0) return;
    let next: number;
    let direction: "next" | "prev" | undefined;
    switch (event.key) {
      case "ArrowLeft":
        next = (index + count - 1) % count;
        direction = "prev";
        break;
      case "ArrowRight":
        next = (index + 1) % count;
        direction = "next";
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const tab = visiblePages[next];
    selectPage(tab, direction);
    document
      .getElementById(`island-tab-${tab}`)
      ?.focus({ preventScroll: true });
  }
  const lastPageWheel = useRef(0);
  function handlePageWheel(event: React.WheelEvent) {
    if (!expanded) return;
    const target = event.target as HTMLElement;
    // Sliders and text fields keep their own wheel behaviour.
    if (
      target.closest(
        "input, textarea, select, .island-notice-text, .countdown-list",
      )
    )
      return;
    if (Math.abs(event.deltaY) < 6) return;
    if (event.timeStamp - lastPageWheel.current < 260) return;
    lastPageWheel.current = event.timeStamp;
    cyclePage(event.deltaY > 0 ? 1 : -1);
  }
  const lastVolumeWheel = useRef(0);
  function handleCapsuleWheel(event: React.WheelEvent) {
    if (expanded || !appearance.scrollVolumeEnabled || contextMenu) return;
    if (Math.abs(event.deltaY) < 4) return;
    if (event.timeStamp - lastVolumeWheel.current < 120) return;
    lastVolumeWheel.current = event.timeStamp;
    if (isTauri()) {
      void invoke<number>("adjust_system_volume", {
        delta: event.deltaY < 0 ? 4 : -4,
      }).catch(() => {});
    }
  }
  // Opening the quota page pulls fresh numbers instead of showing up to two
  // minutes of stale data.
  useEffect(() => {
    if (expanded && effectiveTab === "ai") void reloadAiQuota();
  }, [expanded, effectiveTab, reloadAiQuota]);
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    let receivedUpdate = false;
    async function start() {
      try {
        const dispose = await listen<unknown>(
          "appearance-changed",
          ({ payload }) => {
            try {
              const next = parseAppearance(payload);
              receivedUpdate = true;
              if (active) {
                // Sync the string table before the render this triggers, so
                // t() calls already see the new language.
                setLanguage(next.language);
                setAppearance(next);
                // Size changes go through the native window scale; the value
                // saved at startup was already applied by the Rust setup.
                void invoke("apply_island_scale", { scale: next.scale }).catch(
                  () => {},
                );
              }
            } catch (error) {
              console.error("Invalid appearance update", error);
            }
          },
        );
        if (!active) {
          dispose();
          return;
        }
        unlisten = dispose;
        const stored = await loadAppearance();
        if (active && !receivedUpdate) {
          setLanguage(stored.language);
          setAppearance(stored);
        }
      } catch (error) {
        console.error("Unable to initialize island settings", error);
      }
    }
    void start();
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);
  async function run(command: string) {
    try {
      await invoke(command);
    } catch {
      setError(t("操作失败，请重试"));
    }
  }
  async function openChatApp(source: "wechat" | "qq") {
    const command = source === "wechat" ? "open_wechat" : "open_qq";
    const viewedId = messageArrival[source];
    try {
      await invoke(command);
      clearOpenedMessages(source, viewedId);
    } catch (error) {
      console.error("Unable to open chat application", error);
      setError(
        source === "wechat"
          ? t("无法打开微信，请确认微信已运行并允许切换窗口。")
          : t("无法打开QQ，请确认QQ已运行并允许切换窗口。"),
      );
    }
  }
  // Reminder capsules carry their own destination, so opening the panel from
  // one (by click or by hover) must land on that page instead of the last tab.
  function openReminderPage(acknowledge = true) {
    if (expanded) return;
    setPageDirection("none");
    if (display === "mail") {
      setActiveTab(resolveActiveTab("mail", visiblePages));
      setMailIndex(0);
      setCopyStatus(null);
      // A user opening the panel counts as handling the reminder; an
      // automatic expansion must keep it alive.
      if (acknowledge) dismissHighlight();
    } else if (display === "water" || display === "waterLogged") {
      setActiveTab(resolveActiveTab("water", visiblePages));
    } else if (display === "sedentary" || display === "sedentaryLogged") {
      setActiveTab(resolveActiveTab("sedentary", visiblePages));
    } else if (display === "notice" && displayNotice?.kind === "notification") {
      const source = displayNotice.source;
      const target =
        source === "wechat" || source === "qq" ? "messages" : "notice";
      setActiveTab(resolveActiveTab(target, visiblePages));
      if (acknowledge && (source === "wechat" || source === "qq")) {
        acknowledgeMessages(source, messages[source][0]?.id ?? null);
      }
    } else if (display === "finished") {
      setActiveTab(resolveActiveTab("timer", visiblePages));
    }
  }
  const escapePending = useRef(false);
  const collapseFromKeyboard = useEffectEvent(() => {
    if (!expanded) return;
    setPinned(false);
    if (transitioning) {
      escapePending.current = true;
      return;
    }
    void toggleExpanded().then((collapsed) => {
      if (collapsed && !passiveExpansion)
        toggleRef.current?.focus({ preventScroll: true });
    });
  });
  useEffect(() => {
    // The native transition rejects toggles until the opening morph finishes.
    if (!transitioning && escapePending.current) {
      escapePending.current = false;
      collapseFromKeyboard();
    }
  }, [transitioning]);
  const onEscape = useEffectEvent(() => {
    if (alertKind === "timer") resetTimer();
    else if (alertKind === "mail") dismissHighlight();
    else if (alertKind === "water") setWaterReminder(false);
    else if (alertKind === "sedentary") setSedentaryReminder(false);
    collapseFromKeyboard();
  });
  const onNumberShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      !expanded ||
      contextMenu ||
      event.repeat ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    ) {
      return;
    }
    if (
      isEditableTarget(event.target) ||
      isEditableTarget(document.activeElement)
    ) {
      return;
    }
    const target = tabForNumberKey(event.key, visiblePages);
    if (!target) return;
    event.preventDefault();
    selectPage(target);
  });
  useEffect(() => {
    if (!expanded && !alertKind) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.repeat) onEscape();
      else if (expanded) onNumberShortcut(event);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, alertKind]);

  const waterPercentToday = waterPercent(todayWater, water.goalMl);
  const waterCupsToday = waterCups(todayWater, water.cupMl);
  const waterToneValue = waterTone(todayWater, water.goalMl);
  const waterToneColor = waterToneColors[waterToneValue];
  const sedentaryWidget = sedentaryWidgetState();
  const sedentarySitting = sedentaryWidget?.minutes ?? 0;
  const sedentaryToneValue = sedentaryTone(
    lastBreakAt,
    now,
    sedentary.reminderMinutes,
  );
  const sedentaryToneColor = sedentaryToneColors[sedentaryToneValue];
  // The mail capsule needs a little more room for the account line.
  // Only the capsule grows with the size setting; type stays the same.
  // Only real playback earns the music widget; the settings preview supplies
  // its own sample tracks when no data is passed.
  const musicTitle = media?.playing ? media.title : null;
  const musicArtist = media?.artist || t("未知艺术家");
  const musicArtwork = mediaState.mediaArtwork;
  const idleMusic = useMemo(
    () =>
      musicTitle
        ? { title: musicTitle, artist: musicArtist, artwork: musicArtwork }
        : null,
    [musicTitle, musicArtist, musicArtwork],
  );
  const connectedBluetooth =
    devices?.bluetooth?.find((device) => device.battery !== null) ?? null;
  const islandCountdown =
    countdowns.items.find((item) => item.id === countdowns.islandId) ?? null;
  const dateCountdowns = useMemo(
    () => countdowns.items.filter((item) => item.kind === "date"),
    [countdowns.items],
  );
  const idleCountdown = idleCountdownView(
    islandCountdown,
    timerMode,
    countdownId,
    timer,
    now,
  );
  const perfSummary = useMemo(
    () => (system ? perfWidgetSummary(system) : null),
    [system],
  );
  const idleData: IdleData = {
    quota:
      pinnedAi && pinnedAiResult?.quota
        ? { provider: pinnedAi.provider, items: pinnedAiResult.quota.items }
        : null,
    water: { percent: waterPercentToday },
    pomodoros: todayPomodoros,
    music: idleMusic,
    battery:
      system?.battery != null
        ? { percent: system.battery, charging: !!system.charging }
        : null,
    focusMinutes: todayFocusMinutes,
    streak: focusDays,
    volume:
      system?.volume != null
        ? { percent: system.volume, muted: !!system.muted }
        : null,
    bluetooth:
      connectedBluetooth && connectedBluetooth.battery !== null
        ? { name: connectedBluetooth.name, battery: connectedBluetooth.battery }
        : null,
    waterTimer: waterTimerState(),
    countdown: idleCountdown,
    sedentary: sedentaryWidget,
    perf: perfSummary,
    pomodoroCycle: {
      done: Math.min(pomodoroProgress.cycle, pomodoro.longBreakEvery),
      total: pomodoro.longBreakEvery,
    },
  };
  const mascotReaction = useMascotReaction(
    {
      // A loaded day with no record is a zero baseline, including the first
      // drink logged from the settings window.
      waterMl: dailyStats.ready ? todayWater : null,
      waterActions: waterAdded,
      pomodoros: dailyStats.ready ? (todayStat?.pomodoros ?? 0) : null,
      focusFinished: timer.status === "finished" && timerMode === "focus",
      countdownReached: idleCountdown?.reached ?? null,
      sedentaryOver: sedentaryWidget?.over ?? null,
    },
    !expanded &&
      !appHidden &&
      (peekEnabled || display === "idle" || display === "media"),
    appearance.islandMascot === "golden" ? 4_000 : 8_000,
  );
  useIslandPeek(
    panel,
    peekEnabled && !expanded && !appHidden,
    appearance.islandMascot,
    mascotReaction ?? (media?.playing ? "listening" : "idle"),
    appearance.islandMascotPlacement,
  );
  // Change-tier idle widgets speak briefly after their value moves. Volume
  // keys follow every adjustment; battery speaks on plug/unplug and when the
  // charge crosses into the low state, ignoring slow discharge creep.
  const streakKey = String(focusDays);
  const idleChangeKeys = useMemo<IdleChangeKeys>(
    () => ({
      volume:
        system?.volume != null
          ? `${system.volume}-${system.muted ? 1 : 0}`
          : null,
      battery:
        system?.battery != null
          ? `${system.charging ? 1 : 0}-${system.battery <= 20 ? 1 : 0}`
          : null,
      bluetooth: devices?.bluetooth
        ? JSON.stringify(
            devices.bluetooth.map((device) => [device.id, device.battery]),
          )
        : null,
      focus: `${todayFocusMinutes}`,
      streak: streakKey,
      perf: perfSummary ? (perfSummary.highLoad ? "high" : "normal") : null,
    }),
    [system, devices, todayFocusMinutes, streakKey, perfSummary],
  );
  const idleChangeShownAt = useIdleChanges(idleChangeKeys);
  // The media capsule has one spare slot: cycle it at random between the
  // pomodoro cycle, today's water and the pinned quota ring.
  const mediaBadgePool: MediaBadge[] =
    idleData.quota && quotaRings(idleData.quota.items).length > 0
      ? ["pomodoro", "water", "quota"]
      : ["pomodoro", "water"];
  const mediaBadgeKey = mediaBadgePool.join(",");
  const mediaBadgeShown = mediaBadgePool.includes(mediaBadge)
    ? mediaBadge
    : mediaBadgePool[0];
  const pomodoroBadgePercent = Math.round(
    Math.min(1, pomodoroProgress.cycle / pomodoro.longBreakEvery) * 100,
  );
  const pomodoroBadgeColor =
    timerMode === "focus"
      ? "#ff7d6e"
      : timerMode === "break"
        ? "#79d6a3"
        : "#7fb8f2";
  useEffect(() => {
    if (appHidden || display !== "media") return;
    const pool = mediaBadgeKey.split(",") as MediaBadge[];
    const timer = window.setInterval(() => {
      setMediaBadge((current) => {
        const next = pool.filter((item) => item !== current);
        return next[Math.floor(Math.random() * next.length)] ?? current;
      });
    }, 6000);
    return () => window.clearInterval(timer);
  }, [display, mediaBadgeKey, appHidden]);
  // Idle capsules shrink to their measured content; a numeric width lets the
  // panel animate smoothly into the expanded layout. Resolution scaling is
  // applied natively (webview zoom), so these widths stay in base CSS pixels.
  const showMessageAttention =
    !expanded &&
    messageAttentionSources.length > 0 &&
    (display === "idle" || display === "media" || display === "timer");
  const messageIndicatorWidth = showMessageAttention
    ? 30 * messageAttentionSources.length
    : 0;
  const showMicIndicator =
    !expanded &&
    Boolean(system?.micActive || system?.micMuted) &&
    (display === "idle" || display === "media" || display === "timer");
  const micIndicatorWidth = showMicIndicator ? 24 : 0;
  const showDndBadge =
    !expanded &&
    effectiveDnd &&
    (display === "idle" || display === "media" || display === "timer");
  const dndBadgeWidth = showDndBadge ? 18 : 0;
  const rightIndicatorWidth = messageIndicatorWidth + micIndicatorWidth;
  const capsuleReservedWidth = rightIndicatorWidth + dndBadgeWidth;
  const timerRatio = timerProgress(timer, lastDuration, now);
  const edgeProgress = capsuleProgressInfo({
    expanded,
    timerStatus: timer.status,
    timerMode,
    timerRatio,
    mediaPlaying: Boolean(media?.playing),
    mediaPosition,
    mediaDuration: media?.durationSeconds ?? null,
    mediaAmbient: mediaState.mediaAmbient,
  });
  const roomyReminder =
    display === "water" ||
    display === "waterLogged" ||
    display === "sedentary" ||
    display === "sedentaryLogged" ||
    display === "mail" ||
    display === "finished" ||
    (display === "notice" && displayNotice?.kind === "notification");
  const panelWidth = expanded
    ? 340
    : roomyReminder
      ? display === "notice"
        ? 356
        : 316
      : display === "idle"
        ? idleWidth === null
          ? "fit-content"
          : Math.min(IDLE_PANEL_MAX_WIDTH, idleWidth + 2 + capsuleReservedWidth)
        : display === "media" && mediaWidth !== null
          ? Math.min(356, mediaWidth + 2 + capsuleReservedWidth)
          : largeDisplay
            ? 240 + capsuleReservedWidth
            : 232 + capsuleReservedWidth;
  // The banner lane adds 34px; the layout cap keeps the tallest panel inside
  // the 320px island viewport instead of clipping the pager.
  const deviceHasHint =
    deviceState.devices !== null &&
    (!!deviceState.feedback || deviceState.failed);
  const devicePanelHeight =
    deviceLayout(deviceState.devices).panelHeight +
    (deviceHasHint ? DEVICE_HINT_HEIGHT : 0);
  // Keep the current page in place and offer a banner for new notifications.
  const panelHasBanner =
    expanded &&
    display === "notice" &&
    !!displayNotice &&
    (displayNotice.kind !== "notification" ||
      effectiveTab !==
        (displayNotice.source === "wechat" || displayNotice.source === "qq"
          ? "messages"
          : "notice"));
  function toggleIslandLyrics() {
    const next = !appearance.islandLyrics;
    setAppearance((current) => ({ ...current, islandLyrics: next }));
    if (isTauri()) {
      void emitTo("main", "island-lyrics-changed", next).catch(() => {});
    }
  }
  async function copyCode(code: string, expiresAt: number) {
    if (Date.now() >= expiresAt) {
      setCopyStatus({ code, message: t("已过期") });
      return;
    }
    try {
      await invoke("copy_mail_code", { code });
      setCopyStatus({ code, message: t("已复制") });
      // Let the check mark land before the capsule returns to its normal state.
      window.setTimeout(dismissHighlight, 900);
    } catch {
      setCopyStatus({ code, message: t("复制失败") });
    }
  }
  // Copy feedback is transient; the button falls back to "复制".
  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);
  return (
    <div
      className={`desktop-island ${expanded ? "is-expanded" : ""} ${timer.status === "finished" ? "timer-finished" : ""}`}
      style={islandColorStyle(appearance)}
      data-placement={taskbarActive ? "taskbar" : "desktop"}
      data-shape={appearance.expandedShape}
      data-accent={appearance.islandAccent}
      data-idle-style={!expanded ? appearance.idleStyle : undefined}
      data-display={!expanded ? display : undefined}
      data-glass={appearance.islandMaterial === "glass" ? "on" : undefined}
      data-peek={peekEnabled && !expanded ? "on" : undefined}
      data-app-hidden={appHidden || undefined}
      data-page={expanded ? effectiveTab : undefined}
      data-dnd={effectiveDnd ? "on" : undefined}
    >
      <ReminderBeam
        enabled={!!alertKind && appearance.reminderStyle === "beam"}
      >
        <div
          ref={panel}
          className={`island-panel ${display === "notice" ? "is-notice" : ""} ${panelHasBanner ? "has-banner" : ""} ${rightIndicatorWidth > 0 ? "has-message-attention" : ""} ${showDndBadge ? "has-dnd-badge" : ""} ${expanded && effectiveTab === "music" && mediaState.mediaAmbient ? "has-media-ambient" : ""} ${display === "water" ? `is-water-reminder tone-${waterToneValue}` : ""} ${display === "sedentary" ? "is-sedentary-reminder" : ""}`}
          data-alert={alertKind ?? undefined}
          data-roomy-reminder={!expanded && roomyReminder ? "true" : undefined}
          data-notice-source={displayNotice?.source}
          data-reminder={alertKind ? appearance.reminderStyle : undefined}
          style={
            {
              width: panelWidth,
              // Right-edge accessories (mic privacy + message marks) share a reserved lane.
              ...(rightIndicatorWidth > 0
                ? { "--attention-reserve": `${rightIndicatorWidth}px` }
                : {}),
              ...(showDndBadge
                ? { "--left-badge-reserve": `${dndBadgeWidth}px` }
                : {}),
              // Water and per-source message flashes drive the alert colour
              // from data; everything else uses the stylesheet defaults.
              ...(alertKind === "water"
                ? { "--alert-color": waterToneColor }
                : {}),
              ...(expanded && effectiveTab === "device"
                ? { "--panel-h": `${devicePanelHeight}px` }
                : {}),
              ...(expanded &&
              effectiveTab === "music" &&
              mediaState.mediaAmbient
                ? { "--media-ambient": mediaState.mediaAmbient }
                : {}),
            } as CSSProperties
          }
          onWheel={handleCapsuleWheel}
          onContextMenu={(event) => {
            event.preventDefault();
            cancelHoverExpand();
            setContextMenu({ x: event.clientX, y: event.clientY });
          }}
          onMouseEnter={handlePanelEnter}
          onMouseLeave={handlePanelLeave}
          onPointerDownCapture={() => {
            cancelHoverExpand();
            releaseReminderHold();
          }}
          onFocusCapture={() => {
            releaseReminderHold();
            cancelAutoCollapse();
          }}
          onBlurCapture={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              scheduleAutoCollapse();
          }}
        >
          {alertKind && appearance.reminderStyle !== "beam" && (
            <span className="island-alert-ring" aria-hidden="true" />
          )}
          {showDndBadge && (
            <span
              className="island-dnd-badge"
              role="img"
              aria-label={t("勿扰模式已开启")}
              title={t("勿扰模式已开启")}
            >
              <Moon size={11} aria-hidden="true" />
            </span>
          )}
          <button
            ref={toggleRef}
            className="island-toggle"
            aria-expanded={expanded}
            aria-label={expanded ? t("收起灵动岛") : t("展开灵动岛")}
            onPointerDown={beginDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onClick={handleToggleClick}
          >
            {expanded ? null : (
              <CapsuleContent
                appearance={appearance}
                display={display}
                displayNotice={displayNotice}
                onWidthChange={setIdleWidth}
                onMediaWidthChange={setMediaWidth}
                idleData={idleData}
                changeShownAt={idleChangeShownAt}
                mascotReaction={mascotReaction}
                reservedWidth={capsuleReservedWidth}
                changeWindowMs={appearance.idleChangeDisplayMinutes * 60_000}
                now={now}
                isPomodoroMode={isPomodoroMode}
                timerStatus={timer.status}
                timerMode={timerMode}
                timerModeLabel={timerModeLabel()}
                timerProgress={timerRatio}
                remaining={remaining}
                water={water}
                waterToneValue={waterToneValue}
                waterToneColor={waterToneColor}
                waterPercentToday={waterPercentToday}
                waterCupsToday={waterCupsToday}
                todayWater={todayWater}
                waterAdded={waterAdded}
                waterAddedMl={waterAddedMl}
                sedentary={sedentary}
                sedentarySitting={sedentarySitting}
                sedentaryAdded={sedentaryAdded}
                todaySedentaryBreaks={todaySedentaryBreaks}
                capsuleMail={visibleCapsuleMail}
                mailKey={mailKey}
                media={media}
                mediaKey={mediaKey}
                artwork={artwork}
                currentLyric={currentLyric}
                mediaPosition={mediaPosition}
                mediaBadgeShown={mediaBadgeShown}
                pomodoroBadgePercent={pomodoroBadgePercent}
                pomodoroBadgeColor={pomodoroBadgeColor}
              />
            )}
          </button>
          {showMicIndicator && (
            <button
              type="button"
              className={`island-mic-indicator ${system?.micMuted ? "is-muted" : "is-live"}`}
              style={{ right: `calc(6px + ${messageIndicatorWidth}px)` }}
              aria-label={
                system?.micMuted ? t("取消麦克风静音") : t("静音麦克风")
              }
              title={system?.micMuted ? t("麦克风已静音") : t("麦克风正在使用")}
              onMouseEnter={cancelHoverExpand}
              onMouseLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.parentElement?.contains(
                    event.relatedTarget,
                  )
                ) {
                  handlePanelEnter();
                }
              }}
              onClick={(event) => {
                event.stopPropagation();
                void toggleMicMute();
              }}
            >
              {system?.micMuted ? (
                <MicOff size={12} aria-hidden="true" />
              ) : (
                <span className="island-mic-dot" aria-hidden="true" />
              )}
            </button>
          )}
          {edgeProgress && (
            <span
              className="capsule-edge-progress"
              aria-hidden="true"
              style={{ "--edge-color": edgeProgress.color } as CSSProperties}
            >
              <span
                className="capsule-edge-progress-fill"
                style={{ transform: `scaleX(${edgeProgress.ratio})` }}
              />
            </span>
          )}
          {showMessageAttention &&
            messageAttentionSources.map((source, markIndex) => {
              const attention = messageAttention[source];
              if (!attention) return null;
              const label = messageLabel(source, attention.preview);
              return (
                <button
                  key={source}
                  type="button"
                  className={`island-wechat-attention ${source === "qq" ? "is-qq" : ""}`}
                  // Marks flow leftwards from the capsule's right edge; the
                  // base style pins the first one at right: 4px.
                  style={{ right: `calc(4px + ${markIndex * 30}px)` }}
                  aria-label={label}
                  title={label}
                  onMouseEnter={cancelHoverExpand}
                  onMouseLeave={(event) => {
                    if (
                      event.relatedTarget instanceof Node &&
                      event.currentTarget.parentElement?.contains(
                        event.relatedTarget,
                      )
                    ) {
                      handlePanelEnter();
                    }
                  }}
                  onClick={() => {
                    // One click: the app's window comes forward and the mark
                    // clears. The island keeps its current state.
                    void openChatApp(source);
                  }}
                >
                  <span
                    className="wechat-attention-mark"
                    key={messageArrival[source]}
                    aria-hidden="true"
                  >
                    {source === "qq" ? (
                      <QQIcon size={18} />
                    ) : (
                      <WechatIcon size={18} />
                    )}
                    <span className="island-wechat-dot" />
                  </span>
                </button>
              );
            })}
          {!expanded && display === "water" && (
            <button
              className={`island-copy island-water-add ${waterToneValue === "low" ? "is-low" : ""}`}
              aria-label={t("喝一杯")}
              title={`${t("喝一杯")}（${water.cupMl} ml）`}
              onClick={() => void drinkWater(water.cupMl)}
            >
              <img
                className="water-drop-sm"
                src={waterDrop}
                alt=""
                draggable={false}
              />
            </button>
          )}
          {!expanded && (display === "water" || display === "sedentary") && (
            <button
              className="island-copy island-snooze"
              aria-label={t("10 分钟后再提醒")}
              title={t("10 分钟后再提醒")}
              onClick={display === "water" ? snoozeWater : snoozeSedentary}
            >
              {t("稍后")}
            </button>
          )}
          {!expanded && display === "sedentary" && (
            <button
              className="island-copy island-sedentary-add"
              aria-label={t("起身一下")}
              title={t("起身一下")}
              onClick={() => void standNow()}
            >
              <img
                className="sedentary-chair-sm"
                src={sedentaryChair}
                alt=""
                draggable={false}
              />
            </button>
          )}
          {!expanded &&
            display === "mail" &&
            !effectiveDnd &&
            capsuleMail?.code && (
              <button
                className={`island-copy has-label ${capsuleCopied ? "is-copied" : ""}`}
                aria-label={capsuleCopied ? t("已复制") : t("复制验证码")}
                title={capsuleCopied ? t("已复制") : t("复制验证码")}
                onClick={() =>
                  void copyCode(capsuleMail.code!, capsuleMail.expiresAt)
                }
              >
                {capsuleCopied ? <Check size={12} /> : <Copy size={12} />}
                <span>{capsuleCopied ? t("已复制") : t("复制")}</span>
              </button>
            )}
          {!expanded && display === "mail" && capsuleMail && (
            <span
              key={`ring-${mailKey}`}
              className="island-mail-ring"
              aria-hidden="true"
            />
          )}
          {panelHasBanner &&
            displayNotice &&
            (displayNotice.kind === "notification" ? (
              <button
                key={displayNotice.eventId}
                type="button"
                className={`system-notice-banner is-actionable ${displayNotice.source === "wechat" ? "is-wechat" : displayNotice.source === "qq" ? "is-qq" : ""}`}
                onClick={() =>
                  selectPage(
                    displayNotice.source === "wechat" ||
                      displayNotice.source === "qq"
                      ? "messages"
                      : "notice",
                  )
                }
                aria-label={`${displayNotice.label} · ${displayNotice.value}`}
              >
                <NoticeIcon
                  kind={displayNotice.kind}
                  source={displayNotice.source}
                />
                <span>{displayNotice.label}</span>
                <strong>{displayNotice.value}</strong>
              </button>
            ) : (
              <div className="system-notice-banner" role="status">
                <NoticeIcon kind={displayNotice.kind} />
                <span>{displayNotice.label}</span>
                <strong>{displayNotice.value}</strong>
              </div>
            ))}
          <div
            ref={detailsRef}
            tabIndex={-1}
            className="island-details"
            aria-hidden={!expanded}
            inert={!expanded}
            onWheel={handlePageWheel}
          >
            <div
              className="island-head"
              onPointerDown={beginDrag}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <span className={`island-page-title is-${effectiveTab}`}>
                {t(
                  ISLAND_PAGES.find((page) => page.id === effectiveTab)
                    ?.label ?? "计时器",
                )}
              </span>
              <span className="island-head-clock">
                {appearance.language === "en-US"
                  ? new Date(now).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      weekday: "short",
                    })
                  : `${new Date(now).getMonth() + 1}月${new Date(now).getDate()}日 ${new Date(now).toLocaleDateString("zh-CN", { weekday: "short" })}`}{" "}
                {new Date(now).toLocaleTimeString(appearance.language, {
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })}
              </span>
              <div className="island-actions">
                {effectiveTab === "music" && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={appearance.islandLyrics}
                    aria-label={t("岛上显示歌词")}
                    title={
                      appearance.islandLyrics
                        ? t("关闭岛上歌词")
                        : t("开启岛上歌词")
                    }
                    className={appearance.islandLyrics ? "is-on" : ""}
                    onClick={toggleIslandLyrics}
                  >
                    {appearance.islandLyrics ? (
                      <Captions size={14} aria-hidden="true" />
                    ) : (
                      <CaptionsOff size={14} aria-hidden="true" />
                    )}
                  </button>
                )}
                {effectiveTab === "ai" && (
                  <button
                    aria-label={t("刷新额度")}
                    title={t("刷新额度")}
                    onClick={() => void ai.reload()}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                  </button>
                )}
                {effectiveTab === "device" && (
                  <button
                    aria-label={t("刷新设备")}
                    title={t("刷新设备")}
                    onClick={() => void deviceState.refresh()}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                  </button>
                )}
                {effectiveTab === "notice" && notifications.length > 0 && (
                  <button
                    aria-label={t("清空通知")}
                    title={t("清空通知")}
                    onClick={clearNotifications}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                )}
                {effectiveTab === "messages" &&
                  (messages.wechat.length > 0 || messages.qq.length > 0) && (
                    <button
                      aria-label={t("清空消息")}
                      title={t("清空消息")}
                      onClick={() => {
                        clearMessages("wechat");
                        clearMessages("qq");
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                <button
                  type="button"
                  aria-pressed={effectiveDnd}
                  aria-label={
                    effectiveDnd ? t("关闭勿扰模式") : t("开启勿扰模式")
                  }
                  title={effectiveDnd ? t("关闭勿扰模式") : t("开启勿扰模式")}
                  className={effectiveDnd ? "is-on is-dnd" : ""}
                  onClick={() => toggleDnd()}
                >
                  <Moon size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-pressed={effectivePinned}
                  aria-label={
                    effectivePinned ? t("取消固定面板") : t("固定面板")
                  }
                  title={effectivePinned ? t("取消固定面板") : t("固定面板")}
                  className={effectivePinned ? "is-on is-pinned" : ""}
                  onClick={() => setPinned((current) => !current)}
                >
                  {effectivePinned ? (
                    <PinOff size={14} aria-hidden="true" />
                  ) : (
                    <Pin size={14} aria-hidden="true" />
                  )}
                </button>
                {/* Without auto-collapse or hover mode, or while pinned, offer a direct collapse button. */}
                {(effectivePinned ||
                  (appearance.expandTrigger !== "hover" &&
                    appearance.autoCollapseSeconds === 0)) && (
                  <button
                    aria-label={t("收起灵动岛")}
                    title={t("收起灵动岛")}
                    onClick={() => {
                      setPinned(false);
                      void toggleExpanded();
                    }}
                  >
                    <ChevronUp size={14} aria-hidden="true" />
                  </button>
                )}
                <button
                  aria-label={t("打开设置")}
                  title={t("打开设置")}
                  onClick={() => void run("open_settings")}
                >
                  <Settings2 size={14} aria-hidden="true" />
                </button>
                <button
                  aria-label={t("退出应用")}
                  title={t("退出应用")}
                  onClick={() => void run("quit_app")}
                >
                  <Power size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div
              className="island-page"
              key={effectiveTab}
              data-direction={effectivePageDirection}
              role="tabpanel"
              id="island-tabpanel"
              aria-labelledby={`island-tab-${effectiveTab}`}
            >
              {effectiveTab === "water" ? (
                <WaterPage
                  water={water}
                  waterPercentToday={waterPercentToday}
                  waterToneValue={waterToneValue}
                  waterToneColor={waterToneColor}
                  waterAdded={waterAdded}
                  waterAddedMl={waterAddedMl}
                  todayWater={todayWater}
                  waterCupsToday={waterCupsToday}
                  customWaterOpen={customWaterOpen}
                  setCustomWaterOpen={setCustomWaterOpen}
                  customWaterMl={customWaterMl}
                  setCustomWaterMl={setCustomWaterMl}
                  waterError={waterError}
                  setWaterError={setWaterError}
                  drinkWater={drinkWater}
                  onSnooze={
                    waterReminder
                      ? () => {
                          snoozeWater();
                          void toggleExpanded();
                        }
                      : undefined
                  }
                />
              ) : effectiveTab === "sedentary" ? (
                <SedentaryPage
                  sedentary={sedentary}
                  sittingMin={sedentarySitting}
                  tone={sedentaryToneValue}
                  toneColor={sedentaryToneColor}
                  sedentaryAdded={sedentaryAdded}
                  todayBreaks={todaySedentaryBreaks}
                  standNow={standNow}
                  onSnooze={
                    sedentaryReminder
                      ? () => {
                          snoozeSedentary();
                          void toggleExpanded();
                        }
                      : undefined
                  }
                  standError={sedentaryError}
                  setStandError={setSedentaryError}
                />
              ) : effectiveTab === "ai" ? (
                <QuotaPage
                  accounts={ai.accounts}
                  selectedAi={selectedAi}
                  selectedAiResult={selectedAiResult}
                  selectedItems={selectedItems}
                  selectedRings={selectedRings}
                  setSelectedAiId={setSelectedAiId}
                  language={appearance.language}
                />
              ) : effectiveTab === "mail" ? (
                <MailPage
                  selectedMail={selectedMail}
                  recentMail={recentMail}
                  mailIndex={mailIndex}
                  setMailIndex={setMailIndex}
                  currentCopyStatus={currentCopyStatus}
                  setCopyStatus={setCopyStatus}
                  copyCode={copyCode}
                />
              ) : effectiveTab === "music" ? (
                <MusicPage mediaState={mediaState} />
              ) : effectiveTab === "device" ? (
                <DevicePage deviceState={deviceState} />
              ) : effectiveTab === "messages" ? (
                <MessagesPage
                  messages={messages}
                  sources={{
                    wechat: {
                      enabled:
                        appearance.notificationSources.wechat.enabled ||
                        appearance.forwardNotifications,
                      showText:
                        appearance.notificationSources.wechat.showText &&
                        !effectiveDnd,
                    },
                    qq: {
                      enabled:
                        appearance.notificationSources.qq.enabled ||
                        appearance.forwardNotifications,
                      showText:
                        appearance.notificationSources.qq.showText &&
                        !effectiveDnd,
                    },
                  }}
                  language={appearance.language}
                  onOpenApp={openChatApp}
                />
              ) : effectiveTab === "notice" ? (
                <NoticePage
                  notifications={notifications}
                  forwardingEnabled={appearance.forwardNotifications}
                  showText={appearance.noticeShowText && !effectiveDnd}
                  language={appearance.language}
                />
              ) : (
                <TimerPage
                  timer={timer}
                  timerMode={timerMode}
                  timerModeLabel={timerModeLabel()}
                  isPomodoroMode={isPomodoroMode}
                  remaining={remaining}
                  minutes={minutes}
                  seconds={seconds}
                  setMinutes={setMinutes}
                  setSeconds={setSeconds}
                  durationError={durationError}
                  setDurationError={setDurationError}
                  lastDuration={lastDuration}
                  customTimerOpen={customTimerOpen}
                  setCustomTimerOpen={setCustomTimerOpen}
                  countdownOpen={countdownOpen}
                  setCountdownOpen={setCountdownOpen}
                  presetMilliseconds={presetMilliseconds()}
                  durationCountdowns={durationCountdowns}
                  dateCountdowns={dateCountdowns}
                  now={now}
                  language={appearance.language}
                  whiteNoise={appearance.whiteNoise}
                  whiteNoiseActive={whiteNoiseRunning}
                  whiteNoiseMuted={whiteNoiseMuted}
                  onToggleWhiteNoise={() =>
                    setWhiteNoiseMutedFor((current) =>
                      current === appearance.whiteNoise
                        ? null
                        : appearance.whiteNoise,
                    )
                  }
                  startCountdown={startCountdown}
                  startManualTimer={startManualTimer}
                  startTimer={startTimer}
                  resetTimer={resetTimer}
                  beginFocus={beginFocus}
                  beginBreak={beginBreak}
                  pauseOrResumeTimer={pauseOrResumeTimer}
                  extendOneMinute={extendOneMinute}
                  pomodoro={pomodoro}
                  pomodoroProgress={pomodoroProgress}
                />
              )}
            </div>
            <div className="island-pager">
              <div
                className="pager-tabs"
                role="tablist"
                aria-label={t("灵动岛页面")}
              >
                {visiblePages.map((pageId, index) => {
                  const page = ISLAND_PAGES.find((item) => item.id === pageId);
                  if (!page) return null;
                  return (
                    <button
                      key={page.id}
                      role="tab"
                      id={`island-tab-${page.id}`}
                      aria-controls="island-tabpanel"
                      tabIndex={effectiveTab === page.id ? 0 : -1}
                      onKeyDown={(event) => handleTabKey(event, index)}
                      aria-selected={effectiveTab === page.id}
                      aria-label={
                        page.id === "messages" && latestMessageSource
                          ? messageLabel(
                              latestMessageSource,
                              messageAttention[latestMessageSource]?.preview,
                            )
                          : t(page.label)
                      }
                      title={
                        page.id === "messages" && latestMessageSource
                          ? messageLabel(
                              latestMessageSource,
                              messageAttention[latestMessageSource]?.preview,
                            )
                          : t(page.label)
                      }
                      className={`pager-tab is-${page.id} ${effectiveTab === page.id ? "active" : ""}`}
                      onClick={() => selectPage(page.id)}
                    >
                      <IslandPageIcon page={page.id} />
                      {page.id === "messages" && latestMessageSource && (
                        <span className="pager-wechat-dot" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            {visiblePages.length > 1 && (
              <>
                {/* Edge steppers keep a fixed vertical slot, so they never move
                  between pages; the wheel offers the same switching. */}
                <button
                  className="pager-arrow is-left"
                  aria-label={t("上一页")}
                  title={t("上一页")}
                  onClick={() => cyclePage(-1)}
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                </button>
                <button
                  className="pager-arrow is-right"
                  aria-label={t("下一页")}
                  title={t("下一页")}
                  onClick={() => cyclePage(1)}
                >
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      </ReminderBeam>
      <IslandContextMenu
        menu={contextMenu}
        menuRef={contextMenuRef}
        taskbarMode={taskbarActive}
        expanded={expanded}
        timerStatus={timer.status}
        micMuted={Boolean(system?.micMuted)}
        dndEnabled={effectiveDnd}
        onClose={() => setContextMenu(null)}
        onToggleExpand={() => {
          setPinned(false);
          void toggleExpanded();
        }}
        onDrinkWater={() => void drinkWater(water.cupMl)}
        onToggleFocus={() => {
          if (timer.status === "idle") {
            beginFocus(pomodoro.focusMinutes * 60_000);
          } else if (timer.status === "finished") {
            resetTimer();
          } else {
            pauseOrResumeTimer();
          }
        }}
        onToggleMicMute={() => void toggleMicMute()}
        onToggleDnd={() => toggleDnd()}
        onOpenSettings={() => void run("open_settings")}
      />
      {error && (
        <span role="alert" className="island-error">
          {error}
        </span>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {timer.status === "finished" ? t("倒计时结束") : ""}
      </span>
    </div>
  );
}
