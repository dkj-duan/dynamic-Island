import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Form,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Typography,
} from "antd";
import {
  BellOutlined,
  ClockCircleOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { localDay } from "../../domain/pomodoro";
import { dailyValues, recentDays, statForDay } from "../../domain/dailyStats";
import {
  defaultSedentarySettings,
  parseSedentarySettings,
  sedentaryTone,
  sedentaryToneColors,
  sedentaryVersion,
  sittingMinutes,
  type SedentarySettings as SedentarySettingsValue,
} from "../../domain/sedentary";
import {
  loadSedentaryProgressStrict,
  loadSedentarySettingsStrict,
  recordStand,
  resetSedentary,
  saveSedentarySettings,
  saveSedentaryProgress,
} from "../../services/sedentaryRepository";
import { useDailyStats } from "../stats/useDailyStats";
import { DailyChart } from "../stats/DailyChart";
import { StandRing } from "../sedentary/StandRing";
import sedentaryChair from "../../assets/island/away-chair.png";
import { Section } from "./ui/Section";
import { t } from "../../services/i18n";

const hourOptions = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => {
    const hour = from + index;
    return {
      value: String(hour),
      label: `${String(hour).padStart(2, "0")}:00`,
    };
  });

export function SedentarySettings() {
  const { message } = App.useApp();
  const desktop = isTauri();
  const { stats, today } = useDailyStats(30);
  const [settings, setSettings] = useState<SedentarySettingsValue>(
    defaultSedentarySettings,
  );
  const [draft, setDraft] = useState<{
    [K in keyof SedentarySettingsValue]: SedentarySettingsValue[K] | null;
  }>(settings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [standStatus, setStandStatus] = useState("");
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const ready = loadStatus === "ready";
  const [busy, setBusy] = useState(false);
  const [lastBreakAt, setLastBreakAt] = useState(() => Date.now());
  // A slow tick keeps the ring honest while the page stays open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      loadSedentarySettingsStrict(),
      loadSedentaryProgressStrict(),
    ])
      .then(([stored, progress]) => {
        if (!active) return;
        setSettings(stored);
        setLastBreakAt(progress.lastBreakAt);
        setNow(Date.now());
        setLoadStatus("ready");
      })
      .catch(() => {
        if (active) setLoadStatus("error");
      });
    return () => {
      active = false;
    };
  }, []);

  const todayBreaks = statForDay(stats, today)?.sedentaryBreaks ?? 0;
  const sitting = sittingMinutes(lastBreakAt, now);
  const percent =
    settings.reminderMinutes > 0
      ? Math.min(100, Math.round((sitting / settings.reminderMinutes) * 100))
      : 0;
  const tone = sedentaryTone(lastBreakAt, now, settings.reminderMinutes);
  const toneColor = sedentaryToneColors[tone];
  const values = dailyValues(
    stats,
    recentDays(30),
    (stat) => stat.sedentaryBreaks,
  );
  const total = values.reduce((sum, entry) => sum + entry.value, 0);
  const average = Math.round(total / Math.max(1, values.length));
  const reachedDays = values.filter(
    (entry) => entry.value >= settings.goalBreaks,
  ).length;
  const reached = todayBreaks >= settings.goalBreaks;

  async function stand() {
    try {
      setStandStatus("");
      const at = Date.now();
      await recordStand(at);
      const progress = { day: localDay(at), lastBreakAt: at };
      setLastBreakAt(at);
      setNow(at);
      await Promise.all([
        saveSedentaryProgress(progress),
        emitTo("island", "sedentary-stand-recorded", progress),
      ]);
      message.success(t("已记录起身"));
    } catch (error) {
      setStandStatus(String(error));
      message.error(String(error));
    }
  }

  async function save() {
    if (!ready || !desktop || busy) return;
    const parsed = parseSedentarySettings({
      version: sedentaryVersion,
      ...draft,
    });
    if (!parsed) {
      message.error(t("久坐设置超出允许范围，未保存"));
      return;
    }
    setBusy(true);
    try {
      await saveSedentarySettings(parsed);
      setSettings(parsed);
      await emitTo("island", "sedentary-changed", {
        version: sedentaryVersion,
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

  async function resetToday() {
    try {
      await resetSedentary();
      message.success(t("已重置今日起身"));
    } catch (error) {
      message.error(String(error));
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
    <div className="antd-stack is-fill settings-detail health-page sedentary-page">
      <Card className="antd-plain-card">
        <div className="health-hero">
          <div className="health-art settings-sedentary-ring-wrap">
            <StandRing
              percent={percent}
              tone={tone}
              size="settings"
              title={`${t("已坐")} ${sitting} ${t("分钟")}`}
              art={sedentaryChair}
            />
          </div>
          <div className="health-copy">
            <span className="settings-eyebrow">{t("今日起身")}</span>
            <div className="health-value">
              <strong>{todayBreaks}</strong>
              <span>
                / {settings.goalBreaks} {t("次")}
              </span>
            </div>
            <div className="health-meta">
              <span
                className="health-pill"
                style={{
                  color: `color-mix(in srgb, ${toneColor} 52%, var(--settings-text-strong))`,
                }}
              >
                {t("已坐")} {sitting} {t("分钟")}
              </span>

              <span className={reached ? "is-reached" : undefined}>
                {reached
                  ? t("今日目标已完成")
                  : `${t("还差")} ${settings.goalBreaks - todayBreaks} ${t("次")}`}
              </span>
            </div>
            <div className="health-actions">
              <Button
                type="primary"
                disabled={!desktop}
                onClick={() => void stand()}
              >
                {t("起身一下")}
              </Button>
              <Button
                type="default"
                icon={<SettingOutlined />}
                aria-label={t("久坐提醒设置")}
                title={t("久坐提醒设置")}
                onClick={() => {
                  setDraft(settings);
                  setSettingsOpen(true);
                }}
              />
              {standStatus && (
                <Typography.Text
                  type="warning"
                  className="settings-water-status"
                >
                  {standStatus}
                </Typography.Text>
              )}
            </div>
          </div>
          <div className="health-chips">
            <span title={t("提醒间隔（分钟）")}>
              <BellOutlined />{" "}
              {settings.enabled
                ? `${settings.reminderMinutes} ${t("分钟")}`
                : t("已关闭")}
            </span>
            <span title={t("提醒时段")}>
              <ClockCircleOutlined />{" "}
              {String(settings.activeStart).padStart(2, "0")}:00 –{" "}
              {String(settings.activeEnd).padStart(2, "0")}:00
            </span>
          </div>
        </div>
      </Card>

      <Section
        className="section-grow"
        title={t("近 30 天起身")}
        description={t("虚线为每日目标，今天高亮显示。")}
      >
        <div className="settings-stats-strip">
          <div>
            <span>{t("30 天总量")}</span>
            <strong>
              {total} {t("次")}
            </strong>
          </div>
          <div>
            <span>{t("日均")}</span>
            <strong>
              {average} {t("次")}
            </strong>
          </div>
          <div>
            <span>{t("达标天数")}</span>
            <strong>
              {reachedDays} {t("天")}
            </strong>
          </div>
        </div>
        <DailyChart
          values={values}
          goal={settings.goalBreaks}
          color="#6fd39a"
          format={(value) => `${value} ${t("次")}`}
          label={t("近 30 天起身")}
        />
      </Section>

      <Modal
        centered
        className="detail-modal"
        open={settingsOpen}
        title={t("久坐提醒设置")}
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
        footer={(_, { OkBtn, CancelBtn }) => (
          <div className="antd-modal-footer">
            <Popconfirm
              title={t("重置今日起身？")}
              description={t("清零今天的起身次数，统计历史不受影响。")}
              okText={t("确认重置")}
              cancelText={t("取消")}
              okButtonProps={{ danger: true }}
              onConfirm={() => void resetToday()}
            >
              <Button danger type="text" disabled={!desktop || busy}>
                {t("重置今日起身")}
              </Button>
            </Popconfirm>
            <Space>
              <CancelBtn />
              <OkBtn />
            </Space>
          </div>
        )}
      >
        <Form layout="vertical" requiredMark={false}>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item label={t("每日目标（次）")} extra="1–50">
                <InputNumber<number>
                  min={1}
                  max={50}
                  precision={0}
                  style={{ width: "100%" }}
                  disabled={!desktop}
                  value={draft.goalBreaks}
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, goalBreaks: value }))
                  }
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label={t("久坐提醒间隔（分钟）")}
                extra={
                  <>
                    5–240 ·{" "}
                    {t("连续静坐达到该时长后提醒，起身记录会重新计时。")}
                  </>
                }
              >
                <InputNumber<number>
                  min={5}
                  max={240}
                  precision={0}
                  style={{ width: "100%" }}
                  disabled={!desktop || !draft.enabled}
                  value={draft.reminderMinutes}
                  onChange={(value) =>
                    setDraft((current) => ({
                      ...current,
                      reminderMinutes: value,
                    }))
                  }
                />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item label={t("提醒开始时间")}>
                <Select
                  value={String(draft.activeStart)}
                  disabled={!desktop || !draft.enabled}
                  options={hourOptions(0, 23)}
                  onChange={(value) =>
                    setDraft((current) => ({
                      ...current,
                      activeStart: Number(value),
                    }))
                  }
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label={t("提醒结束时间")}>
                <Select
                  value={String(draft.activeEnd)}
                  disabled={!desktop || !draft.enabled}
                  options={hourOptions(1, 24)}
                  onChange={(value) =>
                    setDraft((current) => ({
                      ...current,
                      activeEnd: Number(value),
                    }))
                  }
                />
              </Form.Item>
            </Col>
          </Row>
          <div className="antd-setting-row">
            <div className="antd-setting-copy">
              <div className="antd-setting-title">{t("开启久坐提醒")}</div>
              <span className="antd-setting-desc">
                {t(
                  "提醒只在灵动岛显示，不会弹系统通知；每日目标仅用于统计展示。",
                )}
              </span>
            </div>
            <Switch
              checked={!!draft.enabled}
              disabled={!desktop}
              onChange={(checked) =>
                setDraft((current) => ({ ...current, enabled: checked }))
              }
            />
          </div>
        </Form>
      </Modal>
    </div>
  );
}
