import { navigateRadioGroup } from "./ui/radioNavigation";
import {
  Button,
  Input,
  Select,
  Slider,
  Space,
  Switch,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleFilled,
  PlusOutlined,
  SoundOutlined,
} from "@ant-design/icons";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { AppearanceSettings, ReminderStyle } from "../../domain/settings";
import { emitTo } from "@tauri-apps/api/event";
import { Section, SettingRow } from "./ui/Section";
import { t } from "../../services/i18n";
import { playReminderCue } from "../../services/sound";
import { ReminderBeam } from "../island/ReminderBeam";

const MAX_BLOCKED_APPS = 32;

const styleOptions: { value: ReminderStyle; label: string }[] = [
  { value: "breathe", label: "呼吸描边" },
  { value: "sweep", label: "光晕扫过" },
  { value: "pulse", label: "脉冲闪烁" },
  { value: "beam", label: "边框流光" },
  { value: "none", label: "仅颜色" },
];

export function ReminderSettings({
  appearance,
  onAppearanceChange,
  canEdit,
}: {
  appearance: AppearanceSettings;
  onAppearanceChange: (value: AppearanceSettings) => void;
  canEdit: boolean;
}) {
  const [notificationAccess, setNotificationAccess] = useState<
    "allowed" | "denied" | "unspecified" | "error" | null
  >(null);
  const [previewStatus, setPreviewStatus] = useState("");
  const [blockedInput, setBlockedInput] = useState("");

  async function previewNotification() {
    try {
      await emitTo("island", "system-notice-preview", {
        kind: "notification",
        label: t("通知演示"),
        value: t("这是一条用于预览的示例通知。"),
        source: "system",
      });
      setPreviewStatus(t("示例通知已发送到灵动岛。"));
    } catch {
      setPreviewStatus(t("演示发送失败，请确认灵动岛正在运行。"));
    }
  }
  const accessRequest = useRef(0);
  const refreshNotificationAccess = useCallback(() => {
    if (!isTauri()) return;
    const request = ++accessRequest.current;
    void invoke<"allowed" | "denied" | "unspecified">("get_notification_access")
      .then((value) => {
        if (request === accessRequest.current) setNotificationAccess(value);
      })
      .catch(() => {
        if (request === accessRequest.current) setNotificationAccess("error");
      });
  }, []);
  useEffect(() => {
    refreshNotificationAccess();
    window.addEventListener("focus", refreshNotificationAccess);
    return () => {
      window.removeEventListener("focus", refreshNotificationAccess);
    };
  }, [refreshNotificationAccess]);

  function toggleDnd(enabled: boolean) {
    onAppearanceChange({ ...appearance, dndEnabled: enabled });
  }

  function addBlockedApp() {
    const trimmed = blockedInput.trim();
    if (!trimmed) return;
    if (appearance.notificationBlockedApps.length >= MAX_BLOCKED_APPS) return;
    const exists = appearance.notificationBlockedApps.some(
      (entry) => entry.toLowerCase() === trimmed.toLowerCase(),
    );
    setBlockedInput("");
    if (exists) return;
    onAppearanceChange({
      ...appearance,
      notificationBlockedApps: [...appearance.notificationBlockedApps, trimmed],
    });
  }

  function removeBlockedApp(target: string) {
    onAppearanceChange({
      ...appearance,
      notificationBlockedApps: appearance.notificationBlockedApps.filter(
        (entry) => entry !== target,
      ),
    });
  }

  const atBlockedLimit =
    appearance.notificationBlockedApps.length >= MAX_BLOCKED_APPS;

  return (
    <div className="antd-stack reminder-layout">
      <Section title={t("提醒动效")} className="reminder-effects-card">
        <div className="preview-stage reminder-example">
          <ReminderBeam enabled={appearance.reminderStyle === "beam"}>
            <span
              className="reminder-style-stage"
              data-reminder={appearance.reminderStyle}
              style={{ "--alert-color": "#f0b26b" } as CSSProperties}
            >
              {appearance.reminderStyle !== "beam" && (
                <span className="island-alert-ring" aria-hidden="true" />
              )}
              <SoundOutlined />
              <span>{t("亮度")}</span>
              <strong>75%</strong>
            </span>
          </ReminderBeam>
        </div>
        <div
          className="reminder-style-grid"
          role="radiogroup"
          onKeyDown={navigateRadioGroup}
          aria-label={t("提醒动效")}
        >
          {styleOptions.map((option) => {
            const selected = appearance.reminderStyle === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                tabIndex={selected ? 0 : -1}
                aria-checked={selected}
                className={`reminder-style-tile ${selected ? "is-selected" : ""}`}
                disabled={!canEdit}
                onClick={() =>
                  onAppearanceChange({
                    ...appearance,
                    reminderStyle: option.value,
                  })
                }
              >
                <span className="reminder-style-name">
                  {t(option.label)}
                  <CheckCircleFilled
                    className={`reminder-style-check ${selected ? "" : "is-hidden"}`}
                    aria-hidden="true"
                  />
                </span>
              </button>
            );
          })}
        </div>
        <div className="reminder-left-rows">
          <SettingRow title={t("开启提醒音")}>
            <Switch
              checked={appearance.soundEnabled}
              disabled={!canEdit}
              onChange={(checked) =>
                onAppearanceChange({ ...appearance, soundEnabled: checked })
              }
            />
          </SettingRow>
          <div className="reminder-sound-row">
            <div className="antd-setting-title">{t("提醒音量")}</div>
            <div className="reminder-sound-controls">
              <Slider
                min={0}
                max={100}
                value={appearance.soundVolume}
                disabled={!canEdit}
                aria-label={t("提醒音量")}
                className="reminder-sound-slider"
                onChange={(value) =>
                  onAppearanceChange({ ...appearance, soundVolume: value })
                }
              />
              <span className="reminder-sound-value">
                {appearance.soundVolume}%
              </span>
              <Button
                size="small"
                icon={<SoundOutlined />}
                disabled={!canEdit || appearance.soundVolume === 0}
                onClick={() =>
                  playReminderCue("pomodoro", appearance.soundVolume)
                }
              >
                {t("试听")}
              </Button>
            </div>
          </div>
          <SettingRow title={t("勿扰模式")}>
            <Switch
              checked={appearance.dndEnabled}
              disabled={!canEdit}
              onChange={toggleDnd}
            />
          </SettingRow>
          <SettingRow
            title={t("提醒显示时长")}
            description={t(
              "喝水、新邮件等提醒的停留时间；验证码保持到过期，计时完成等你确认。",
            )}
          >
            <Select
              size="small"
              className="compact-duration-select"
              aria-label={t("提醒显示时长")}
              value={appearance.reminderDisplaySeconds}
              disabled={!canEdit}
              onChange={(value) =>
                onAppearanceChange({
                  ...appearance,
                  reminderDisplaySeconds: value as number,
                })
              }
              options={[
                { value: 10, label: t("10 秒") },
                { value: 20, label: t("20 秒") },
                { value: 30, label: t("30 秒") },
                { value: 60, label: t("60 秒") },
              ]}
            />
          </SettingRow>
        </div>
      </Section>

      <Section
        title={t("应用通知转发")}
        className="reminder-forward-card"
        description={t(
          "把系统通知转发到灵动岛胶囊，内容只在本地显示；需要在系统设置中授予通知访问权限。",
        )}
      >
        <div className="reminder-notification-grid">
          <div className="reminder-grid-span">
            <SettingRow
              title={t("提醒时自动展开")}
              description={t("验证码、喝水、久坐和计时结束时会自动打开面板。")}
            >
              <Switch
                checked={appearance.reminderAutoExpand}
                disabled={!canEdit}
                onChange={(checked) =>
                  onAppearanceChange({
                    ...appearance,
                    reminderAutoExpand: checked,
                  })
                }
              />
            </SettingRow>
          </div>
          <SettingRow title={t("转发系统通知")}>
            <Switch
              checked={appearance.forwardNotifications}
              disabled={!canEdit}
              onChange={(checked) => {
                onAppearanceChange({
                  ...appearance,
                  forwardNotifications: checked,
                });
                refreshNotificationAccess();
              }}
            />
          </SettingRow>
          <SettingRow title={t("显示消息内容")}>
            <Switch
              checked={appearance.noticeShowText}
              disabled={!canEdit || !appearance.forwardNotifications}
              onChange={(checked) =>
                onAppearanceChange({ ...appearance, noticeShowText: checked })
              }
            />
          </SettingRow>
          <SettingRow title={t("收到通知时")}>
            <Select
              size="small"
              className="compact-notification-select"
              aria-label={t("收到通知时")}
              value={appearance.noticeExpand ? "expand" : "capsule"}
              disabled={!canEdit || !appearance.forwardNotifications}
              onChange={(value) =>
                onAppearanceChange({
                  ...appearance,
                  noticeExpand: value === "expand",
                })
              }
              options={[
                { value: "capsule", label: t("显示在胶囊上") },
                { value: "expand", label: t("展开灵动岛") },
              ]}
            />
          </SettingRow>
          <SettingRow title={t("通知显示时长")}>
            <Select
              size="small"
              className="compact-duration-select"
              aria-label={t("通知显示时长")}
              value={appearance.noticeDisplaySeconds}
              disabled={!canEdit || !appearance.forwardNotifications}
              onChange={(value) =>
                onAppearanceChange({
                  ...appearance,
                  noticeDisplaySeconds: value as number,
                })
              }
              options={[
                { value: 3, label: t("3 秒") },
                { value: 5, label: t("5 秒") },
                { value: 10, label: t("10 秒") },
                { value: 15, label: t("15 秒") },
              ]}
            />
          </SettingRow>
          <div className="reminder-grid-span">
            <SettingRow
              title={t("通知演示")}
              description={previewStatus || t("使用示例内容预览通知效果。")}
            >
              <Button
                size="small"
                disabled={!isTauri()}
                onClick={() => void previewNotification()}
              >
                {t("演示")}
              </Button>
            </SettingRow>
          </div>
          <div className="reminder-grid-span">
            <SettingRow
              title={t("通知访问权限")}
              description={
                notificationAccess === "error"
                  ? t("无法读取通知权限，请刷新重试。")
                  : notificationAccess === null
                    ? t("正在读取权限状态…")
                    : notificationAccess === "allowed"
                      ? t("已授权，新通知会显示在岛上。")
                      : t("未授权，请在系统设置中允许应用访问通知。")
              }
            >
              <Space wrap size={4}>
                {notificationAccess !== "allowed" && (
                  <Button
                    size="small"
                    disabled={!isTauri()}
                    onClick={() =>
                      void invoke("open_notification_settings").catch(
                        () => undefined,
                      )
                    }
                  >
                    {t("打开系统设置")}
                  </Button>
                )}
                <Button
                  size="small"
                  disabled={!isTauri()}
                  onClick={refreshNotificationAccess}
                >
                  {t("刷新状态")}
                </Button>
              </Space>
            </SettingRow>
          </div>
        </div>

        <div className="blocked-apps-block">
          <div className="blocked-apps-head">
            <div className="antd-setting-title">
              {t("通知黑名单")}
              <span className="section-inline-note">
                {" "}
                {appearance.notificationBlockedApps.length} / {MAX_BLOCKED_APPS}
              </span>
            </div>
            <Typography.Text type="secondary" className="antd-setting-desc">
              {t("按应用名称匹配，不区分大小写。")}
            </Typography.Text>
          </div>
          <div className="blocked-apps-input">
            <Space.Compact block size="small">
              <Input
                size="small"
                allowClear
                value={blockedInput}
                maxLength={64}
                disabled={!canEdit || atBlockedLimit}
                aria-label={t("输入应用名称")}
                placeholder={t("输入应用名称")}
                onChange={(event) => setBlockedInput(event.target.value)}
                onPressEnter={addBlockedApp}
              />
              <Button
                size="small"
                type="primary"
                icon={<PlusOutlined />}
                disabled={!canEdit || atBlockedLimit || !blockedInput.trim()}
                onClick={addBlockedApp}
              >
                {t("添加")}
              </Button>
            </Space.Compact>
          </div>
          {appearance.notificationBlockedApps.length > 0 && (
            <div className="blocked-apps-tags">
              {appearance.notificationBlockedApps.map((appName) => (
                <Tag
                  key={appName}
                  closable={canEdit}
                  onClose={(event) => {
                    event.preventDefault();
                    removeBlockedApp(appName);
                  }}
                >
                  <span>{appName}</span>
                </Tag>
              ))}
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}
