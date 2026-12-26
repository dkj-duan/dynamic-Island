import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { CalendarDays, Check, Cpu } from "lucide-react";
import { quotaRings } from "../../domain/aiQuota";
import {
  MAX_IDLE_WIDGETS,
  type AppearanceSettings,
  type IdleWidgetId,
} from "../../domain/settings";
import { QuotaRings } from "../ai/QuotaRings";
import { ProviderIcon } from "../ai/ProviderIcon";
import { formatCountdown, formatDateCountdown } from "../../domain/countdown";
import { t } from "../../services/i18n";
import {
  availableIdleWidgets,
  previewIdleWidgets,
  type IdleChangeShownAt,
  type IdleData,
} from "./idleWidgetData";
import batteryIcon from "../../assets/island/battery.png";
import bluetoothIcon from "../../assets/island/bluetooth.png";
import clockIcon from "../../assets/island/clock.png";
import countdownIcon from "../../assets/island/countdown.png";
import focusIcon from "../../assets/island/focus.png";
import musicIcon from "../../assets/island/music.png";
import streakIcon from "../../assets/island/streak.png";
import volumeIcon from "../../assets/island/volume.png";
import waterTimerIcon from "../../assets/island/water-timer.png";
import sedentaryChair from "../../assets/island/away-chair.png";
import waterDrop from "../../assets/water-drop.webp";
import pomodoroClock from "../../assets/pomodoro-clock.png";
import { IslandMascot } from "./IslandMascot";
import type { MascotReaction } from "../../domain/mascotReaction";

function IdleArt({
  src,
  className = "idle-widget-img",
}: {
  src: string;
  className?: string;
}) {
  return (
    <span className="idle-art-frame" aria-hidden="true">
      <img className={className} src={src} alt="" draggable={false} />
    </span>
  );
}

const MAX_IDLE_WIDTH = 338;
const demoMusic = [
  { title: "Midnight Drive", artist: "Nova Lane" },
  { title: "晚风漫游", artist: "Luna" },
  { title: "Ocean Lights", artist: "Kite" },
  { title: "Starlit Avenue", artist: "Echo Park" },
];

/** Real media when available; otherwise rotate through sample tracks. */
function useIdleMusic(
  preview: boolean,
  real?: { title: string; artist: string; artwork?: string | null } | null,
) {
  const [index, setIndex] = useState(() =>
    Math.floor(Math.random() * demoMusic.length),
  );
  useEffect(() => {
    if (!preview || real) return;
    const timer = window.setInterval(() => {
      setIndex((current) => {
        if (demoMusic.length < 2) return current;
        let next = current;
        while (next === current) {
          next = Math.floor(Math.random() * demoMusic.length);
        }
        return next;
      });
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [preview, real]);
  return real ?? demoMusic[index];
}

export function IdleWidgets({
  appearance,
  data,
  onReorder,
  onWidthChange,
  changeShownAt,
  changeWindowMs,
  now,
  preview,
  mascotReaction,
  reservedWidth = 0,
}: {
  appearance: AppearanceSettings;
  data: IdleData;
  onReorder?: (widgets: IdleWidgetId[]) => void;
  onWidthChange?: (width: number) => void;
  /** Change-tier tracking from the island window; the preview omits it. */
  changeShownAt?: IdleChangeShownAt;
  changeWindowMs?: number;
  now?: number;
  /** Settings preview: every enabled ambient widget, no change widgets. */
  preview?: boolean;
  mascotReaction?: MascotReaction | null;
  reservedWidth?: number;
}) {
  const [dragId, setDragId] = useState<IdleWidgetId | null>(null);
  const [overId, setOverId] = useState<IdleWidgetId | null>(null);
  const [fitLevel, setFitLevel] = useState(0);
  const fitLevelRef = useRef(0);
  const fitInputs = useRef("");
  const stopDrag = useRef<(() => void) | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);

  const widgets = preview
    ? previewIdleWidgets(appearance)
    : availableIdleWidgets(
        appearance,
        data,
        changeShownAt !== undefined &&
          changeWindowMs !== undefined &&
          now !== undefined
          ? { now, changeWindowMs, changeShownAt }
          : undefined,
      );
  const music = useIdleMusic(preview === true, data.music);
  // Settings has no island clock. Only that preview needs its own minute beat.
  const [previewNow, setPreviewNow] = useState(Date.now);
  const previewClock = preview && widgets.includes("clock");
  useEffect(() => {
    if (!previewClock) return;
    const timer = window.setTimeout(
      () => setPreviewNow(Date.now()),
      60_000 - (Date.now() % 60_000),
    );
    return () => window.clearTimeout(timer);
  }, [previewClock, previewNow]);
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(appearance.language, {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }),
    [appearance.language],
  );
  const mascotPose = mascotReaction ?? (data.music ? "listening" : null);
  // Measure only text actually painted by active widgets. Raw countdown
  // milliseconds, media position and other invisible changes do not affect fit.
  function widgetText(id: IdleWidgetId) {
    if (id === "clock") return clock.format(now ?? previewNow);
    if (id === "water" && data.water) return data.water.percent + "%";
    if (id === "pomodoro")
      return appearance.pomodoroView === "focus" && data.focusMinutes != null
        ? `${data.focusMinutes}${t("分")}`
        : appearance.pomodoroView === "cycle" && data.pomodoroCycle
          ? `${data.pomodoroCycle.done}/${data.pomodoroCycle.total}`
          : (data.pomodoros ?? 0);
    if (id === "battery" && data.battery) return data.battery.percent + "%";
    if (id === "focus" && data.focusMinutes != null)
      return `${data.focusMinutes}${t("分")}`;
    if (id === "streak" && data.streak != null)
      return `${data.streak}${t("天")}`;
    if (id === "volume" && data.volume)
      return data.volume.muted ? t("静音") : `${data.volume.percent}%`;
    if (id === "bluetooth" && data.bluetooth)
      return data.bluetooth.battery + "%";
    if (id === "countdown" && data.countdown) {
      if (data.countdown.daysLeft !== undefined) {
        return formatDateCountdown(
          data.countdown.daysLeft,
          appearance.language,
        );
      }
      return data.countdown.reached
        ? t("已到")
        : formatCountdown(data.countdown.remainingMs);
    }
    if (id === "perf" && data.perf) return data.perf.text;
    if (id === "waterTimer" && data.waterTimer)
      return "done" in data.waterTimer
        ? t("已达标")
        : "soon" in data.waterTimer
          ? t("即将")
          : "minutes" in data.waterTimer
            ? `${data.waterTimer.minutes}${t("分")}`
            : data.waterTimer.at;
    if (id === "sedentary" && data.sedentary)
      return data.sedentary.reached
        ? t("已达标")
        : `${data.sedentary.minutes}${t("分")}`;
    return "";
  }
  const labels = widgets.map(widgetText);
  const widgetKey = widgets.join(",");
  const layoutKey =
    labels.join("|") +
    (widgets.includes("quota") && data.quota
      ? ":" + quotaRings(data.quota.items).length
      : "");
  const reportedWidth = useRef(0);
  // The preview is not bound by the island's on-screen width; its wider cap
  // keeps every ambient widget readable for drag ordering. Message marks sit
  // in their own lane beside this row: IslandWindow widens the 400px panel for
  // that lane, leaving the normal 338px content cap intact for six widgets.
  const widthCap = preview
    ? 720
    : Math.min(MAX_IDLE_WIDTH, 398 - reservedWidth);
  useLayoutEffect(() => {
    const inputs = `${widgetKey}:${widthCap}:${appearance.idleStyle}`;
    if (fitInputs.current !== inputs) {
      fitInputs.current = inputs;
      if (fitLevelRef.current !== 0) {
        fitLevelRef.current = 0;
        setFitLevel(0);
        return;
      }
    }
    const element = rootRef.current;
    if (!element) return;
    const style = getComputedStyle(element);
    const padding =
      parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const gap = parseFloat(style.columnGap || style.gap) || 0;
    const children = Array.from(element.children) as HTMLElement[];
    const content =
      children.reduce((sum, child) => sum + child.offsetWidth, 0) +
      gap * Math.max(0, children.length - 1);
    const desired = Math.min(widthCap, Math.ceil(content + padding));
    if (desired > 0 && desired !== reportedWidth.current) {
      reportedWidth.current = desired;
      onWidthChange?.(desired);
    }
    // The panel otherwise keeps the width from the first render and clips the
    // tail once a value gets longer, so compact before that can happen.
    if (content + padding > widthCap + 0.5 && fitLevelRef.current < 2) {
      fitLevelRef.current += 1;
      setFitLevel(fitLevelRef.current);
    }
  }, [
    widgetKey,
    fitLevel,
    layoutKey,
    reservedWidth,
    preview,
    appearance.pomodoroView,
    onWidthChange,
    widthCap,
    appearance.idleStyle,
  ]);
  const style = { width: "fit-content", maxWidth: widthCap } as const;

  function applyMove(from: IdleWidgetId, to: IdleWidgetId) {
    if (!onReorder || from === to) return;
    // Move to the indicated slot while keeping other widgets in order.
    const order = [...appearance.idleWidgets];
    const fromIndex = order.indexOf(from);
    const toIndex = order.indexOf(to);
    if (fromIndex < 0 || toIndex < 0) return;
    order.splice(fromIndex, 1);
    order.splice(toIndex, 0, from);
    onReorder(order);
  }

  function startDrag(event: ReactPointerEvent, id: IdleWidgetId) {
    if (!onReorder || event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;
    let target: IdleWidgetId | null = null;
    const move = (current: PointerEvent) => {
      if (
        !moved &&
        Math.hypot(current.clientX - startX, current.clientY - startY) < 4
      ) {
        return;
      }
      moved = true;
      current.preventDefault();
      setDragId(id);
      const element = document
        .elementFromPoint(current.clientX, current.clientY)
        ?.closest<HTMLElement>("[data-idle-widget]");
      const next =
        (element?.dataset.idleWidget as IdleWidgetId | undefined) ?? null;
      target = next && next !== id ? next : null;
      setOverId(target);
    };
    const finish = (event?: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      stopDrag.current = null;
      if (event?.type === "pointerup" && moved && target) applyMove(id, target);
      setDragId(null);
      setOverId(null);
    };
    stopDrag.current?.();
    stopDrag.current = finish;
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }

  if (!widgets.length) {
    return (
      <div
        className={`island idle-widgets ${preview ? "is-preview" : ""} is-empty`}
        style={style}
        ref={rootRef}
      >
        <span className="idle-brand">Dynamic Island</span>
      </div>
    );
  }
  function widgetTitle(id: IdleWidgetId): string | undefined {
    if (id === "mascot") return t("小岛伙伴");
    if (id === "music") return `${music.title} · ${music.artist}`;
    if (id === "water" && data.water) {
      return `${t("喝水进度")} ${data.water.percent}%`;
    }
    if (id === "pomodoro") {
      if (appearance.pomodoroView === "focus" && data.focusMinutes != null) {
        return `${t("今日专注")} ${data.focusMinutes} ${t("分钟")}`;
      }
      if (appearance.pomodoroView === "cycle" && data.pomodoroCycle) {
        return `${t("本轮")} ${data.pomodoroCycle.done}/${data.pomodoroCycle.total}`;
      }
      return data.pomodoros != null
        ? `${t("今日番茄")} ${data.pomodoros}`
        : undefined;
    }
    if (id === "battery" && data.battery) {
      return `${t("电池")} ${data.battery.percent}%${data.battery.charging ? ` · ${t("充电中")}` : ""}`;
    }
    if (id === "focus" && data.focusMinutes != null) {
      return `${t("今日专注")} ${data.focusMinutes} ${t("分钟")}`;
    }
    if (id === "streak" && data.streak != null) {
      return `${t("连续专注")} ${data.streak} ${t("天")}`;
    }
    if (id === "volume" && data.volume) {
      return data.volume.muted
        ? t("已静音")
        : `${t("音量")} ${data.volume.percent}%`;
    }
    if (id === "bluetooth" && data.bluetooth) {
      return `${data.bluetooth.name} · ${data.bluetooth.battery}%`;
    }
    if (id === "countdown" && data.countdown) {
      const value =
        data.countdown.daysLeft !== undefined
          ? formatDateCountdown(data.countdown.daysLeft, appearance.language)
          : data.countdown.reached
            ? t("已到")
            : formatCountdown(data.countdown.remainingMs);
      return `${data.countdown.label} · ${value}`;
    }
    if (id === "perf" && data.perf) {
      return `${t("系统性能")} · ${data.perf.text}${data.perf.highLoad ? ` · ${t("高负载")}` : ""}`;
    }
    if (id === "waterTimer" && data.waterTimer) {
      if ("done" in data.waterTimer) return t("今日饮水已达标");
      if ("soon" in data.waterTimer) {
        return `${t("下次喝水提醒")} ${t("即将")}`;
      }
      if ("minutes" in data.waterTimer) {
        return `${t("下次喝水提醒")} ${data.waterTimer.minutes} ${t("分")}`;
      }
      return `${t("下次喝水提醒")} · ${data.waterTimer.tomorrow ? `${t("明天")} ` : ""}${data.waterTimer.at}`;
    }
    if (id === "sedentary" && data.sedentary) {
      // Goal met: the nudges keep running, the chip says so calmly.
      return data.sedentary.reached
        ? `${t("已达标 · 继续保持")} · ${t("已坐")} ${data.sedentary.minutes} ${t("分钟")}`
        : `${t("已坐")} ${data.sedentary.minutes} ${t("分钟")}`;
    }
    return undefined;
  }
  return (
    <div
      className={`island idle-widgets ${preview ? "is-preview" : ""} ${fitLevel === 1 ? "is-compact-1" : fitLevel === 2 ? "is-compact-2" : ""}`}
      style={style}
      ref={rootRef}
    >
      {widgets.map((id, index) => {
        const text = labels[index];
        const lowBattery =
          id === "battery" && (data.battery?.percent ?? 100) <= 20;
        const waterDone =
          id === "waterTimer" && !!data.waterTimer && "done" in data.waterTimer;
        const countdownDone =
          id === "countdown" &&
          !!data.countdown?.reached &&
          (data.countdown.daysLeft === undefined ||
            data.countdown.daysLeft === 0);
        const perfHighLoad = id === "perf" && !!data.perf?.highLoad;
        // The daily goal met: a calm goal-met state instead of the near/over
        // tones — the nudges keep running, the chip stops nagging.
        const sedentaryDone = id === "sedentary" && !!data.sedentary?.reached;
        const sedentaryNear =
          !sedentaryDone &&
          id === "sedentary" &&
          !!data.sedentary &&
          !data.sedentary.over;
        const sedentaryOver =
          !sedentaryDone && id === "sedentary" && !!data.sedentary?.over;
        // Preview only: widgets past the island's six visible slots wait in
        // the queue — dim them and mark the boundary with a divider.
        const queued = preview && index >= MAX_IDLE_WIDGETS;
        return (
          <Fragment key={id}>
            {preview && index === MAX_IDLE_WIDGETS && (
              <span className="idle-queued-divider" aria-hidden="true" />
            )}
            <span
              className={[
                "idle-widget",
                `idle-widget-${id}`,
                lowBattery && "is-low",
                perfHighLoad && "is-high-load",
                (waterDone || countdownDone || sedentaryDone) && "is-done",
                sedentaryNear && "is-near",
                sedentaryOver && "is-over",
                onReorder && "is-draggable",
                dragId === id && "is-dragging",
                overId === id && "is-drop-target",
                overId === id &&
                  dragId &&
                  widgets.indexOf(dragId) < index &&
                  "is-drop-after",
                queued && "is-queued",
              ]
                .filter(Boolean)
                .join(" ")}
              key={id}
              data-idle-widget={id}
              title={widgetTitle(id)}
              draggable={false}
              onPointerDown={(event) => startDrag(event, id)}
            >
              {id === "clock" && (
                <>
                  <IdleArt src={clockIcon} />
                  <span className="compact-clock">{text}</span>
                </>
              )}
              {id === "quota" && data.quota && (
                <>
                  {quotaRings(data.quota.items).length ? (
                    <QuotaRings
                      items={data.quota.items}
                      compact
                      provider={data.quota.provider}
                    />
                  ) : (
                    <ProviderIcon
                      provider={data.quota.provider}
                      size="normal"
                    />
                  )}
                </>
              )}
              {id === "water" && data.water && (
                <>
                  <span
                    className="idle-water-progress"
                    aria-hidden="true"
                    style={
                      {
                        "--idle-water-progress": `${Math.max(0, Math.min(100, data.water.percent))}%`,
                      } as React.CSSProperties
                    }
                  >
                    <img className="idle-widget-drop" src={waterDrop} alt="" />
                  </span>
                  <span>{text}</span>
                </>
              )}
              {id === "pomodoro" && (
                <>
                  <IdleArt className="idle-widget-tomato" src={pomodoroClock} />
                  <span>{text}</span>
                </>
              )}
              {id === "battery" && data.battery && (
                <>
                  <IdleArt src={batteryIcon} />
                  <span>{text}</span>
                </>
              )}
              {id === "focus" && data.focusMinutes != null && (
                <>
                  <IdleArt src={focusIcon} />
                  <span>{text}</span>
                </>
              )}
              {id === "streak" && data.streak != null && (
                <>
                  <IdleArt src={streakIcon} />
                  <span>{text}</span>
                </>
              )}
              {id === "volume" && data.volume && (
                <>
                  <IdleArt src={volumeIcon} />
                  <span>{text}</span>
                </>
              )}
              {id === "bluetooth" && data.bluetooth && (
                <>
                  <IdleArt src={bluetoothIcon} />
                  <span>{text}</span>
                </>
              )}
              {id === "countdown" && data.countdown && (
                <>
                  {data.countdown.daysLeft !== undefined ? (
                    <CalendarDays size={14} aria-hidden="true" />
                  ) : data.countdown.reached ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <IdleArt src={countdownIcon} />
                  )}
                  <span>{text}</span>
                </>
              )}
              {id === "perf" && data.perf && (
                <>
                  <Cpu
                    size={14}
                    className="idle-widget-perf-icon"
                    aria-hidden="true"
                  />
                  <span>{text}</span>
                </>
              )}
              {id === "waterTimer" && data.waterTimer && (
                <>
                  {"done" in data.waterTimer ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <IdleArt src={waterTimerIcon} />
                  )}
                  <span>{text}</span>
                </>
              )}
              {id === "sedentary" && data.sedentary && (
                <>
                  {data.sedentary.reached ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <IdleArt src={sedentaryChair} />
                  )}
                  <span>{text}</span>
                </>
              )}
              {id === "mascot" && (
                <IslandMascot
                  mascot={appearance.islandMascot}
                  pose={mascotPose}
                />
              )}
              {id === "music" && (
                <>
                  {data.music?.artwork ? (
                    <img
                      className="idle-widget-cover"
                      src={data.music.artwork}
                      alt=""
                    />
                  ) : (
                    <span className="idle-widget-cover is-empty">
                      <img className="idle-widget-img" src={musicIcon} alt="" />
                    </span>
                  )}
                  <span className="idle-widget-wave" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                </>
              )}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}
