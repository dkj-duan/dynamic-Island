import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Droplets,
  Mic,
  MicOff,
  Moon,
  Pause,
  Play,
  Settings2,
} from "lucide-react";
import { t } from "../../services/i18n";
import { computeContextMenuPosition } from "./islandHelpers";

export type ContextMenuState = {
  x: number;
  y: number;
} | null;

type IslandContextMenuProps = {
  menu: ContextMenuState;
  menuRef: React.RefObject<HTMLDivElement | null>;
  taskbarMode: boolean;
  expanded: boolean;
  timerStatus: "idle" | "running" | "paused" | "finished";
  micMuted: boolean;
  dndEnabled: boolean;
  onClose: () => void;
  onToggleExpand: () => void;
  onDrinkWater: () => void;
  onToggleFocus: () => void;
  onToggleMicMute: () => void;
  onToggleDnd: () => void;
  onOpenSettings: () => void;
};

const ESTIMATED_MENU_SIZE = { width: 168, height: 196 };

export function IslandContextMenu({
  menu,
  menuRef,
  taskbarMode,
  expanded,
  timerStatus,
  micMuted,
  dndEnabled,
  onClose,
  onToggleExpand,
  onDrinkWater,
  onToggleFocus,
  onToggleMicMute,
  onToggleDnd,
  onOpenSettings,
}: IslandContextMenuProps) {
  const [measured, setMeasured] = useState(ESTIMATED_MENU_SIZE);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    // Transforms during the entrance animation must not shrink the clamp.
    const { offsetWidth: width, offsetHeight: height } = menuRef.current;
    if (width && height) setMeasured({ width, height });
  }, [menu, menuRef, expanded, timerStatus, micMuted, dndEnabled]);

  useEffect(() => {
    if (!menu) return;
    const root = menuRef.current;
    const items = Array.from(
      root?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    const previous = document.activeElement;
    items[0]?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        menuRef.current.contains(event.target)
      ) {
        return;
      }
      onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        if (previous instanceof HTMLElement)
          previous.focus({ preventScroll: true });
      } else if (
        items.length &&
        ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
      ) {
        event.preventDefault();
        const index = items.findIndex(
          (item) => item === document.activeElement,
        );
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
                items.length;
        items[next].focus({ preventScroll: true });
      } else if (event.key === "Tab") {
        onCloseRef.current();
      }
    };
    const onDismiss = () => onCloseRef.current();

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("wheel", onDismiss, { passive: true });
    window.addEventListener("scroll", onDismiss, true);
    window.addEventListener("blur", onDismiss);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("wheel", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
      window.removeEventListener("blur", onDismiss);
    };
  }, [menu, menuRef]);

  if (!menu) return null;

  const viewport = {
    width: typeof window !== "undefined" ? window.innerWidth : 440,
    height: typeof window !== "undefined" ? window.innerHeight : 320,
  };
  const pos = computeContextMenuPosition(menu, measured, viewport, taskbarMode);

  function invokeAction(action: () => void) {
    onClose();
    action();
  }

  const focusLabel =
    timerStatus === "running"
      ? t("暂停专注")
      : timerStatus === "paused"
        ? t("继续专注")
        : timerStatus === "finished"
          ? t("知道了")
          : t("开始专注");

  return (
    <div
      ref={menuRef}
      className="island-context-menu"
      role="menu"
      aria-label={t("快捷操作")}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button
        type="button"
        role="menuitem"
        className="island-context-item"
        onClick={() => invokeAction(onToggleExpand)}
      >
        {expanded ? (
          <ChevronUp size={13} aria-hidden="true" />
        ) : (
          <ChevronDown size={13} aria-hidden="true" />
        )}
        <span>{expanded ? t("收起面板") : t("展开面板")}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="island-context-item"
        onClick={() => invokeAction(onDrinkWater)}
      >
        <Droplets size={13} aria-hidden="true" />
        <span>{t("喝一杯水")}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="island-context-item"
        onClick={() => invokeAction(onToggleFocus)}
      >
        {timerStatus === "running" ? (
          <Pause size={13} aria-hidden="true" />
        ) : (
          <Play size={13} aria-hidden="true" />
        )}
        <span>{focusLabel}</span>
      </button>
      <div className="island-context-sep" role="separator" />
      <button
        type="button"
        role="menuitem"
        className={`island-context-item ${micMuted ? "is-active" : ""}`}
        onClick={() => invokeAction(onToggleMicMute)}
      >
        {micMuted ? (
          <Mic size={13} aria-hidden="true" />
        ) : (
          <MicOff size={13} aria-hidden="true" />
        )}
        <span>{micMuted ? t("取消麦克风静音") : t("静音麦克风")}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={`island-context-item ${dndEnabled ? "is-active" : ""}`}
        onClick={() => invokeAction(onToggleDnd)}
      >
        <Moon size={13} aria-hidden="true" />
        <span>{dndEnabled ? t("关闭勿扰模式") : t("开启勿扰模式")}</span>
      </button>
      <div className="island-context-sep" role="separator" />
      <button
        type="button"
        role="menuitem"
        className="island-context-item"
        onClick={() => invokeAction(onOpenSettings)}
      >
        <Settings2 size={13} aria-hidden="true" />
        <span>{t("打开设置")}</span>
      </button>
    </div>
  );
}
