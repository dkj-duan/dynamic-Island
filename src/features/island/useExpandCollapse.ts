import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { ExpandTrigger } from "../../domain/settings";
import { t } from "../../services/i18n";
import { unionRects } from "./islandHelpers";
import {
  BOUNDS_EPSILON_PX,
  BOUNDS_SETTLE_MS,
  FRAME_WAIT_MS,
  HOVER_DWELL_MS,
  LEAVE_RECHECK_MS,
  PAGE_SWITCH_LEAVE_GRACE_MS,
  PANEL_COLLAPSE_TIMEOUT_MS,
  PANEL_EXPAND_TIMEOUT_MS,
  REMINDER_HOLD_BUFFER_MS,
} from "./motion";

/**
 * Resolves when the panel's scale animation finishes (or the motion duration
 * plus settle buffer elapses — a busy webview can swallow `animationend`).
 * The timeout comes from the caller because expand and collapse use
 * different durations; under reduced motion there is no morph at all.
 */
function waitForPanelTransition(
  element: HTMLElement | null,
  timeoutMs: number,
): Promise<void> {
  if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(timeout);
      element.removeEventListener("animationend", onEnd);
      resolve();
    };
    const onEnd = (event: AnimationEvent) => {
      if (event.target === element && event.animationName === "island-morph")
        finish();
    };
    const timeout = window.setTimeout(finish, timeoutMs);
    element.addEventListener("animationend", onEnd);
  });
}

/**
 * Waits two compositor frames so the resized layout is committed before the
 * native window reads it. A throttled or suspended webview can stop firing
 * rAF entirely; the timeout keeps the expansion state machine alive, since a
 * stuck frame would block every future expand and collapse.
 */
function waitForFrame(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    window.requestAnimationFrame(() => window.requestAnimationFrame(done));
    window.setTimeout(done, FRAME_WAIT_MS);
  });
}

type AlertKind =
  "timer" | "mail" | "water" | "sedentary" | "notification" | "notice";

/**
 * The island's open/close lifecycle: click and hover expansion, the
 * auto-collapse timers, native dragging and the reminder auto-expand, plus
 * keeping the native window's hit region on the visible panel.
 */
export function useExpandCollapse(options: {
  expandTrigger: ExpandTrigger;
  autoCollapseSeconds: number;
  reminderAutoExpand: boolean;
  /** Passively open the panel when a forwarded notification arrives. */
  noticeAutoExpand: boolean;
  /** How long a forwarded notification stays visible, in seconds. */
  noticeDisplaySeconds: number;
  /** How long a reminder (water, mail, timer done) stays visible, in seconds. */
  reminderDisplaySeconds: number;
  /** A fullscreen app owns the screen: never auto-open the panel. */
  fullscreenSuppressed: boolean;
  /** Native window scale; the hit region tracks layout at the current zoom. */
  scale: number;
  taskbarMode: boolean;
  peekEnabled: boolean;
  /** Destination page when the panel opens from a reminder. */
  openReminderPage: (acknowledge?: boolean) => void;
  /** Reports native window failures for the island banner. */
  onError: (message: string) => void;
  /** Token of the alert currently showing, empty when none. */
  alertToken: string;
  /** Kind of the current alert; system notices never auto-expand. */
  alertKind: AlertKind | null;
  /** Compact action controls take priority over hover expansion. */
  blockHoverExpand: boolean;
  /** Suppress auto-collapse while the user has pinned the expanded panel. */
  pinned?: boolean;
  /** Optional floating overlay (e.g. context menu) whose rect must stay clickable. */
  extraBoundsRef?: RefObject<HTMLElement | null>;
  extraBoundsActive?: boolean;
}) {
  const {
    expandTrigger,
    autoCollapseSeconds,
    reminderAutoExpand,
    noticeAutoExpand,
    noticeDisplaySeconds,
    reminderDisplaySeconds,
    fullscreenSuppressed,
    scale,
    taskbarMode,
    peekEnabled,
    openReminderPage,
    onError,
    alertToken,
    alertKind,
    blockHoverExpand,
    pinned = false,
    extraBoundsRef,
    extraBoundsActive = false,
  } = options;
  const panel = useRef<HTMLDivElement>(null);
  const scheduleCollapseRef = useRef<() => void>(() => {});
  const collapseTimeout = useRef<number | null>(null);
  const hoverTimeout = useRef<number | null>(null);
  const hoverBlocked = useRef(blockHoverExpand);
  const pinnedRef = useRef(pinned);
  const extraBoundsActiveRef = useRef(extraBoundsActive);
  useLayoutEffect(() => {
    hoverBlocked.current = blockHoverExpand;
    if (blockHoverExpand && hoverTimeout.current !== null) {
      window.clearTimeout(hoverTimeout.current);
      hoverTimeout.current = null;
    }
  }, [blockHoverExpand]);
  useLayoutEffect(() => {
    pinnedRef.current = pinned;
    const dismissed = extraBoundsActiveRef.current && !extraBoundsActive;
    extraBoundsActiveRef.current = extraBoundsActive;
    if (dismissed && !panel.current?.matches(":hover"))
      scheduleCollapseRef.current?.();
    if ((pinned || extraBoundsActive) && collapseTimeout.current !== null) {
      window.clearTimeout(collapseTimeout.current);
      collapseTimeout.current = null;
    }
  }, [pinned, extraBoundsActive]);
  // A page switch can shrink the panel under a stationary pointer, which the
  // browser reports as a mouseleave; that synthetic leave must not collapse it.
  const ignoreLeaveUntil = useRef(0);
  const dragState = useRef<{
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  const dragMoved = useRef(false);

  const [expanded, setExpanded] = useState(false);
  const [passiveExpansion, setPassiveExpansion] = useState(false);
  const pendingMorph = useRef(false);
  const [transitioning, setTransitioning] = useState(false);
  function cancelAutoCollapse() {
    if (collapseTimeout.current !== null) {
      window.clearTimeout(collapseTimeout.current);
      collapseTimeout.current = null;
    }
  }
  // A panel opened by a reminder gets 20s to be noticed. A panel opened by a
  // forwarded notification is the notification's display itself, so it stays
  // exactly as long as the configured flash time, then collapses. As soon as
  // the pointer reaches the panel the reminder has been seen, so the hold is
  // dropped and the normal "collapse after leaving" delay applies again.
  const reminderHold = useRef(0);
  function reminderHoldRemaining() {
    return Math.max(0, reminderHold.current - Date.now());
  }
  // Whether the pointer has actually reached the panel in this expansion. A
  // hotkey can open the panel with the pointer anywhere on screen; the
  // leave-driven collapse only makes sense once the pointer has been there.
  const engagedRef = useRef(false);
  function scheduleAutoCollapse() {
    cancelAutoCollapse();
    if (
      !expanded ||
      transitioning ||
      pinnedRef.current ||
      extraBoundsActiveRef.current
    )
      return;
    const delay = Math.max(autoCollapseSeconds * 1000, reminderHoldRemaining());
    collapseTimeout.current = window.setTimeout(() => {
      collapseTimeout.current = null;
      if (
        !pinnedRef.current &&
        !extraBoundsActiveRef.current &&
        !panel.current?.matches(":hover")
      ) {
        void toggleExpanded();
      }
    }, delay);
  }
  useEffect(() => {
    scheduleCollapseRef.current = scheduleAutoCollapse;
  });
  // A missed mouseleave at the screen edge would otherwise leave the panel
  // open forever; watching the pointer keeps click mode and hover mode equal.
  // Until the pointer has touched the panel (hotkey expansions), moving it
  // elsewhere must not start the collapse countdown.
  useEffect(() => {
    if (!expanded) return;
    const onMove = (event: PointerEvent) => {
      const element = panel.current;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const inside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (inside) {
        engagedRef.current = true;
        reminderHold.current = 0;
        if (collapseTimeout.current !== null) {
          window.clearTimeout(collapseTimeout.current);
          collapseTimeout.current = null;
        }
      } else if (engagedRef.current && collapseTimeout.current === null) {
        scheduleCollapseRef.current();
      }
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [expanded]);
  useEffect(() => {
    const onWindowBlur = () => scheduleCollapseRef.current();
    const onWindowFocus = () => {
      if (panel.current?.matches(":hover")) cancelAutoCollapse();
    };
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("focus", onWindowFocus);
    return () => {
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("focus", onWindowFocus);
      cancelAutoCollapse();
    };
  }, []);
  function cancelHoverExpand() {
    if (hoverTimeout.current !== null) {
      window.clearTimeout(hoverTimeout.current);
      hoverTimeout.current = null;
    }
  }
  function releaseReminderHold() {
    reminderHold.current = 0;
  }
  function handlePanelEnter() {
    engagedRef.current = true;
    releaseReminderHold();
    cancelAutoCollapse();
    if (expandTrigger !== "hover" || hoverBlocked.current) return;
    if (expanded || transitioning || dragState.current?.active) return;
    if (hoverTimeout.current !== null) return;
    // A short dwell keeps the panel from popping up when the pointer just
    // crosses the top of the screen.
    hoverTimeout.current = window.setTimeout(() => {
      hoverTimeout.current = null;
      if (hoverBlocked.current) return;
      openReminderPage();
      void toggleExpanded();
    }, HOVER_DWELL_MS);
  }
  function handlePanelLeave() {
    cancelHoverExpand();
    if (Date.now() < ignoreLeaveUntil.current) return;
    scheduleAutoCollapse();
  }
  function beginDrag(event: React.PointerEvent) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    const control = target.closest("button, input, a, textarea");
    // Nested controls (copy, tabs, inputs) keep their own behaviour.
    if (control && control !== event.currentTarget) return;
    dragMoved.current = false;
    dragState.current = { x: event.clientX, y: event.clientY, active: false };
  }
  function moveDrag(event: React.PointerEvent) {
    const state = dragState.current;
    if (!state || state.active) return;
    if (Math.hypot(event.clientX - state.x, event.clientY - state.y) < 4)
      return;
    state.active = true;
    dragMoved.current = true;
    cancelHoverExpand();
    void invoke("start_island_drag")
      .catch(() => {
        dragMoved.current = false;
      })
      .finally(() => {
        // Native dragging owns the pointer, so pointerup never reaches the
        // webview; a stale active flag would keep blocking hover expansion.
        if (dragState.current === state) dragState.current = null;
      });
  }
  function endDrag() {
    dragState.current = null;
  }
  useEffect(() => cancelHoverExpand, []);
  useEffect(() => {
    if (!expanded || expandTrigger !== "hover") return;
    const id = window.setTimeout(() => {
      if (engagedRef.current && !panel.current?.matches(":hover")) {
        scheduleCollapseRef.current?.();
      }
    }, LEAVE_RECHECK_MS);
    return () => window.clearTimeout(id);
  }, [expanded, expandTrigger]);

  /**
   * Opens or closes the panel. A `passive` expansion is fired by a reminder:
   * the panel shows but clicks pass through it, so the user's pointer and
   * focus are never disturbed; it collapses on its own timer. `engaged`
   * marks expansions where the pointer already sits on the panel (click,
   * hover); a hotkey passes false so the leave-driven collapse waits until
   * the pointer has actually reached the panel.
   */
  async function toggleExpanded(passive = false, engaged = !passive) {
    if (pendingMorph.current) return false;
    pendingMorph.current = true;
    setTransitioning(true);
    try {
      if (expanded) {
        reminderHold.current = 0;
        const animation = waitForPanelTransition(
          panel.current,
          PANEL_COLLAPSE_TIMEOUT_MS,
        );
        setExpanded(false);
        await animation;
        await waitForFrame();
        await invoke("set_island_expanded", {
          expanded: false,
          passive: false,
        });
      } else {
        engagedRef.current = engaged && !passive;
        await invoke("set_island_expanded", { expanded: true, passive });
        await waitForFrame();
        const animation = waitForPanelTransition(
          panel.current,
          PANEL_EXPAND_TIMEOUT_MS,
        );
        setPassiveExpansion(passive);
        setExpanded(true);
        await animation;
      }
      return true;
    } catch {
      setExpanded(expanded);
      onError(t("窗口调整失败，请重试"));
      return false;
    } finally {
      pendingMorph.current = false;
      setTransitioning(false);
    }
  }
  // Optional: open the panel by itself when a reminder arrives. System
  // notices stay transient so volume keys do not keep popping the panel.
  const reminderActions = useRef({
    open: openReminderPage,
    expand: toggleExpanded,
    expanded,
    transitioning,
  });
  useEffect(() => {
    reminderActions.current = {
      open: openReminderPage,
      expand: toggleExpanded,
      expanded,
      transitioning,
    };
  });
  const autoExpandedRef = useRef("");
  // A fresh reminder of the same kind (two water nudges in a row) must be
  // able to expand again once the previous one has cleared.
  useEffect(() => {
    if (!alertToken) autoExpandedRef.current = "";
  }, [alertToken]);
  useEffect(() => {
    // A fullscreen app owns the screen (the window is hidden): never pop the
    // panel over it.
    if (fullscreenSuppressed) return;
    if (!alertToken) return;
    // System notices stay transient so volume keys do not keep popping the
    // panel; forwarded notifications follow their own switch instead.
    const wantExpand =
      alertKind === "notice"
        ? false
        : alertKind === "notification"
          ? noticeAutoExpand
          : reminderAutoExpand;
    if (!wantExpand) return;
    if (autoExpandedRef.current === alertToken) return;
    if (!alertKind) return;
    const current = reminderActions.current;
    // Reconsider an arrival after the current transition has finished.
    if (current.transitioning) return;
    autoExpandedRef.current = alertToken;
    // If the pointer is already over an actionable capsule, keep its hit
    // targets still; don't open a passive panel underneath the user's click.
    if (
      !current.expanded &&
      blockHoverExpand &&
      panel.current?.matches(":hover")
    ) {
      return;
    }
    if (current.expanded) {
      // Only extend a passive reminder's existing hold. Never start a
      // collapse timer for a panel the user opened and is already using.
      if (reminderHoldRemaining() > 0) {
        reminderHold.current =
          Date.now() +
          (alertKind === "notification"
            ? noticeDisplaySeconds * 1000 + REMINDER_HOLD_BUFFER_MS
            : reminderDisplaySeconds * 1000 + REMINDER_HOLD_BUFFER_MS);
        scheduleCollapseRef.current();
      }
      return;
    }
    // The passive panel is the alert's display itself: a forwarded
    // notification collapses with the notification flash time, a reminder
    // with the reminder display time. The 600ms buffer lets the collapse
    // start as the content fades instead of clipping it mid-frame.
    reminderHold.current =
      Date.now() +
      (alertKind === "notification"
        ? noticeDisplaySeconds * 1000 + REMINDER_HOLD_BUFFER_MS
        : reminderDisplaySeconds * 1000 + REMINDER_HOLD_BUFFER_MS);
    current.open(false);
    // Passive: the panel is a hint only, never a focus or pointer grab.
    void current.expand(true);
  }, [
    alertToken,
    alertKind,
    noticeAutoExpand,
    noticeDisplaySeconds,
    reminderAutoExpand,
    reminderDisplaySeconds,
    fullscreenSuppressed,
    transitioning,
    blockHoverExpand,
  ]);
  // The hold is measured from the moment the panel actually opens; wait for
  // the expansion transition to finish before arming the collapse timer.
  useEffect(() => {
    if (transitioning) return;
    if (!expanded) {
      reminderHold.current = 0;
      return;
    }
    if (reminderHoldRemaining() > 0) scheduleCollapseRef.current();
  }, [expanded, transitioning]);
  // Lay out at the final size once. Animate from the preceding border box
  // on the compositor, keeping the WebView and the native hit region stable.
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let previous: ResizeObserverSize | undefined;
    let previousExpanded = false;
    const clear = (event: AnimationEvent) => {
      if (event.target === element && event.animationName === "island-morph")
        delete element.dataset.morph;
    };
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.borderBoxSize[0];
      if (!box?.inlineSize || !box.blockSize) return;
      const before = previous;
      const opened =
        element.parentElement?.classList.contains("is-expanded") ?? false;
      const changed = previousExpanded !== opened;
      previousExpanded = opened;
      previous = box;
      if (
        !before ||
        reduced.matches ||
        element.closest('[data-app-hidden="true"]')
      )
        return;
      if (
        before.inlineSize === box.inlineSize &&
        before.blockSize === box.blockSize
      )
        return;
      element.style.setProperty(
        "--morph-x",
        String(before.inlineSize / box.inlineSize),
      );
      element.style.setProperty(
        "--morph-y",
        String(before.blockSize / box.blockSize),
      );
      if (element.dataset.morph) {
        delete element.dataset.morph;
        // Only an interrupted morph needs a restart.
        void element.offsetWidth;
      }
      element.dataset.morph = changed ? (opened ? "open" : "close") : "resize";
    });
    observer.observe(element, { box: "border-box" });
    const stopMotion = () => {
      delete element.dataset.morph;
    };
    reduced.addEventListener("change", stopMotion);
    element.addEventListener("animationend", clear);
    return () => {
      observer.disconnect();
      reduced.removeEventListener("change", stopMotion);
      element.removeEventListener("animationend", clear);
      delete element.dataset.morph;
    };
  }, []);
  // The window is a large transparent surface; keep its native hit region on
  // the visible panel so clicks in the empty area reach the apps below. The
  // region only grows while the layout animates and is tightened once the
  // frame settles, so the moving panel is never clipped.
  useEffect(() => {
    if (!isTauri()) return;
    const element = panel.current;
    if (!element) return;
    let frame = 0;
    let settle: number | undefined;
    let disposed = false;
    let lastSent: {
      x: number;
      y: number;
      width: number;
      height: number;
    } | null = null;
    const send = (settled: boolean) => {
      if (disposed) return;
      // Report the final layout box, independent of the spring transform.
      const panelRect = {
        x: element.offsetLeft,
        y: element.offsetTop,
        width: element.offsetWidth,
        height: element.offsetHeight,
      };
      const extraElement = extraBoundsActive ? extraBoundsRef?.current : null;
      // The menu is fixed. Ignore its temporary entry transform.
      const extraRect = extraElement
        ? {
            x: extraElement.offsetLeft,
            y: extraElement.offsetTop,
            width: extraElement.offsetWidth,
            height: extraElement.offsetHeight,
          }
        : null;
      const rect = unionRects(panelRect, extraRect);
      // Skip duplicate observer reports but always tighten settled bounds.
      const moved =
        !lastSent ||
        Math.abs(rect.x - lastSent.x) >= BOUNDS_EPSILON_PX ||
        Math.abs(rect.y - lastSent.y) >= BOUNDS_EPSILON_PX ||
        Math.abs(rect.width - lastSent.width) >= BOUNDS_EPSILON_PX ||
        Math.abs(rect.height - lastSent.height) >= BOUNDS_EPSILON_PX;
      if (!settled && !moved) return;
      lastSent = {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      };
      void invoke("set_island_panel_bounds", {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        settled,
        peek: peekEnabled && !expanded && !extraBoundsActive,
      }).catch(() => undefined);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        send(false);
        window.clearTimeout(settle);
        settle = window.setTimeout(() => send(true), BOUNDS_SETTLE_MS);
      });
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    if (extraBoundsActive && extraBoundsRef?.current) {
      observer.observe(extraBoundsRef.current);
    }
    const initial = window.setTimeout(
      () =>
        send(
          (!pendingMorph.current && !element.dataset.morph) ||
            extraBoundsActive,
        ),
      0,
    );
    window.addEventListener("resize", schedule);
    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      window.clearTimeout(initial);
      window.removeEventListener("resize", schedule);
    };
  }, [
    scale,
    taskbarMode,
    expanded,
    peekEnabled,
    extraBoundsActive,
    extraBoundsRef,
  ]);
  /** Marks a programmatic page switch so the synthetic mouseleave is ignored. */
  function notePageSwitch() {
    ignoreLeaveUntil.current = Date.now() + PAGE_SWITCH_LEAVE_GRACE_MS;
  }
  /** The capsule's toggle button: a completed drag is not a click. */
  function handleToggleClick() {
    if (dragMoved.current) {
      dragMoved.current = false;
      return;
    }
    cancelHoverExpand();
    openReminderPage();
    void toggleExpanded();
  }
  return {
    expanded,
    passiveExpansion,
    transitioning,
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
  };
}
