import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { Segmented } from "antd";
import type { QuotaItem } from "../../domain/aiQuota";
import { ISLAND_PAGES } from "../../domain/islandPages";
import {
  visibleIslandPages,
  type AppearanceSettings,
  type IdleWidgetId,
} from "../../domain/settings";
import { MediaWave } from "./IslandParts";
import { IdleWidgets } from "./IdleWidgets";
import { PeekMascot } from "./PeekMascot";
import { ReminderBeam } from "./ReminderBeam";
import { islandColorStyle } from "./islandColors";
import { previewIdleWidgets, type IdleData } from "./idleWidgetData";
import { t } from "../../services/i18n";
import musicIcon from "../../assets/island/music.png";
import pomodoroClock from "../../assets/pomodoro-clock.png";
import waterDrop from "../../assets/water-drop.webp";

export type PreviewQuota = { provider: string; items: QuotaItem[] };

export type PreviewMode =
  "idle" | "music" | "timer" | "reminder" | "expanded" | "taskbar";

const PREVIEW_MODES: { value: PreviewMode; label: string }[] = [
  { value: "idle", label: "空闲" },
  { value: "music", label: "音乐" },
  { value: "timer", label: "计时" },
  { value: "reminder", label: "提醒" },
  { value: "expanded", label: "展开" },
  { value: "taskbar", label: "任务栏" },
];

export function IslandPreview({
  appearance,
  quota,
  water,
  pomodoros,
  onReorder,
  showModeSwitcher = true,
  initialMode = "idle",
}: {
  appearance: AppearanceSettings;
  quota?: PreviewQuota | null;
  water?: { percent: number } | null;
  pomodoros?: number | null;
  onReorder?: (widgets: IdleWidgetId[]) => void;
  showModeSwitcher?: boolean;
  initialMode?: PreviewMode;
}) {
  const [mode, setMode] = useState<PreviewMode>(initialMode);
  const stageRef = useRef<HTMLDivElement>(null);
  const capsuleRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<IdleWidgetId | null>(null);
  const [scaleCap, setScaleCap] = useState(Infinity);

  const peekEnabled =
    mode === "idle" &&
    appearance.islandMascotPlacement !== "inline" &&
    appearance.idleWidgets.includes("mascot");
  const peekSide =
    peekEnabled && appearance.snapToTop && !appearance.taskbarMode
      ? appearance.islandMascotPlacement === "peek-right"
        ? "right"
        : "left"
      : undefined;

  useLayoutEffect(() => {
    const capsule = capsuleRef.current;
    const stage = stageRef.current ?? capsule?.parentElement;
    if (!capsule || !stage) return;
    const fit = () => {
      if (
        stage.clientWidth > 16 &&
        stage.clientHeight > 4 &&
        capsule.offsetWidth &&
        capsule.offsetHeight
      ) {
        setScaleCap(
          Math.min(
            (stage.clientWidth - 16) / capsule.offsetWidth,
            (stage.clientHeight - 6) / capsule.offsetHeight,
          ),
        );
      }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    observer.observe(capsule);
    fit();
    return () => observer.disconnect();
  }, [
    mode,
    peekEnabled,
    peekSide,
    appearance.expandedShape,
    appearance.idleStyle,
    appearance.islandPagesOrder,
    appearance.hiddenIslandPages,
  ]);

  // Make idle preview widgets keyboard-focusable so ArrowLeft / ArrowRight can
  // reorder them without modifying IdleWidgets.tsx.
  useLayoutEffect(() => {
    if (mode !== "idle" || !onReorder || !capsuleRef.current) return;
    const nodes =
      capsuleRef.current.querySelectorAll<HTMLElement>("[data-idle-widget]");
    nodes.forEach((node) => {
      node.tabIndex = 0;
    });
    if (pendingFocusRef.current) {
      const target = capsuleRef.current.querySelector<HTMLElement>(
        `[data-idle-widget="${pendingFocusRef.current}"]`,
      );
      target?.focus();
      pendingFocusRef.current = null;
    }
  }, [mode, onReorder, appearance.idleWidgets, appearance.idleStyle]);

  function handleIdleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (mode !== "idle" || !onReorder) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-idle-widget]",
    );
    const id = target?.dataset.idleWidget as IdleWidgetId | undefined;
    if (!id) return;
    const visible = previewIdleWidgets(appearance);
    const currentIndex = visible.indexOf(id);
    if (currentIndex < 0) return;
    const neighborIndex =
      event.key === "ArrowLeft" ? currentIndex - 1 : currentIndex + 1;
    if (neighborIndex < 0 || neighborIndex >= visible.length) return;
    const neighborId = visible[neighborIndex];
    const nextOrder = [...appearance.idleWidgets];
    const fromIndex = nextOrder.indexOf(id);
    const toIndex = nextOrder.indexOf(neighborId);
    if (fromIndex < 0 || toIndex < 0) return;
    event.preventDefault();
    nextOrder[fromIndex] = neighborId;
    nextOrder[toIndex] = id;
    pendingFocusRef.current = id;
    onReorder(nextOrder);
  }

  // Sample values keep newly enabled widgets visible in the preview; the real
  // island only renders live data.
  const data: IdleData = {
    quota,
    water,
    pomodoros,
    battery: { percent: 76, charging: false },
    focusMinutes: 92,
    streak: 4,
    volume: { percent: 48, muted: false },
    bluetooth: { name: t("耳机"), battery: 70 },
    waterTimer: { minutes: 23 },
    countdown: { label: t("下班"), remainingMs: 2 * 3600_000, reached: false },
    pomodoroCycle: { done: 2, total: 4 },
    sedentary: { minutes: 23, over: false, reached: false },
    perf: { text: "CPU 34%", highLoad: false },
  };

  const visiblePages = visibleIslandPages(appearance);
  const pageLabels = visiblePages
    .slice(0, 4)
    .map(
      (id) =>
        ISLAND_PAGES.find((page) => page.id === id)?.label ??
        ISLAND_PAGES[0].label,
    );

  const effectiveZoom =
    mode === "expanded" || mode === "taskbar"
      ? Math.min(1, scaleCap)
      : Math.min(appearance.scale, scaleCap);

  return (
    <div className="island-preview-shell" data-preview-mode={mode}>
      {showModeSwitcher && (
        <div className="island-preview-modes">
          <Segmented
            size="small"
            aria-label={t("预览模式")}
            value={mode}
            onChange={(value) => setMode(value as PreviewMode)}
            options={PREVIEW_MODES.map((item) => ({
              value: item.value,
              label: t(item.label),
            }))}
          />
        </div>
      )}
      <div ref={stageRef} className="island-preview-canvas">
        <div
          key={mode}
          ref={capsuleRef}
          className="island-preview-fit"
          style={{
            ...islandColorStyle(appearance),
            zoom: effectiveZoom,
          }}
          data-shape={appearance.expandedShape}
          data-accent={appearance.islandAccent}
          data-idle-style={appearance.idleStyle}
          data-glass={appearance.islandMaterial === "glass" ? "on" : undefined}
          data-peek={peekEnabled || undefined}
          data-peek-side={peekSide}
          data-peek-mascot={peekSide ? appearance.islandMascot : undefined}
          onKeyDown={handleIdleKeyDown}
        >
          {mode === "idle" && (
            <>
              {peekEnabled && (
                <div
                  className="island-preview-peek"
                  data-position={appearance.islandMascotPlacement}
                  data-side={peekSide}
                >
                  <PeekMascot
                    mascot={appearance.islandMascot}
                    pose="idle"
                    side={peekSide}
                  />
                </div>
              )}
              <IdleWidgets
                key={`${appearance.idleStyle}:${appearance.idleWidgets.join(",")}`}
                appearance={appearance}
                data={data}
                onReorder={onReorder}
                preview
              />
            </>
          )}

          {mode === "music" && (
            <div className="island is-preview island-preview-capsule is-music-preview">
              <span className="island-preview-cover" aria-hidden="true">
                <img src={musicIcon} alt="" draggable={false} />
              </span>
              <span className="island-preview-track">
                <strong>Midnight Drive</strong>
                <small>
                  {appearance.islandLyrics
                    ? "♪ Streetlights glow in neon rain"
                    : "Nova Lane"}
                </small>
              </span>
              <MediaWave playing compact />
              <span
                className="island-preview-hairline"
                aria-hidden="true"
                style={{ "--preview-progress": "62%" } as CSSProperties}
              />
            </div>
          )}

          {mode === "timer" && (
            <div className="island is-preview island-preview-capsule is-timer-preview">
              <span className="idle-art-frame" aria-hidden="true">
                <img
                  className="idle-widget-tomato"
                  src={pomodoroClock}
                  alt=""
                  draggable={false}
                />
              </span>
              <span className="island-preview-timer-label">{t("专注")}</span>
              <strong className="island-preview-timer-clock">18:42</strong>
              <span
                className="island-preview-hairline is-timer"
                aria-hidden="true"
                style={{ "--preview-progress": "74%" } as CSSProperties}
              />
            </div>
          )}

          {mode === "reminder" && (
            <ReminderBeam enabled={appearance.reminderStyle === "beam"}>
              <div
                className="island is-preview island-preview-capsule is-reminder-preview"
                data-reminder={appearance.reminderStyle}
                style={{ "--alert-color": "#f0b26b" } as CSSProperties}
              >
                {appearance.reminderStyle !== "beam" && (
                  <span className="island-alert-ring" aria-hidden="true" />
                )}
                <img
                  className="island-preview-drop"
                  src={waterDrop}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                />
                <span>{t("该喝水了")}</span>
                <strong className="island-preview-reminder-val">250 ml</strong>
              </div>
            </ReminderBeam>
          )}

          {mode === "expanded" && (
            <div className="island-preview-expanded">
              <div className="island-preview-expanded-head">
                <span className="island-preview-expanded-clock">09:41</span>
                <div className="island-preview-expanded-tabs">
                  {pageLabels.map((label, index) => (
                    <span
                      key={label}
                      className={index === 0 ? "is-active" : undefined}
                    >
                      {t(label)}
                    </span>
                  ))}
                  {visiblePages.length > 4 && (
                    <span>+{visiblePages.length - 4}</span>
                  )}
                </div>
              </div>
              <div className="island-preview-expanded-body">
                <div className="island-preview-expanded-metric">
                  <span>{t("专注")}</span>
                  <strong>18:42</strong>
                </div>
                <div className="island-preview-expanded-track">
                  <strong>Midnight Drive</strong>
                  <small>Nova Lane</small>
                </div>
              </div>
            </div>
          )}

          {mode === "taskbar" && (
            <div className="island-preview-taskbar-scene">
              <div className="island-preview-upward-ghost" aria-hidden="true">
                <span />
                <span />
              </div>
              <div className="island-preview-taskbar-bar">
                <div className="island is-preview island-preview-capsule is-taskbar-pill">
                  <span className="compact-clock">09:41</span>
                  <span className="island-preview-taskbar-dot" />
                  <span>72%</span>
                </div>
                <div
                  className="island-preview-taskbar-icons"
                  aria-hidden="true"
                >
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
