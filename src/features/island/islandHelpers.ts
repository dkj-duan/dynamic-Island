import type {
  AppearanceSettings,
  HotkeySetting,
  WhiteNoiseKind,
} from "../../domain/settings";
import type { TimerMode, TimerState } from "../../domain/timer";
import { ISLAND_PAGES, type IslandTab } from "./islandPages";

export type PageTransitionDirection = "next" | "prev" | "none";

export type RectLike = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * Always returns a visible tab: keeps `activeTab` when visible, otherwise
 * falls back to the first visible page (or `"timer"` if the list is empty).
 */
export function resolveActiveTab(
  activeTab: IslandTab,
  visiblePages: readonly IslandTab[],
): IslandTab {
  if (visiblePages.length === 0) return ISLAND_PAGES[0].id;
  return visiblePages.includes(activeTab) ? activeTab : visiblePages[0];
}

/** Maps keyboard keys `"1"`..`"9"` to the corresponding visible island page. */
export function tabForNumberKey(
  key: string,
  visiblePages: readonly IslandTab[],
): IslandTab | null {
  if (key.length !== 1 || key < "1" || key > "9") return null;
  const index = Number(key) - 1;
  return index >= 0 && index < visiblePages.length ? visiblePages[index] : null;
}

/** True when a keyboard event originates from a text-entry control. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  const tag = el.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === "function") {
    return Boolean(
      el.closest('input, textarea, select, [contenteditable="true"]'),
    );
  }
  return false;
}

/** Computes directional slide hint for tab switches. */
export function pageTransitionDirection(
  fromTab: IslandTab,
  toTab: IslandTab,
  visiblePages: readonly IslandTab[],
  explicit?: "next" | "prev",
): PageTransitionDirection {
  if (fromTab === toTab) return "none";
  if (explicit) return explicit;
  const fromIdx = visiblePages.indexOf(fromTab);
  const toIdx = visiblePages.indexOf(toTab);
  if (fromIdx < 0 || toIdx < 0) return "none";
  return toIdx > fromIdx ? "next" : "prev";
}

/**
 * Positions the right-click context menu cleanly inside the 440×320 island
 * viewport, opening upward in taskbar mode and clamping to safe margins.
 */
export function computeContextMenuPosition(
  anchor: { x: number; y: number },
  menuSize: { width: number; height: number },
  viewport: { width: number; height: number },
  taskbarMode: boolean,
  margin = 8,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewport.width - menuSize.width - margin);
  const maxTop = Math.max(margin, viewport.height - menuSize.height - margin);
  const rawLeft = anchor.x;
  const rawTop = taskbarMode ? anchor.y - menuSize.height - 4 : anchor.y + 4;
  return {
    left: Math.round(Math.min(maxLeft, Math.max(margin, rawLeft))),
    top: Math.round(Math.min(maxTop, Math.max(margin, rawTop))),
  };
}

/** Union of two bounding rectangles (used to expand native hit bounds). */
export function unionRects(a: RectLike, b: RectLike | null): RectLike {
  if (!b || b.width <= 0 || b.height <= 0) return a;
  const left = Math.min(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.width, b.x + b.width);
  const bottom = Math.max(a.y + a.height, b.y + b.height);
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

/** Builds the 5-slot hotkey payload expected by `apply_hotkeys`. */
export function buildHotkeyPayload(
  appearance: Pick<
    AppearanceSettings,
    | "hotkeyFocus"
    | "hotkeyWater"
    | "hotkeyIsland"
    | "hotkeyMicMute"
    | "hotkeyDnd"
  >,
): {
  focus: HotkeySetting | null;
  water: HotkeySetting | null;
  island: HotkeySetting | null;
  micMute: HotkeySetting | null;
  dnd: HotkeySetting | null;
} {
  return {
    focus: appearance.hotkeyFocus,
    water: appearance.hotkeyWater,
    island: appearance.hotkeyIsland,
    micMute: appearance.hotkeyMicMute,
    dnd: appearance.hotkeyDnd,
  };
}

/** Sound cues play only when enabled and not silenced by DND. */
export function shouldPlaySoundCue(
  soundEnabled: boolean,
  dndEnabled: boolean,
): boolean {
  return soundEnabled && !dndEnabled;
}

/** White noise runs only during an active Pomodoro focus session outside DND. */
export function isWhiteNoiseActive(
  whiteNoise: WhiteNoiseKind,
  timerStatus: TimerState["status"],
  timerMode: TimerMode,
  dndEnabled: boolean,
  userMuted: boolean,
): boolean {
  return (
    whiteNoise !== "none" &&
    timerStatus === "running" &&
    timerMode === "focus" &&
    !dndEnabled &&
    !userMuted
  );
}

/** Localized Chinese key (covered in i18n.ts) for a white noise preset. */
export function whiteNoiseLabelKey(kind: WhiteNoiseKind): string {
  switch (kind) {
    case "rain":
      return "雨声";
    case "pink":
      return "粉噪";
    case "brown":
      return "褐噪";
    default:
      return "关闭";
  }
}

export type CapsuleEdgeProgress = {
  ratio: number;
  color: string;
};

/**
 * Computes the 1.5px bottom-edge progress hairline for the collapsed capsule.
 * Active while a timer is running or music is playing with valid timeline data.
 */
export function capsuleProgressInfo(input: {
  expanded: boolean;
  timerStatus: TimerState["status"];
  timerMode: TimerMode;
  timerRatio: number | null;
  mediaPlaying: boolean;
  mediaPosition: number | null;
  mediaDuration: number | null;
  mediaAmbient: string | null;
}): CapsuleEdgeProgress | null {
  if (input.expanded) return null;
  if (input.timerStatus === "running" && input.timerRatio !== null) {
    const color =
      input.timerMode === "focus"
        ? "#ff8d7e"
        : input.timerMode === "break"
          ? "#79d6a3"
          : "#7fb8f2";
    return {
      ratio: Math.min(1, Math.max(0, input.timerRatio)),
      color,
    };
  }
  if (
    input.mediaPlaying &&
    input.mediaPosition !== null &&
    input.mediaDuration !== null &&
    input.mediaDuration > 0
  ) {
    return {
      ratio: Math.min(
        1,
        Math.max(0, input.mediaPosition / input.mediaDuration),
      ),
      color: input.mediaAmbient ?? "#7fd4c3",
    };
  }
  return null;
}
