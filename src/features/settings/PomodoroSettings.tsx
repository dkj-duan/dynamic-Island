import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Form,
  InputNumber,
  Modal,
  Row,
  Segmented,
  Space,
  Typography,
} from "antd";
import {
  ClockCircleOutlined,
  SettingOutlined,
  SoundOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { dailyValues, recentDays, statForDay } from "../../domain/dailyStats";
import {
  defaultPomodoroSettings,
  parsePomodoroSettings,
  pomodoroVersion,
  type PomodoroSettings as PomodoroSettingsValue,
} from "../../domain/pomodoro";
import type { AppearanceSettings, WhiteNoiseKind } from "../../domain/settings";
import {
  loadPomodoroSettingsStrict,
  savePomodoroSettings,
} from "../../services/pomodoroRepository";
import { setWhiteNoise, stopWhiteNoise } from "../../services/sound";
import { useDailyStats } from "../stats/useDailyStats";
import { DailyChart } from "../stats/DailyChart";
import { Section } from "./ui/Section";
import { t } from "../../services/i18n";
import pomodoroClock from "../../assets/pomodoro-clock.png";

const fields: {
  key: keyof PomodoroSettingsValue;
  label: string;
  min: number;
  max: number;
}[] = [
  { key: "focusMinutes", min: 1, max: 180, label: "专注时长（分钟）" },
  { key: "shortBreakMinutes", min: 1, max: 60, label: "短休息（分钟）" },
  { key: "longBreakMinutes", min: 1, max: 120, label: "长休息（分钟）" },
  { key: "longBreakEvery", min: 2, max: 12, label: "每几轮长休一次" },
];

const whiteNoiseOptions: { value: WhiteNoiseKind; label: string }[] = [
  { value: "none", label: "关闭" },
  { value: "rain", label: "雨声" },
  { value: "pink", label: "粉噪" },
  { value: "brown", label: "褐噪" },
];

export function PomodoroSettings({
  appearance,
  onAppearanceChange,
  canEdit,
}: {
  appearance: AppearanceSettings;
  onAppearanceChange: (value: AppearanceSettings) => void;
  canEdit: boolean;
}) {
  const { message } = App.useApp();
  const desktop = isTauri();
  const [settings, setSettings] = useState<PomodoroSettingsValue>(
    defaultPomodoroSettings,
  );
  const [draft, setDraft] = useState<{
    [K in keyof PomodoroSettingsValue]: PomodoroSettingsValue[K] | null;
  }>(settings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewingNoise, setPreviewingNoise] = useState(false);
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const ready = loadStatus === "ready";
  const [busy, setBusy] = useState(false);
  const { stats, today: todayDay } = useDailyStats(30);
  const today = statForDay(stats, todayDay);
  const doneToday = today?.pomodoros ?? 0;
  const focusMinutes = Math.round((today?.focusSeconds ?? 0) / 60);
  const totalPomodoros = stats.reduce((sum, stat) => sum + stat.pomodoros, 0);
  const activeDays = stats.filter((stat) => stat.pomodoros > 0).length;
  const values = dailyValues(stats, recentDays(30), (stat) => stat.pomodoros);
  const focusText =
    focusMinutes < 60
      ? `${focusMinutes} ${t("分钟")}`
      : focusMinutes % 60
        ? `${Math.floor(focusMinutes / 60)} ${t("小时")} ${focusMinutes % 60} ${t("分钟")}`
        : `${Math.floor(focusMinutes / 60)} ${t("小时")}`;

  useEffect(() => {
    let active = true;
    void loadPomodoroSettingsStrict()
      .then((stored) => {
        if (!active) return;
        setSettings(stored);
        setLoadStatus("ready");
      })
      .catch(() => {
        if (active) setLoadStatus("error");
      });
    return () => {
      active = false;
    };
  }, []);

  // Stop any white-noise preview when leaving the Pomodoro settings page.
  useEffect(() => () => stopWhiteNoise(), []);

  function selectWhiteNoise(next: WhiteNoiseKind) {
    onAppearanceChange({ ...appearance, whiteNoise: next });
    if (previewingNoise) {
      if (next === "none") {
        stopWhiteNoise();
        setPreviewingNoise(false);
      } else {
        setWhiteNoise(next, true, appearance.soundVolume || 60);
      }
    }
  }

  function toggleNoisePreview() {
    if (previewingNoise) {
      stopWhiteNoise();
      setPreviewingNoise(false);
      return;
    }
    if (appearance.whiteNoise === "none") return;
    setWhiteNoise(appearance.whiteNoise, true, appearance.soundVolume || 60);
    setPreviewingNoise(true);
  }

  async function save() {
    if (!ready || !desktop || busy) return;
    const parsed = parsePomodoroSettings({
      version: pomodoroVersion,
      ...draft,
    });
    if (!parsed) {
      message.error(t("时长超出允许范围，未保存"));
      return;
    }
    setBusy(true);
    try {
      await savePomodoroSettings(parsed);
      setSettings(parsed);
      await emitTo("island", "pomodoro-changed", {
        version: pomodoroVersion,
        ...parsed,
      });
      setSettingsOpen(false);
      message.success(t("已保存"));
    } catch (error) {
      message.error(String(error));
    } finally {
      setBusy(false);
    }
  }

  if (loadStatus === "error") {
    return (
      <Alert
        type="error"
        showIcon
        title={t(
          "无法读取已保存的设置。为保护原有数据，已禁用保存。请重新打开此页再试。",
        )}
      />
    );
  }
  if (!ready) return <Typography.Text>{t("正在读取设置…")}</Typography.Text>;

  return (
    <div className="antd-stack is-fill settings-detail health-page pomodoro-page">
      <Card className="antd-plain-card">
        <div className="health-hero">
          <div className="health-art">
            <img src={pomodoroClock} alt="" draggable={false} />
          </div>
          <div className="health-copy">
            <span className="settings-eyebrow">{t("今日专注")}</span>
            <div className="health-value">
              <strong>{doneToday}</strong>
              <span>{t("个番茄")}</span>
            </div>
            <div className="health-meta">
              <span className="health-pill">
                <ClockCircleOutlined /> {focusText}
              </span>

              <span>
                {t("近 30 天")} {totalPomodoros} {t("个番茄")}
              </span>
            </div>
            <div className="health-actions">
              <Button
                type="primary"
                icon={<SettingOutlined />}
                aria-label={t("番茄钟设置")}
                title={t("番茄钟设置")}
                onClick={() => {
                  setDraft(settings);
                  setSettingsOpen(true);
                }}
              >
                {t("番茄钟设置")}
              </Button>
            </div>
          </div>
          <div className="health-hero-footer">
            <div className="health-chips">
              <span>
                {t("专注")} · {settings.focusMinutes} {t("分钟")}
              </span>
              <span>
                {t("短休")} · {settings.shortBreakMinutes} {t("分钟")}
              </span>
              <span>
                {t("长休")} · {settings.longBreakMinutes} {t("分钟")}
              </span>
            </div>
            <div
              className="health-noise-bar"
              role="group"
              aria-label={t("专注白噪音")}
            >
              <span className="health-noise-label">{t("白噪音")}</span>
              <Space className="noise-controls" wrap size={6}>
                <Segmented
                  size="small"
                  aria-label={t("白噪音")}
                  disabled={!canEdit}
                  value={appearance.whiteNoise}
                  onChange={(value) =>
                    selectWhiteNoise(value as WhiteNoiseKind)
                  }
                  options={whiteNoiseOptions.map((option) => ({
                    value: option.value,
                    label: t(option.label),
                  }))}
                />
                <Button
                  size="small"
                  type={previewingNoise ? "primary" : "default"}
                  icon={
                    previewingNoise ? (
                      <span aria-hidden="true" className="noise-wave">
                        <i />
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                    ) : (
                      <SoundOutlined />
                    )
                  }
                  aria-pressed={previewingNoise}
                  disabled={appearance.whiteNoise === "none"}
                  onClick={toggleNoisePreview}
                >
                  {t(previewingNoise ? "暂停" : "试听")}
                </Button>
              </Space>
            </div>
          </div>
        </div>
      </Card>

      <Section
        className="section-grow"
        title={t("专注统计")}
        description={t("近 30 天的完成情况，今天高亮显示。")}
      >
        <div className="settings-stats-strip">
          <div>
            <span>{t("近 30 天")}</span>
            <strong>
              {totalPomodoros} {t("个番茄")}
            </strong>
          </div>
          <div>
            <span>{t("日均")}</span>
            <strong>
              {(totalPomodoros / values.length).toFixed(1)} {t("个番茄")}
            </strong>
          </div>
          <div>
            <span>{t("有记录的天数")}</span>
            <strong>
              {activeDays} {t("天")}
            </strong>
          </div>
        </div>
        <DailyChart
          values={values}
          color="#ff7d6e"
          format={(value) => `${value} ${t("个番茄")}`}
          label={t("近 30 天番茄")}
        />
      </Section>

      <Modal
        centered
        className="detail-modal"
        open={settingsOpen}
        title={t("番茄钟设置")}
        okText={t("保存")}
        cancelText={t("取消")}
        confirmLoading={busy}
        okButtonProps={{ disabled: !desktop || !ready }}
        width={520}
        onCancel={() => {
          if (!busy) setSettingsOpen(false);
        }}
        onOk={() => void save()}
        destroyOnHidden
      >
        <Form layout="vertical" requiredMark={false}>
          <Row gutter={12}>
            {fields.map((field) => (
              <Col span={12} key={field.key}>
                <Form.Item
                  label={t(field.label)}
                  extra={
                    <>
                      {field.min}–{field.max}
                    </>
                  }
                >
                  <InputNumber<number>
                    min={field.min}
                    max={field.max}
                    precision={0}
                    style={{ width: "100%" }}
                    disabled={!desktop}
                    value={draft[field.key]}
                    onChange={(value) =>
                      setDraft((current) => ({
                        ...current,
                        [field.key]: value,
                      }))
                    }
                  />
                </Form.Item>
              </Col>
            ))}
          </Row>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t(
              "专注自然结束后记为一个番茄；休息时长由已完成轮数决定，进度会在重启后保留。",
            )}
          </Typography.Text>
        </Form>
      </Modal>
    </div>
  );
}
