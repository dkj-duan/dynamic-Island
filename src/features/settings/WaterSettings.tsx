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
  Popover,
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
  AimOutlined,
  CoffeeOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { dailyValues, recentDays, statForDay } from "../../domain/dailyStats";
import {
  defaultWaterSettings,
  parseWaterSettings,
  waterCups,
  waterPercent,
  waterTone,
  waterToneColors,
  waterVersion,
  type WaterSettings as WaterSettingsValue,
} from "../../domain/water";
import {
  addWater,
  loadWaterSettingsStrict,
  resetWater,
  saveWaterSettings,
} from "../../services/waterRepository";
import { useDailyStats } from "../stats/useDailyStats";
import { DailyChart } from "../stats/DailyChart";
import { WaterGlass } from "../water/WaterGlass";
import { Section } from "./ui/Section";
import { t } from "../../services/i18n";
import waterDrop from "../../assets/water-drop.webp";

const hourOptions = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => {
    const hour = from + index;
    return {
      value: String(hour),
      label: `${String(hour).padStart(2, "0")}:00`,
    };
  });

export function WaterSettings({
  onGoalChange,
}: {
  onGoalChange: (goalMl: number) => void;
}) {
  const { message } = App.useApp();
  const desktop = isTauri();
  const { stats, today } = useDailyStats(30);
  const [settings, setSettings] =
    useState<WaterSettingsValue>(defaultWaterSettings);
  const [draft, setDraft] =
    useState<{ [K in keyof WaterSettingsValue]: WaterSettingsValue[K] | null }>(
      settings,
    );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customAmount, setCustomAmount] = useState<number | null>(300);
  const [customOpen, setCustomOpen] = useState(false);
  const [drinkStatus, setDrinkStatus] = useState("");
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const ready = loadStatus === "ready";
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(0);

  useEffect(() => {
    let active = true;
    void loadWaterSettingsStrict()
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

  const todayMl = statForDay(stats, today)?.waterMl ?? 0;
  const percent = waterPercent(todayMl, settings.goalMl);
  const waterToneValue = waterTone(todayMl, settings.goalMl);
  const waterToneColor = waterToneColors[waterToneValue];
  const cups = waterCups(todayMl, settings.cupMl);
  const values = dailyValues(stats, recentDays(30), (stat) => stat.waterMl);
  const total = values.reduce((sum, entry) => sum + entry.value, 0);
  const average = Math.round(total / Math.max(1, values.length));
  const reachedDays = values.filter(
    (entry) => entry.value >= settings.goalMl,
  ).length;
  const reached = todayMl >= settings.goalMl;

  async function drink(amount: number) {
    try {
      setDrinkStatus("");
      await addWater(amount);
      setAdded((count) => count + 1);
      message.success(`${t("已记录")} ${amount} ml`);
    } catch (error) {
      setDrinkStatus(String(error));
      message.error(String(error));
    }
  }

  async function save() {
    if (!ready || !desktop || busy) return;
    const parsed = parseWaterSettings({ version: waterVersion, ...draft });
    if (!parsed) {
      message.error(t("喝水设置超出允许范围，未保存"));
      return;
    }
    setBusy(true);
    try {
      await saveWaterSettings(parsed);
      setSettings(parsed);
      onGoalChange(parsed.goalMl);
      await emitTo("island", "water-changed", {
        version: waterVersion,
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
      await resetWater();
      message.success(t("已重置今日饮水"));
    } catch (error) {
      message.error(String(error));
    }
  }

  const customValid =
    customAmount !== null &&
    Number.isInteger(customAmount) &&
    customAmount >= 1 &&
    customAmount <= 5000;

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
    <div className="antd-stack is-fill settings-detail health-page water-page">
      <Card className="antd-plain-card">
        <div className="health-hero">
          <div className="health-art settings-water-glass-wrap">
            <WaterGlass
              percent={percent}
              tone={waterToneValue}
              size="settings"
              splashKey={added}
            />
            <img
              className="settings-water-drop"
              src={waterDrop}
              alt=""
              aria-hidden="true"
            />
          </div>
          <div className="health-copy">
            <span className="settings-eyebrow">{t("今日饮水")}</span>
            <div className="health-value">
              <strong>{todayMl}</strong>
              <span>/ {settings.goalMl} ml</span>
            </div>
            <div
              className={`settings-water-progress tone-${waterToneValue}`}
              aria-hidden="true"
            >
              <span style={{ width: `${percent}%` }} />
            </div>
            <div className="health-meta">
              <span
                className="health-pill"
                style={{
                  color: `color-mix(in srgb, ${waterToneColor} 52%, var(--settings-text-strong))`,
                }}
              >
                {percent}%
              </span>

              <span>
                {cups} {t("杯")}
              </span>

              <span className={reached ? "is-reached" : undefined}>
                {reached
                  ? t("今日目标已完成")
                  : `${t("还差")} ${settings.goalMl - todayMl} ml`}
              </span>
            </div>
            <div className="health-actions">
              <Button
                type="primary"
                disabled={!desktop}
                onClick={() => void drink(settings.cupMl)}
              >
                <img
                  className="water-drop-btn"
                  src={waterDrop}
                  alt=""
                  aria-hidden="true"
                />
                {t("喝一杯")} · {settings.cupMl} ml
              </Button>
              <Popover
                trigger="click"
                placement="bottomRight"
                open={customOpen}
                onOpenChange={setCustomOpen}
                title={t("请输入 1–5000 毫升")}
                content={
                  <Space.Compact>
                    <InputNumber<number>
                      min={1}
                      max={5000}
                      precision={0}
                      placeholder="1–5000"
                      aria-label={t("自定义毫升")}
                      value={customAmount}
                      onChange={setCustomAmount}
                      onPressEnter={() => {
                        if (!customValid) {
                          setDrinkStatus(t("请输入 1–5000 毫升"));
                          return;
                        }
                        void drink(customAmount);
                        setCustomOpen(false);
                      }}
                      style={{ width: 96 }}
                    />
                    <Button
                      type="primary"
                      disabled={!desktop || !customValid}
                      onClick={() => {
                        if (!customValid) return;
                        void drink(customAmount);
                        setCustomOpen(false);
                      }}
                    >
                      {t("添加")}
                    </Button>
                  </Space.Compact>
                }
              >
                <Button disabled={!desktop}>{t("自定义毫升")}</Button>
              </Popover>
              <Button
                type="default"
                icon={<SettingOutlined />}
                aria-label={t("饮水设置")}
                title={t("饮水设置")}
                onClick={() => {
                  setDraft(settings);
                  setSettingsOpen(true);
                }}
              />
              {drinkStatus && (
                <Typography.Text
                  type="warning"
                  className="settings-water-status"
                >
                  {drinkStatus}
                </Typography.Text>
              )}
            </div>
          </div>
          <div className="health-chips">
            <span title={t("每日目标（毫升）")}>
              <AimOutlined /> {settings.goalMl} ml
            </span>
            <span title={t("每杯水量（毫升）")}>
              <CoffeeOutlined /> {settings.cupMl} ml
            </span>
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
        title={t("近 30 天饮水")}
        description={t("虚线为每日目标，今天高亮显示。")}
      >
        <div className="settings-stats-strip">
          <div>
            <span>{t("30 天总量")}</span>
            <strong>{(total / 1000).toFixed(1)} L</strong>
          </div>
          <div>
            <span>{t("日均")}</span>
            <strong>{average} ml</strong>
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
          goal={settings.goalMl}
          color="#5aa7f0"
          format={(value) => `${value} ml`}
          label={t("近 30 天饮水")}
        />
      </Section>

      <Modal
        centered
        className="detail-modal"
        open={settingsOpen}
        title={t("饮水设置")}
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
              title={t("重置今日饮水？")}
              description={t("清零今天的饮水量和杯数，统计历史不受影响。")}
              okText={t("确认重置")}
              cancelText={t("取消")}
              okButtonProps={{ danger: true }}
              onConfirm={() => void resetToday()}
            >
              <Button danger type="text" disabled={!desktop || busy}>
                {t("重置今日饮水")}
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
              <Form.Item label={t("每日目标（毫升）")} extra="500–10000">
                <InputNumber<number>
                  min={500}
                  max={10000}
                  precision={0}
                  style={{ width: "100%" }}
                  disabled={!desktop}
                  value={draft.goalMl}
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, goalMl: value }))
                  }
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label={t("每杯水量（毫升）")} extra="50–2000">
                <InputNumber<number>
                  min={50}
                  max={2000}
                  precision={0}
                  style={{ width: "100%" }}
                  disabled={!desktop}
                  value={draft.cupMl}
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, cupMl: value }))
                  }
                />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label={t("提醒间隔（分钟）")} extra={t("至少 1 分钟")}>
            <InputNumber<number>
              min={1}
              max={Number.MAX_SAFE_INTEGER}
              precision={0}
              style={{ width: "100%" }}
              disabled={!desktop || !draft.enabled}
              value={draft.reminderMinutes}
              onChange={(value) =>
                setDraft((current) => ({ ...current, reminderMinutes: value }))
              }
            />
          </Form.Item>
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
              <div className="antd-setting-title">{t("开启喝水提醒")}</div>
              <span className="antd-setting-desc">
                {t("提醒只在灵动岛显示，不会弹系统通知。")}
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
