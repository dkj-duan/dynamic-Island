import {
  defaultLanguage,
  parseLanguage,
  type Language,
} from "../services/i18n";
import { ISLAND_PAGES, type IslandTab } from "./islandPages";

export type ExpandTrigger = "click" | "hover";

export const idleWidgetIds = [
  "clock",
  "quota",
  "water",
  "pomodoro",
  "music",
  "battery",
  "focus",
  "streak",
  "volume",
  "bluetooth",
  "waterTimer",
  "countdown",
  "sedentary",
  "mascot",
  "perf",
] as const;
export type IdleWidgetId = (typeof idleWidgetIds)[number];

export const whiteNoiseKinds = ["none", "rain", "pink", "brown"] as const;
export type WhiteNoiseKind = (typeof whiteNoiseKinds)[number];

export type StatusNoticeFilters = {
  volume: boolean;
  brightness: boolean;
  power: boolean;
  bluetooth: boolean;
  audioDevice: boolean;
};

export const defaultStatusNoticeFilters: StatusNoticeFilters = {
  volume: true,
  brightness: true,
  power: true,
  bluetooth: true,
  audioDevice: true,
};

/** The capsule is 338px wide; six compact widgets are the safe ceiling. */
export const MAX_IDLE_WIDGETS = 6;

export const pomodoroIdleViews = ["count", "focus", "cycle"] as const;
export type PomodoroIdleView = (typeof pomodoroIdleViews)[number];

/** How the capsule draws attention when a reminder arrives. */
export const reminderStyles = [
  "breathe",
  "sweep",
  "pulse",
  "beam",
  "none",
] as const;
export type ReminderStyle = (typeof reminderStyles)[number];
/** Version 9 predates the travelling border beam. */
const legacyReminderStyles: readonly ReminderStyle[] = [
  "breathe",
  "sweep",
  "pulse",
  "none",
];

export const expandedShapes = ["classic", "asymmetric"] as const;
export type ExpandedShape = (typeof expandedShapes)[number];

/** Visual treatments for the collapsed island while nothing needs attention. */
export const idleStyles = ["capsule", "card", "grouped", "minimal"] as const;
export type IdleStyle = (typeof idleStyles)[number];

export const islandMaterials = ["solid", "glass"] as const;
export type IslandMaterial = (typeof islandMaterials)[number];

/** Ids older payloads may carry; they all fold to classic on read. */
const legacyExpandedShapes = ["soft", "oval", "flat"] as const;

/** Accent tints for island details (edge glow, page titles, active dots).
 *  Curated ids rather than raw colors: each is tuned for the near-black
 *  material, and both validators share the exact list. */
export const islandAccents = [
  "white",
  "amber",
  "teal",
  "violet",
  "blue",
  "rose",
] as const;
export type IslandAccent = (typeof islandAccents)[number];

export const islandMascots = ["classic", "golden"] as const;
export type IslandMascotId = (typeof islandMascots)[number];
export type IslandMascotPlacement =
  "inline" | "peek" | "peek-center" | "peek-right";

export const defaultIslandBackground = "#08090c";
export const defaultIslandText = "#f3f3f5";

export function automaticIslandText(background: string | null): string {
  if (!background) return defaultIslandText;
  const linear = [1, 3, 5].map((offset) => {
    const channel = parseInt(background.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance =
    linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

function parseIslandColor(value: unknown): string | null {
  if (value === null) return null;
  if (
    typeof value !== "string" ||
    !/^#[0-9a-f]{6}$/i.test(value) ||
    value.length !== 7
  ) {
    throw new Error("灵动岛颜色无效");
  }
  return value.toLowerCase();
}

/** A recorded global hotkey; `null` disables the action. */
export type HotkeySetting = { combo: string; double: boolean };
/** The keys a recording accepts, normalized the way Rust parses them. */
export const hotkeyKeyPattern =
  /^(?:[A-Z0-9]|F(?:1[0-9]?|2[0-4]|[1-9])|Space)$/;

/** Chat apps whose unread session lists the island can scan locally. */
export const notificationSourceIds = ["wechat", "qq"] as const;
export type NotificationSourceId = (typeof notificationSourceIds)[number];

/** Per-app message reminder behaviour for one notification source. */
export type NotificationSourceSettings = {
  /** Scan the app's session list and surface new messages on the island. */
  enabled: boolean;
  /** Open the panel passively when a new message arrives. */
  expand: boolean;
  /** Show the message text, not just the app name. */
  showText: boolean;
  /** How long a message flash stays on the capsule, in seconds. */
  seconds: number;
};

export const defaultNotificationSourceSettings: NotificationSourceSettings = {
  enabled: false,
  expand: false,
  showText: true,
  seconds: 3,
};

const NOTIFICATION_SOURCE_SECONDS = [3, 5, 10, 15];

export function parseNotificationSourceSettings(
  value: unknown,
): NotificationSourceSettings {
  if (typeof value !== "object" || value === null) {
    throw new Error("消息提醒设置无效");
  }
  const item = value as Record<string, unknown>;
  if (
    typeof item.enabled !== "boolean" ||
    typeof item.expand !== "boolean" ||
    typeof item.showText !== "boolean" ||
    typeof item.seconds !== "number" ||
    !NOTIFICATION_SOURCE_SECONDS.includes(item.seconds)
  ) {
    throw new Error("消息提醒设置无效");
  }
  return {
    enabled: item.enabled,
    expand: item.expand,
    showText: item.showText,
    seconds: item.seconds,
  };
}

/** Parses the per-source map; unknown sources are rejected, not ignored. */
export function parseNotificationSources(
  value: unknown,
): Record<NotificationSourceId, NotificationSourceSettings> {
  if (typeof value !== "object" || value === null) {
    throw new Error("消息提醒设置无效");
  }
  const item = value as Record<string, unknown>;
  const sources = {} as Record<
    NotificationSourceId,
    NotificationSourceSettings
  >;
  for (const id of notificationSourceIds) {
    if (!(id in item)) {
      throw new Error("消息提醒设置无效");
    }
    sources[id] = parseNotificationSourceSettings(item[id]);
  }
  for (const key of Object.keys(item)) {
    if (!notificationSourceIds.includes(key as NotificationSourceId)) {
      throw new Error("消息提醒设置无效");
    }
  }
  return sources;
}

export interface AppearanceSettings {
  expandedShape: ExpandedShape;
  /** Accent tint retained for existing appearance profiles. */
  islandAccent: IslandAccent;
  islandBackgroundColor: string | null;
  islandTextColor: string | null;
  islandMascot: IslandMascotId;
  islandMascotPlacement: IslandMascotPlacement;
  theme: "system" | "light" | "dark";
  scale: number;
  showClock: boolean;
  autoCollapseSeconds: number;
  /** How the collapsed capsule opens: clicking it, or pointing at it. */
  expandTrigger: ExpandTrigger;
  /** UI language for both windows. */
  language: Language;
  /** Ordered pieces shown in the capsule while the island is idle. */
  idleWidgets: IdleWidgetId[];
  /** Shell and composition used only by the collapsed idle display. */
  idleStyle: IdleStyle;
  islandMaterial: IslandMaterial;
  /** How long a change-tier idle widget stays on after its value moved. */
  idleChangeDisplayMinutes: number;
  /** What the pomodoro idle widget reports. */
  pomodoroView: PomodoroIdleView;
  /** Show the current lyric instead of the artist in the music capsule. */
  islandLyrics: boolean;
  /** Reminder attention effect. */
  reminderStyle: ReminderStyle;
  /** Open the panel by itself when a reminder arrives. */
  reminderAutoExpand: boolean;
  /** Global shortcut that starts, pauses or resumes a focus session. */
  hotkeyFocus: HotkeySetting | null;
  /** Global shortcut that logs one cup of water. */
  hotkeyWater: HotkeySetting | null;
  /** Global shortcut that expands or collapses the island. */
  hotkeyIsland: HotkeySetting | null;
  /** Forward desktop toast notifications to the island capsule. */
  forwardNotifications: boolean;
  /** Per-app message reminder settings, keyed by notification source. */
  notificationSources: Record<NotificationSourceId, NotificationSourceSettings>;
  /** Open the panel passively when a forwarded notification arrives. */
  noticeExpand: boolean;
  /** Show the forwarded notification text, not just the app name. */
  noticeShowText: boolean;
  /** How long a forwarded notification stays on the capsule, in seconds. */
  noticeDisplaySeconds: number;
  /** How long a reminder (water, mail, timer done) stays visible, in seconds. */
  reminderDisplaySeconds: number;
  /** Step aside while a fullscreen app owns the screen. */
  fullscreenAvoid: boolean;
  taskbarMode: boolean;
  /** Dock the capsule when a drag release lands near the monitor top. */
  snapToTop: boolean;
  islandPagesOrder: IslandTab[];
  hiddenIslandPages: IslandTab[];
  scrollVolumeEnabled: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  whiteNoise: WhiteNoiseKind;
  dndEnabled: boolean;
  statusNoticeFilters: StatusNoticeFilters;
  notificationBlockedApps: string[];
  targetMonitorId: string | null;
  hotkeyMicMute: HotkeySetting | null;
  hotkeyDnd: HotkeySetting | null;
}
export const defaultAppearance: AppearanceSettings = {
  expandedShape: "classic",
  islandAccent: "white",
  islandBackgroundColor: null,
  islandTextColor: null,
  islandMascot: "classic",
  islandMascotPlacement: "inline",
  theme: "system",
  scale: 1,
  showClock: true,
  autoCollapseSeconds: 3,
  expandTrigger: "click",
  language: defaultLanguage,
  idleWidgets: ["clock", "quota"],
  idleStyle: "capsule",
  islandMaterial: "solid",
  idleChangeDisplayMinutes: 3,
  pomodoroView: "count",
  islandLyrics: false,
  reminderStyle: "breathe",
  reminderAutoExpand: false,
  hotkeyFocus: { combo: "Ctrl+Alt+P", double: false },
  hotkeyWater: { combo: "Ctrl+Alt+W", double: false },
  hotkeyIsland: { combo: "Ctrl+Alt+E", double: false },
  forwardNotifications: false,
  notificationSources: {
    wechat: { ...defaultNotificationSourceSettings },
    qq: { ...defaultNotificationSourceSettings },
  },
  noticeExpand: false,
  noticeShowText: true,
  noticeDisplaySeconds: 3,
  reminderDisplaySeconds: 20,
  fullscreenAvoid: true,
  taskbarMode: false,
  snapToTop: true,
  islandPagesOrder: ISLAND_PAGES.map((page) => page.id),
  hiddenIslandPages: [],
  scrollVolumeEnabled: false,
  soundEnabled: false,
  soundVolume: 60,
  whiteNoise: "none",
  dndEnabled: false,
  statusNoticeFilters: { ...defaultStatusNoticeFilters },
  notificationBlockedApps: [],
  targetMonitorId: null,
  hotkeyMicMute: null,
  hotkeyDnd: null,
};

export function visibleIslandPages(
  appearance: Pick<
    AppearanceSettings,
    "islandPagesOrder" | "hiddenIslandPages"
  >,
): IslandTab[] {
  return appearance.islandPagesOrder.filter(
    (id) => !appearance.hiddenIslandPages.includes(id),
  );
}

function parseHotkey(value: unknown): HotkeySetting | null {
  if (value === null) return null;
  if (typeof value !== "object" || value === null) {
    throw new Error("快捷键设置无效");
  }
  const item = value as Record<string, unknown>;
  if (
    typeof item.combo !== "string" ||
    item.combo.length === 0 ||
    item.combo.length > 32 ||
    typeof item.double !== "boolean" ||
    !comboShapeValid(item.combo, item.double)
  ) {
    throw new Error("快捷键设置无效");
  }
  return { combo: item.combo, double: item.double };
}

/**
 * The combo must be modifiers plus exactly one non-modifier key, or a lone
 * Ctrl / Alt / Shift recorded as a double-press gesture.
 */
function comboShapeValid(combo: string, double: boolean): boolean {
  const parts = combo.split("+").map((part) => part.trim());
  if (parts.length < 1 || parts.length > 5) return false;
  const key = parts[parts.length - 1];
  const modifiers = parts.slice(0, -1).map((part) => part.toLowerCase());
  if (
    modifiers.length !== new Set(modifiers).size ||
    !modifiers.every((part) => ["ctrl", "shift", "alt", "win"].includes(part))
  ) {
    return false;
  }
  if (modifiers.length === 0) {
    // A lone Ctrl / Alt / Shift only works as a double-press gesture; Win
    // would fight the Start menu and other bare keys would swallow typing.
    if (/^(?:ctrl|shift|alt)$/i.test(key)) return double;
    // A bare F-key stands on its own.
    return hotkeyKeyPattern.test(key) && key.startsWith("F");
  }
  if (!hotkeyKeyPattern.test(key)) return false;
  // With at least one modifier the key cannot swallow normal typing.
  return true;
}

function parseIdleWidgets(value: unknown, version: number): IdleWidgetId[] {
  if (!Array.isArray(value)) throw new Error("闲时内容无效");
  const widgets: IdleWidgetId[] = [];
  for (const item of value) {
    if (
      typeof item !== "string" ||
      !idleWidgetIds.includes(item as IdleWidgetId) ||
      (item === "mascot" && version < 11) ||
      (item === "perf" && version < 33) ||
      widgets.includes(item as IdleWidgetId)
    ) {
      throw new Error("闲时内容无效");
    }
    widgets.push(item as IdleWidgetId);
  }
  return widgets;
}

function parseIslandPages(value: unknown, hidden: boolean): IslandTab[] {
  if (
    !Array.isArray(value) ||
    (hidden
      ? value.length >= ISLAND_PAGES.length
      : value.length !== ISLAND_PAGES.length)
  ) {
    throw new Error("灵动岛页面数量无效");
  }
  const pages: IslandTab[] = [];
  for (const id of value) {
    const page = ISLAND_PAGES.find((page) => page.id === id);
    if (!page || pages.includes(page.id)) throw new Error("灵动岛页面无效");
    pages.push(page.id);
  }
  return pages;
}

function parseStatusFilters(value: unknown): StatusNoticeFilters {
  const keys = Object.keys(
    defaultStatusNoticeFilters,
  ) as (keyof StatusNoticeFilters)[];
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length
  ) {
    throw new Error("状态提醒设置无效");
  }
  const filters = { ...defaultStatusNoticeFilters };
  for (const key of keys) {
    const enabled = (value as Record<string, unknown>)[key];
    if (typeof enabled !== "boolean") throw new Error("状态提醒设置无效");
    filters[key] = enabled;
  }
  return filters;
}

function parseBlockedApps(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 32)
    throw new Error("通知黑名单无效");
  const apps = new Map<string, string>();
  for (const raw of value) {
    const name = typeof raw === "string" ? raw.trim() : "";
    if (!name || [...name].length > 64) throw new Error("通知应用名称无效");
    const key = name.toLowerCase();
    if (!apps.has(key)) apps.set(key, name);
  }
  return [...apps.values()];
}

function parseV33Fields(item: Record<string, unknown> | AppearanceSettings) {
  if (
    typeof item.scrollVolumeEnabled !== "boolean" ||
    typeof item.soundEnabled !== "boolean" ||
    typeof item.dndEnabled !== "boolean" ||
    typeof item.soundVolume !== "number" ||
    !Number.isInteger(item.soundVolume) ||
    item.soundVolume < 0 ||
    item.soundVolume > 100 ||
    !whiteNoiseKinds.includes(item.whiteNoise as WhiteNoiseKind)
  ) {
    throw new Error("声音或勿扰设置无效");
  }
  const monitor = item.targetMonitorId;
  if (
    monitor !== null &&
    (typeof monitor !== "string" ||
      !monitor.trim() ||
      [...monitor].length > 128)
  )
    throw new Error("显示器标识无效");
  return {
    islandPagesOrder: parseIslandPages(item.islandPagesOrder, false),
    hiddenIslandPages: parseIslandPages(item.hiddenIslandPages, true),
    scrollVolumeEnabled: item.scrollVolumeEnabled,
    soundEnabled: item.soundEnabled,
    soundVolume: item.soundVolume,
    whiteNoise: item.whiteNoise as WhiteNoiseKind,
    dndEnabled: item.dndEnabled,
    statusNoticeFilters: parseStatusFilters(item.statusNoticeFilters),
    notificationBlockedApps: parseBlockedApps(item.notificationBlockedApps),
    targetMonitorId: monitor,
    hotkeyMicMute: parseHotkey(item.hotkeyMicMute),
    hotkeyDnd: parseHotkey(item.hotkeyDnd),
  };
}

export const APPEARANCE_VERSION = 33;

/** Reject malformed or future data instead of silently overwriting it. */
export function parseAppearance(value: unknown): AppearanceSettings {
  if (typeof value !== "object" || value === null)
    throw new Error("设置格式无效");
  const item = value as Record<string, unknown>;
  if (
    typeof item.version !== "number" ||
    !Number.isInteger(item.version) ||
    item.version < 1 ||
    item.version > APPEARANCE_VERSION ||
    typeof item.scale !== "number" ||
    !Number.isFinite(item.scale) ||
    item.scale < 0.8 ||
    item.scale > 1.2 ||
    typeof item.showClock !== "boolean"
  ) {
    throw new Error("设置版本或内容无效");
  }
  const autoCollapseSeconds =
    item.version === 1
      ? defaultAppearance.autoCollapseSeconds
      : item.autoCollapseSeconds;
  if (
    typeof autoCollapseSeconds !== "number" ||
    !Number.isFinite(autoCollapseSeconds) ||
    (item.version < 21
      ? ![0, 1, 3, 5, 10, 15].includes(autoCollapseSeconds)
      : autoCollapseSeconds < 0 ||
        autoCollapseSeconds > 60 ||
        Math.abs(
          autoCollapseSeconds * 10 - Math.round(autoCollapseSeconds * 10),
        ) > 1e-8)
  ) {
    throw new Error("自动收起时长无效");
  }
  const theme = item.version >= 3 ? item.theme : "system";
  if (theme !== "system" && theme !== "light" && theme !== "dark")
    throw new Error("主题设置无效");
  const expandTrigger =
    item.version >= 4 ? item.expandTrigger : defaultAppearance.expandTrigger;
  if (expandTrigger !== "click" && expandTrigger !== "hover")
    throw new Error("展开方式无效");
  const language =
    item.version >= 5
      ? parseLanguage(item.language)
      : defaultAppearance.language;
  if (item.version >= 33 && language !== item.language) {
    throw new Error("语言设置无效");
  }
  const idleWidgets: IdleWidgetId[] =
    item.version >= 6
      ? parseIdleWidgets(item.idleWidgets, item.version)
      : item.showClock
        ? ["clock", "quota"]
        : ["quota"];
  let islandLyrics = false;
  if (item.version >= 7) {
    if (typeof item.islandLyrics !== "boolean")
      throw new Error("岛上歌词设置无效");
    islandLyrics = item.islandLyrics;
  }
  let pomodoroView = defaultAppearance.pomodoroView;
  if (item.version >= 8) {
    if (!pomodoroIdleViews.includes(item.pomodoroView as PomodoroIdleView))
      throw new Error("番茄组件显示方式无效");
    pomodoroView = item.pomodoroView as PomodoroIdleView;
  }
  let reminderStyle = defaultAppearance.reminderStyle;
  let reminderAutoExpand = defaultAppearance.reminderAutoExpand;
  if (item.version >= 9) {
    const styles = item.version >= 10 ? reminderStyles : legacyReminderStyles;
    if (!styles.includes(item.reminderStyle as ReminderStyle))
      throw new Error("提醒动效无效");
    reminderStyle = item.reminderStyle as ReminderStyle;
    if (typeof item.reminderAutoExpand !== "boolean")
      throw new Error("提醒展开设置无效");
    reminderAutoExpand = item.reminderAutoExpand;
  }
  // Version 25 was briefly used by the removed experimental style. Version
  // 26 shipped three extra material presets that did not land; they and the
  // older placeholder ids all fold back to the two proven styles.
  const expandedShape =
    item.version === 25 && item.expandedShape === "anime"
      ? "classic"
      : item.version >= 12
        ? item.expandedShape
        : "classic";
  if (
    ![...expandedShapes, ...legacyExpandedShapes].includes(
      expandedShape as ExpandedShape,
    )
  ) {
    throw new Error("展开样式无效");
  }
  // Version 26 adds the accent tint; older payloads keep the neutral default
  // so upgrades change nothing until the user opts in.
  let islandAccent: IslandAccent = defaultAppearance.islandAccent;
  if (item.version >= 26) {
    if (
      typeof item.islandAccent !== "string" ||
      !islandAccents.includes(item.islandAccent as IslandAccent)
    ) {
      throw new Error("岛强调色无效");
    }
    islandAccent = item.islandAccent as IslandAccent;
  }
  // v28–30 encoded glass as a capsule preset. Keep its finish when migrating
  // to the separate material and use the closest available collapsed shape.
  const legacyGlass =
    item.version >= 28 && item.version <= 30 && item.idleStyle === "glass";
  let idleStyle: IdleStyle = defaultAppearance.idleStyle;
  if (item.version >= 27 && !legacyGlass) {
    if (!idleStyles.includes(item.idleStyle as IdleStyle)) {
      throw new Error("收起样式无效");
    }
    idleStyle = item.idleStyle as IdleStyle;
  }
  let islandMaterial: IslandMaterial = legacyGlass ? "glass" : "solid";
  if (item.version >= 31) {
    if (!islandMaterials.includes(item.islandMaterial as IslandMaterial)) {
      throw new Error("灵动岛材质无效");
    }
    islandMaterial = item.islandMaterial as IslandMaterial;
  }
  let hotkeyFocus = defaultAppearance.hotkeyFocus;
  let hotkeyWater = defaultAppearance.hotkeyWater;
  let hotkeyIsland = defaultAppearance.hotkeyIsland;
  let forwardNotifications = defaultAppearance.forwardNotifications;
  if (item.version >= 13) {
    hotkeyFocus = parseHotkey(item.hotkeyFocus);
    hotkeyWater = parseHotkey(item.hotkeyWater);
    hotkeyIsland = parseHotkey(item.hotkeyIsland);
    if (typeof item.forwardNotifications !== "boolean") {
      throw new Error("通知转发设置无效");
    }
    forwardNotifications = item.forwardNotifications;
  }
  let noticeExpand = defaultAppearance.noticeExpand;
  let noticeShowText = defaultAppearance.noticeShowText;
  if (item.version >= 14) {
    if (
      typeof item.noticeExpand !== "boolean" ||
      typeof item.noticeShowText !== "boolean"
    ) {
      throw new Error("通知提醒设置无效");
    }
    noticeExpand = item.noticeExpand;
    noticeShowText = item.noticeShowText;
  }
  let noticeDisplaySeconds = defaultAppearance.noticeDisplaySeconds;
  if (item.version >= 15) {
    if (
      typeof item.noticeDisplaySeconds !== "number" ||
      ![3, 5, 10, 15].includes(item.noticeDisplaySeconds)
    ) {
      throw new Error("通知显示时长无效");
    }
    noticeDisplaySeconds = item.noticeDisplaySeconds;
  }
  let reminderDisplaySeconds = defaultAppearance.reminderDisplaySeconds;
  if (item.version >= 16) {
    if (
      typeof item.reminderDisplaySeconds !== "number" ||
      ![10, 20, 30, 60].includes(item.reminderDisplaySeconds)
    ) {
      throw new Error("提醒显示时长无效");
    }
    reminderDisplaySeconds = item.reminderDisplaySeconds;
  }
  let fullscreenAvoid = defaultAppearance.fullscreenAvoid;
  if (item.version >= 17) {
    if (typeof item.fullscreenAvoid !== "boolean") {
      throw new Error("全屏避让设置无效");
    }
    fullscreenAvoid = item.fullscreenAvoid;
  }
  // Version 23 folds the flat WeChat fields into per-source settings. Older
  // payloads migrate: WeChat inherits what v22 stored, QQ starts from the
  // defaults (disabled until the user turns it on).
  let notificationSources: Record<
    NotificationSourceId,
    NotificationSourceSettings
  >;
  if (item.version >= 23) {
    notificationSources = parseNotificationSources(item.notificationSources);
  } else {
    const wechatLegacy = {
      enabled:
        item.version >= 18 ? (item.wechatNotifications as unknown) : false,
      expand: item.version >= 22 ? (item.wechatNoticeExpand as unknown) : false,
      showText:
        item.version >= 22
          ? (item.wechatShowText as unknown)
          : item.version >= 14
            ? noticeShowText
            : defaultAppearance.notificationSources.wechat.showText,
      seconds:
        item.version >= 22
          ? (item.wechatDisplaySeconds as unknown)
          : item.version >= 15
            ? noticeDisplaySeconds
            : defaultAppearance.notificationSources.wechat.seconds,
    };
    notificationSources = {
      wechat: parseNotificationSourceSettings(wechatLegacy),
      qq: { ...defaultNotificationSourceSettings },
    };
  }
  const taskbarMode = item.version >= 19 ? item.taskbarMode : false;
  if (typeof taskbarMode !== "boolean") throw new Error("任务栏模式设置无效");
  const snapToTop = item.version >= 24 ? item.snapToTop : true;
  if (typeof snapToTop !== "boolean") throw new Error("顶部吸附设置无效");
  const idleChangeDisplayMinutes =
    item.version >= 20
      ? item.idleChangeDisplayMinutes
      : defaultAppearance.idleChangeDisplayMinutes;
  if (
    typeof idleChangeDisplayMinutes !== "number" ||
    !Number.isInteger(idleChangeDisplayMinutes) ||
    idleChangeDisplayMinutes < 1 ||
    idleChangeDisplayMinutes > 60
  ) {
    throw new Error("变化组件显示时长无效");
  }
  let islandMascot = defaultAppearance.islandMascot;
  if (item.version >= 30) {
    if (!islandMascots.includes(item.islandMascot as IslandMascotId)) {
      throw new Error("小岛伙伴无效");
    }
    islandMascot = item.islandMascot as IslandMascotId;
  }
  const islandMascotPlacement =
    item.version >= 32 ? item.islandMascotPlacement : "inline";
  if (
    islandMascotPlacement !== "inline" &&
    islandMascotPlacement !== "peek" &&
    islandMascotPlacement !== "peek-center" &&
    islandMascotPlacement !== "peek-right"
  ) {
    throw new Error("小岛伙伴位置无效");
  }
  return {
    expandedShape: expandedShapes.includes(expandedShape as ExpandedShape)
      ? (expandedShape as ExpandedShape)
      : "classic",
    islandAccent,
    islandBackgroundColor:
      item.version >= 29 ? parseIslandColor(item.islandBackgroundColor) : null,
    islandTextColor:
      item.version >= 29 ? parseIslandColor(item.islandTextColor) : null,
    islandMascot,
    islandMascotPlacement,
    theme,
    scale: item.scale,
    showClock: idleWidgets.includes("clock"),
    autoCollapseSeconds,
    expandTrigger,
    language,
    idleWidgets,
    idleStyle,
    islandMaterial,
    idleChangeDisplayMinutes,
    pomodoroView,
    islandLyrics,
    reminderStyle,
    reminderAutoExpand,
    hotkeyFocus,
    hotkeyWater,
    hotkeyIsland,
    forwardNotifications,
    notificationSources,
    noticeExpand,
    noticeShowText,
    noticeDisplaySeconds,
    reminderDisplaySeconds,
    fullscreenAvoid,
    taskbarMode,
    snapToTop,
    ...parseV33Fields(item.version >= 33 ? item : defaultAppearance),
  };
}
