import {
  Alert,
  App,
  Button,
  InputNumber,
  Select,
  Segmented,
  Space,
  Switch,
  Tooltip,
  Typography,
} from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppearanceSettings, HotkeySetting } from "../../domain/settings";
import { Section, SettingRow } from "./ui/Section";
import { IslandPreview } from "../island/IslandPreview";
import { t } from "../../services/i18n";

type MonitorInfo = {
  id: string;
  name: string;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
};

/** Maps a captured key to the normalized form Rust parses, or null to wait. */
function capturedKey(event: KeyboardEvent): string | null {
  const key = event.key;
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  if (/^[0-9]$/.test(key)) return key;
  if (/^F(?:1[0-9]?|2[0-4]|[1-9])$/.test(key)) return key;
  if (key === " ") return "Space";
  return null;
}

/** Same window the native layer uses to decide a double press. */
const DOUBLE_PRESS_WINDOW = 700;
const collapsePresets = [0, 1, 3, 5, 10, 15];

/** Maps a lone modifier keydown to its recorded name, or null to ignore it.
 * Win is excluded: its double press fights the Start menu. */
function modifierFromKey(key: string): string | null {
  if (key === "Control") return "Ctrl";
  if (key === "Shift") return "Shift";
  if (key === "Alt") return "Alt";
  return null;
}

/** A lone modifier recorded as a double press reads as「双击 Alt」. */
function formatHotkey(setting: HotkeySetting): string {
  if (setting.double && /^(?:Ctrl|Shift|Alt)$/i.test(setting.combo)) {
    return `${t("双击")} ${setting.combo}`;
  }
  return `${setting.combo}${setting.double ? t("（双击）") : ""}`;
}

// Windows registers the combination itself, irrespective of double press.
function normalizedCombo(combo: string) {
  return combo
    .toLowerCase()
    .split("+")
    .map((part) => part.trim())
    .sort()
    .join("+");
}

function HotkeyRow({
  title,
  fallback,
  setting,
  disabled,
  onChange,
}: {
  title: string;
  fallback: HotkeySetting;
  setting: HotkeySetting | null;
  disabled: boolean;
  onChange: (next: HotkeySetting | null) => void;
}) {
  const [recording, setRecording] = useState(false);
  // A lone modifier waits for a quick second press; without one the gesture
  // is discarded, because a single modifier cannot be a global hotkey.
  const [pendingModifier, setPendingModifier] = useState<string | null>(null);
  const modifierTimer = useRef<number | null>(null);
  function clearPendingModifier() {
    if (modifierTimer.current !== null) {
      window.clearTimeout(modifierTimer.current);
      modifierTimer.current = null;
    }
    setPendingModifier(null);
  }
  function stopRecording() {
    clearPendingModifier();
    setRecording(false);
  }
  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      stopRecording();
      return;
    }
    // Held keys auto-repeat and would fake a double press.
    if (event.repeat) return;
    const key = capturedKey(event);
    if (key !== null) {
      const modifiers: string[] = [];
      if (event.ctrlKey) modifiers.push("Ctrl");
      if (event.shiftKey) modifiers.push("Shift");
      if (event.altKey) modifiers.push("Alt");
      if (event.metaKey) modifiers.push("Win");
      // A bare letter, digit or Space would swallow normal typing system-wide.
      if (
        (/^[A-Z0-9]$/.test(key) || key === "Space") &&
        modifiers.length === 0
      ) {
        clearPendingModifier();
        return;
      }
      clearPendingModifier();
      onChange({ combo: [...modifiers, key].join("+"), double: false });
      setRecording(false);
      return;
    }
    const modifier = modifierFromKey(event.key);
    if (modifier === null) return;
    if (pendingModifier === modifier) {
      clearPendingModifier();
      onChange({ combo: modifier, double: true });
      setRecording(false);
      return;
    }
    clearPendingModifier();
    setPendingModifier(modifier);
    modifierTimer.current = window.setTimeout(() => {
      modifierTimer.current = null;
      setPendingModifier(null);
    }, DOUBLE_PRESS_WINDOW + 50);
  }
  // Recording state dies with the row; only the pending timer must be
  // cleared so a late fire cannot touch an unmounted component.
  useEffect(() => {
    const timer = modifierTimer;
    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
      }
    };
  }, []);
  return (
    <SettingRow title={title}>
      <div className="hotkey-controls">
        {recording ? (
          <Button
            size="small"
            type="primary"
            key="recording"
            className="hotkey-recording"
            autoFocus
            onKeyDown={handleKeyDown}
            onBlur={stopRecording}
          >
            {pendingModifier
              ? t("再按一次录为双击，等待则取消")
              : t("按下组合键，Esc 取消")}
          </Button>
        ) : (
          <Button
            size="small"
            className="hotkey-recorder"
            aria-label={setting ? `${title} · ${formatHotkey(setting)}` : title}
            disabled={disabled || !setting}
            onClick={() => setRecording(true)}
          >
            {setting ? <kbd>{setting.combo}</kbd> : t("已关闭")}
          </Button>
        )}
        <Tooltip title={t("双击")}>
          <Button
            size="small"
            className="hotkey-double"
            aria-pressed={!!setting?.double}
            aria-label={`${title} · ${t("双击")}`}
            disabled={
              disabled ||
              !setting ||
              recording ||
              /^(Ctrl|Shift|Alt)$/i.test(setting.combo)
            }
            onClick={() =>
              setting && onChange({ ...setting, double: !setting.double })
            }
          >
            2×
          </Button>
        </Tooltip>
        <Switch
          aria-label={title}
          size="small"
          disabled={disabled}
          checked={!!setting}
          onChange={(checked) => onChange(checked ? fallback : null)}
        />
      </div>
    </SettingRow>
  );
}

export function BehaviorSettings({
  appearance,
  onAppearanceChange,
  canEdit,
}: {
  appearance: AppearanceSettings;
  onAppearanceChange: (value: AppearanceSettings) => void;
  canEdit: boolean;
}) {
  const [collapseDraft, setCollapseDraft] = useState<
    number | null | undefined
  >();
  const hotkeyTitles = {
    focus: t("开始 / 暂停专注"),
    water: t("记一杯水"),
    island: t("展开 / 收起灵动岛"),
    micMute: t("麦克风静音"),
    dnd: t("勿扰模式"),
  };

  const hotkeys = {
    focus: "hotkeyFocus",
    water: "hotkeyWater",
    island: "hotkeyIsland",
    micMute: "hotkeyMicMute",
    dnd: "hotkeyDnd",
  } as const;
  type Action = keyof typeof hotkeys;

  const { message } = App.useApp();
  const desktop = isTauri();

  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [monitorsLoading, setMonitorsLoading] = useState(false);
  const [monitorBusy, setMonitorBusy] = useState(false);

  const loadMonitors = useCallback(async () => {
    if (!desktop) return;
    setMonitorsLoading(true);
    try {
      const list = await invoke<MonitorInfo[]>("list_monitors");
      setMonitors(list ?? []);
    } catch {
      message.error(t("无法读取显示器列表"));
    } finally {
      setMonitorsLoading(false);
    }
  }, [desktop, message]);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void invoke<MonitorInfo[]>("list_monitors")
      .then((list) => {
        if (active) setMonitors(list ?? []);
      })
      .catch(() => {
        if (active) message.error(t("无法读取显示器列表"));
      });
    return () => {
      active = false;
    };
  }, [desktop, message]);

  const currentAppearance = useRef(appearance);
  useEffect(() => {
    currentAppearance.current = appearance;
  }, [appearance]);
  async function selectMonitor(value: string) {
    const monitorId = value || null;
    if (!desktop) {
      onAppearanceChange({ ...appearance, targetMonitorId: monitorId });
      return;
    }
    setMonitorBusy(true);
    try {
      await invoke("set_island_monitor", { monitorId });
      onAppearanceChange({
        ...currentAppearance.current,
        targetMonitorId: monitorId,
      });
    } catch {
      message.error(t("切换显示器失败"));
    } finally {
      setMonitorBusy(false);
    }
  }

  function changeHotkey(action: Action, next: HotkeySetting | null) {
    if (next) {
      const conflict = (Object.keys(hotkeys) as Action[]).find((other) => {
        const current = appearance[hotkeys[other]];
        return (
          other !== action &&
          current &&
          normalizedCombo(current.combo) === normalizedCombo(next.combo)
        );
      });
      if (conflict) {
        message.error(
          t("快捷键已被占用，请选择其他组合。") +
            " (" +
            hotkeyTitles[conflict] +
            ")",
        );
        return;
      }
    }
    onAppearanceChange({ ...appearance, [hotkeys[action]]: next });
  }

  const [positionReset, setPositionReset] = useState(false);
  const [customCollapse, setCustomCollapse] = useState(
    () => !collapsePresets.includes(appearance.autoCollapseSeconds),
  );
  const showCustomCollapse =
    customCollapse || !collapsePresets.includes(appearance.autoCollapseSeconds);
  const [taskbarError, setTaskbarError] = useState(false);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [hotkeyFailures, setHotkeyFailures] = useState<
    { action: Action; combo: string }[]
  >([]);

  // Applying here too shows which combos another program already holds; the
  // island applies the same configuration for its own runtime.
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void invoke<{ action: Action; combo: string }[]>("apply_hotkeys", {
      config: {
        focus: appearance.hotkeyFocus,
        water: appearance.hotkeyWater,
        island: appearance.hotkeyIsland,
        micMute: appearance.hotkeyMicMute,
        dnd: appearance.hotkeyDnd,
      },
    })
      .then((failures) => {
        if (active) setHotkeyFailures(failures ?? []);
      })
      .catch(() => {
        if (active) setHotkeyFailures([]);
      });
    return () => {
      active = false;
    };
  }, [
    desktop,
    appearance.hotkeyFocus,
    appearance.hotkeyWater,
    appearance.hotkeyIsland,
    appearance.hotkeyMicMute,
    appearance.hotkeyDnd,
  ]);
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void invoke<boolean>("get_autostart")
      .then((value) => {
        if (active) setAutostart(value);
      })
      .catch(() => {
        if (active) setAutostart(null);
      });
    return () => {
      active = false;
    };
  }, [desktop]);
  // The tray menu has its own toggle; keep this switch in step with it.
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<boolean>("autostart-changed", ({ payload }) => {
      if (active) setAutostart(!!payload);
    })
      .then((dispose) => {
        if (active) unlisten = dispose;
        else dispose();
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, [desktop]);
  async function toggleAutostart(enabled: boolean) {
    setAutostartBusy(true);
    try {
      await invoke("set_autostart", { enabled });
      setAutostart(enabled);
      message.success(t(enabled ? "已开启开机自启动" : "已关闭开机自启动"));
    } catch {
      message.error(t("开机自启动设置失败"));
      void invoke<boolean>("get_autostart")
        .then(setAutostart)
        .catch(() => undefined);
    } finally {
      setAutostartBusy(false);
    }
  }

  function toggleDnd(enabled: boolean) {
    onAppearanceChange({ ...appearance, dndEnabled: enabled });
  }

  const monitorOptions = [
    { value: "", label: t("跟随主屏") },
    ...monitors.map((item) => ({
      value: item.id,
      label: `${item.name}${item.isPrimary ? ` (${t("主显示器")})` : ""} · ${item.width}×${item.height} (${Math.round(item.scaleFactor * 100)}%)`,
    })),
  ];
  if (
    appearance.targetMonitorId &&
    !monitors.some((item) => item.id === appearance.targetMonitorId)
  ) {
    monitorOptions.push({
      value: appearance.targetMonitorId,
      label: appearance.targetMonitorId,
    });
  }

  return (
    <div
      className="antd-stack behavior-layout"
      data-custom-collapse={showCustomCollapse || undefined}
    >
      <Section title={t("胶囊交互")}>
        <SettingRow title={t("展开方式")}>
          <Segmented
            value={appearance.expandTrigger}
            disabled={!canEdit}
            onChange={(value) =>
              onAppearanceChange({
                ...appearance,
                expandTrigger: value as "click" | "hover",
              })
            }
            options={[
              { value: "click", label: t("点击展开") },
              { value: "hover", label: t("悬停展开") },
            ]}
          />
        </SettingRow>
        <SettingRow title={t("全屏时隐藏灵动岛")}>
          <Switch
            checked={appearance.fullscreenAvoid}
            disabled={!canEdit}
            onChange={(checked) =>
              onAppearanceChange({ ...appearance, fullscreenAvoid: checked })
            }
          />
        </SettingRow>
        <SettingRow
          title={t("滚轮调节音量")}
          description={t("在胶囊上滚动鼠标滚轮调节系统音量。")}
        >
          <Switch
            checked={appearance.scrollVolumeEnabled}
            disabled={!canEdit}
            onChange={(checked) =>
              onAppearanceChange({
                ...appearance,
                scrollVolumeEnabled: checked,
              })
            }
          />
        </SettingRow>
        <SettingRow title={t("勿扰模式")}>
          <Switch
            checked={appearance.dndEnabled}
            disabled={!canEdit}
            onChange={toggleDnd}
          />
        </SettingRow>
        <SettingRow title={t("鼠标离开后自动收起")}>
          <Space wrap size="small">
            <Select
              aria-label={t("鼠标离开后自动收起")}
              style={{ width: 100 }}
              value={
                showCustomCollapse ? "custom" : appearance.autoCollapseSeconds
              }
              disabled={!canEdit}
              onChange={(value) => {
                if (value === "custom") {
                  setCustomCollapse(true);
                  return;
                }
                setCustomCollapse(false);
                onAppearanceChange({
                  ...appearance,
                  autoCollapseSeconds: value as number,
                });
              }}
              options={[
                { value: 0, label: t("立即") },
                { value: 1, label: t("1 秒") },
                { value: 3, label: t("3 秒") },
                { value: 5, label: t("5 秒") },
                { value: 10, label: t("10 秒") },
                { value: 15, label: t("15 秒") },
                { value: "custom", label: t("自定义") },
              ]}
            />
            {showCustomCollapse && (
              <InputNumber
                aria-label={t("自定义收起时长（秒）")}
                min={0}
                max={60}
                step={0.1}
                precision={1}
                value={
                  collapseDraft === undefined
                    ? appearance.autoCollapseSeconds
                    : collapseDraft
                }
                onChange={setCollapseDraft}
                disabled={!canEdit}
                onBlur={(event) => {
                  const input = event.currentTarget.value.trim();
                  setCollapseDraft(undefined);
                  const parsed = Number(input);
                  if (!input || !Number.isFinite(parsed)) return;
                  const seconds =
                    Math.round(Math.max(0, Math.min(60, parsed)) * 10) / 10;
                  if (seconds !== appearance.autoCollapseSeconds)
                    onAppearanceChange({
                      ...appearance,
                      autoCollapseSeconds: seconds,
                    });
                }}
                onPressEnter={(event) => event.currentTarget.blur()}
                suffix={t("秒")}
                style={{ width: 116 }}
              />
            )}
          </Space>
        </SettingRow>
        <SettingRow title={t("目标显示器")}>
          <Space size={6}>
            <Select
              size="small"
              aria-label={t("目标显示器")}
              popupMatchSelectWidth={false}
              className="behavior-monitor-select"
              value={appearance.targetMonitorId ?? ""}
              loading={monitorsLoading || monitorBusy}
              disabled={!canEdit || !desktop || monitorBusy}
              options={monitorOptions}
              onChange={(value) => void selectMonitor(value)}
            />
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={monitorsLoading}
              disabled={!desktop || monitorBusy}
              aria-label={t("刷新显示器")}
              title={t("刷新显示器")}
              onClick={() => void loadMonitors()}
            />
          </Space>
        </SettingRow>
        <SettingRow title={t("任务栏模式")}>
          <Switch
            checked={appearance.taskbarMode}
            disabled={!canEdit || !desktop}
            onChange={(checked) => {
              setTaskbarError(false);
              if (!checked) {
                onAppearanceChange({ ...appearance, taskbarMode: false });
                return;
              }
              void invoke("check_taskbar_mode")
                .then(() => {
                  onAppearanceChange({ ...appearance, taskbarMode: true });
                })
                .catch(() => {
                  setTaskbarError(true);
                });
            }}
          />
          {taskbarError && (
            <Typography.Text type="danger" role="alert">
              {t("无法放置到任务栏，请检查任务栏位置和灵动岛大小。")}
            </Typography.Text>
          )}
        </SettingRow>
        <SettingRow
          title={t("吸附屏幕顶部")}
          description={t(
            "拖动松手或开启开关时，靠近屏幕顶部会自动贴齐顶端；任务栏模式下不生效。",
          )}
        >
          <Switch
            checked={appearance.snapToTop}
            disabled={!canEdit}
            onChange={(checked) =>
              onAppearanceChange({ ...appearance, snapToTop: checked })
            }
          />
        </SettingRow>
        <SettingRow title={t("开机自启动")}>
          <Switch
            checked={!!autostart}
            disabled={!canEdit || autostartBusy || autostart === null}
            loading={autostartBusy}
            onChange={(checked) => void toggleAutostart(checked)}
          />
        </SettingRow>
      </Section>

      <div className="behavior-side-col">
        <Section title={t("全局快捷键")}>
          <HotkeyRow
            title={hotkeyTitles.focus}
            fallback={{ combo: "Ctrl+Alt+P", double: false }}
            disabled={!canEdit}
            setting={appearance.hotkeyFocus}
            onChange={(next) => changeHotkey("focus", next)}
          />
          <HotkeyRow
            title={hotkeyTitles.water}
            fallback={{ combo: "Ctrl+Alt+W", double: false }}
            disabled={!canEdit}
            setting={appearance.hotkeyWater}
            onChange={(next) => changeHotkey("water", next)}
          />
          <HotkeyRow
            title={hotkeyTitles.island}
            fallback={{ combo: "Ctrl+Alt+E", double: false }}
            disabled={!canEdit}
            setting={appearance.hotkeyIsland}
            onChange={(next) => changeHotkey("island", next)}
          />
          <HotkeyRow
            title={hotkeyTitles.micMute}
            fallback={{ combo: "Ctrl+Alt+M", double: false }}
            disabled={!canEdit}
            setting={appearance.hotkeyMicMute}
            onChange={(next) => changeHotkey("micMute", next)}
          />
          <HotkeyRow
            title={hotkeyTitles.dnd}
            fallback={{ combo: "Ctrl+Alt+D", double: false }}
            disabled={!canEdit}
            setting={appearance.hotkeyDnd}
            onChange={(next) => changeHotkey("dnd", next)}
          />
          {hotkeyFailures.length > 0 && (
            <Alert
              type="warning"
              className="hotkey-alert"
              role="alert"
              showIcon
              title={
                <>
                  {t("注册失败，可能被其他程序占用：")}
                  {hotkeyFailures
                    .map(
                      (failure) =>
                        `${hotkeyTitles[failure.action] ?? failure.action} ${failure.combo}`,
                    )
                    .join("、")}
                </>
              }
            />
          )}
        </Section>

        <Section
          title={t("桌面预览")}
          className="behavior-preview"
          extra={
            <span className="section-inline-note">
              {t(
                appearance.expandTrigger === "hover" ? "悬停展开" : "点击展开",
              )}
            </span>
          }
        >
          <div className="preview-stage">
            <IslandPreview appearance={appearance} showModeSwitcher={false} />
          </div>
          <SettingRow title={t("灵动岛位置")}>
            <Button
              size="small"
              disabled={!desktop || monitorBusy || positionReset}
              onClick={() => {
                if (appearance.taskbarMode)
                  onAppearanceChange({ ...appearance, taskbarMode: false });
                void invoke("reset_island_position", {
                  monitorId: appearance.targetMonitorId ?? "",
                })
                  .then(() => {
                    setPositionReset(true);
                    window.setTimeout(() => setPositionReset(false), 1600);
                  })
                  .catch(() => undefined);
              }}
            >
              {positionReset ? t("已恢复") : t("恢复默认位置")}
            </Button>
          </SettingRow>
        </Section>
      </div>
    </div>
  );
}
