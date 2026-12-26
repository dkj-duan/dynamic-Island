import { useEffect, useState } from "react";
import {
  Alert,
  App,
  Button,
  Col,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Row,
  Segmented,
  Select,
  Typography,
} from "antd";
import {
  CalendarOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  HourglassOutlined,
  PlusOutlined,
  PushpinFilled,
  PushpinOutlined,
} from "@ant-design/icons";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import {
  COUNTDOWN_VERSION,
  MAX_COUNTDOWNS,
  dateRemainingDays,
  defaultCountdowns,
  formatDateCountdown,
  formatDurationSeconds,
  type CountdownItem,
  type CountdownKind,
  type CountdownSettings as CountdownSettingsValue,
} from "../../domain/countdown";
import {
  loadCountdownsStrict,
  saveCountdowns,
} from "../../services/countdownRepository";
import { Section } from "./ui/Section";
import { t } from "../../services/i18n";

type Draft = {
  id: string | null;
  label: string;
  kind: CountdownKind;
  targetTime: string;
  targetDate: string;
  minutes: string;
  seconds: string;
};

const hourOptions = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour).padStart(2, "0"),
  label: String(hour).padStart(2, "0"),
}));

const minuteOptions = Array.from({ length: 60 }, (_, minute) => ({
  value: String(minute).padStart(2, "0"),
  label: String(minute).padStart(2, "0"),
}));

function defaultTargetDate(): string {
  const date = new Date(Date.now() + 86_400_000);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value.startsWith("0000")) {
    return false;
  }
  const parsed = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function draftFor(item?: CountdownItem): Draft {
  const fallbackDate = defaultTargetDate();
  if (!item) {
    return {
      id: null,
      label: "",
      kind: "target",
      targetTime: "18:00",
      targetDate: fallbackDate,
      minutes: "",
      seconds: "00",
    };
  }
  if (item.kind === "target") {
    return {
      id: item.id,
      label: item.label,
      kind: "target",
      targetTime: item.targetTime ?? "18:00",
      targetDate: fallbackDate,
      minutes: "",
      seconds: "00",
    };
  }
  if (item.kind === "date") {
    return {
      id: item.id,
      label: item.label,
      kind: "date",
      targetTime: "18:00",
      targetDate: item.targetDate ?? fallbackDate,
      minutes: "",
      seconds: "00",
    };
  }
  const seconds = item.durationSeconds ?? 60;
  return {
    id: item.id,
    label: item.label,
    kind: "duration",
    targetTime: "18:00",
    targetDate: fallbackDate,
    minutes: String(Math.floor(seconds / 60)),
    seconds: String(seconds % 60).padStart(2, "0"),
  };
}

function newId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function CountdownSettings() {
  const { message } = App.useApp();
  const desktop = isTauri();
  const [settings, setSettings] =
    useState<CountdownSettingsValue>(defaultCountdowns);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const ready = loadStatus === "ready";
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    void loadCountdownsStrict()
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

  async function persist(next: CountdownSettingsValue) {
    if (!ready || !desktop || busy) return false;
    setBusy(true);
    const payload: CountdownSettingsValue = {
      ...next,
      version: COUNTDOWN_VERSION,
    };
    try {
      await saveCountdowns(payload);
      setSettings(payload);
      if (isTauri()) {
        void emitTo("island", "countdowns-changed").catch(() => {});
      }
      return true;
    } catch (value) {
      message.error(typeof value === "string" ? value : t("保存失败，请重试"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!draft) return;
    const label = draft.label.trim();
    if (!label) {
      message.error(t("请输入名称"));
      return;
    }
    let item: CountdownItem;
    const id = draft.id ?? newId();
    if (draft.kind === "target") {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.targetTime)) {
        message.error(t("请输入有效时间，例如 18:00"));
        return;
      }
      item = {
        id,
        label,
        kind: "target",
        targetTime: draft.targetTime,
        durationSeconds: null,
        targetDate: null,
      };
    } else if (draft.kind === "date") {
      const value = draft.targetDate.trim();
      if (!isValidIsoDate(value)) {
        message.error(t("请输入有效日期"));
        return;
      }
      item = {
        id,
        label,
        kind: "date",
        targetTime: null,
        durationSeconds: null,
        targetDate: value,
      };
    } else {
      const minutes = Number(draft.minutes || "0");
      const seconds = Number(draft.seconds || "0");
      if (
        !/^\d{0,3}$/.test(draft.minutes) ||
        !/^\d{0,2}$/.test(draft.seconds) ||
        seconds > 59 ||
        (minutes === 0 && seconds === 0)
      ) {
        message.error(t("请输入有效时长（秒数为 0–59）"));
        return;
      }
      item = {
        id,
        label,
        kind: "duration",
        targetTime: null,
        durationSeconds: minutes * 60 + seconds,
        targetDate: null,
      };
    }
    const exists = settings.items.some((entry) => entry.id === id);
    const items = exists
      ? settings.items.map((entry) => (entry.id === id ? item : entry))
      : [...settings.items, item];
    if (items.length > MAX_COUNTDOWNS) {
      message.error(t("最多添加 8 个倒计时"));
      return;
    }
    const saved = await persist({
      ...settings,
      items,
      islandId: settings.islandId ?? (items.length === 1 ? id : null),
    });
    if (saved) {
      setDraft(null);
      message.success(t("已保存"));
    }
  }

  async function remove(item: CountdownItem) {
    if (busy) return;
    const saved = await persist({
      ...settings,
      items: settings.items.filter((entry) => entry.id !== item.id),
      islandId: settings.islandId === item.id ? null : settings.islandId,
    });
    if (saved) message.success(t("已删除"));
  }

  const islandItem = settings.items.find(
    (item) => item.id === settings.islandId,
  );
  const [draftHour = "00", draftMinute = "00"] = (
    draft?.targetTime ?? "00:00"
  ).split(":");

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
    <div className="antd-stack settings-detail countdown-page">
      <Section
        title={t("倒计时")}
        description={t("空闲胶囊只显示选中的一条。")}
        extra={
          <Button
            size="small"
            type="primary"
            icon={<PlusOutlined />}
            disabled={
              !desktop || busy || settings.items.length >= MAX_COUNTDOWNS
            }
            onClick={() => setDraft(draftFor())}
            title={t("添加倒计时")}
            aria-label={t("添加倒计时")}
          />
        }
      >
        {settings.items.length === 0 ? (
          <Empty
            image={<HourglassOutlined />}
            className="countdown-empty"
            description={t(
              "还没有倒计时。添加下班时间或固定时长，选中后显示在空闲胶囊。",
            )}
          >
            {desktop && settings.items.length < MAX_COUNTDOWNS && (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => setDraft(draftFor())}
              >
                {t("添加倒计时")}
              </Button>
            )}
          </Empty>
        ) : (
          <div className="countdown-grid">
            {settings.items.map((item) => {
              const onIsland = islandItem?.id === item.id;
              const dateDays =
                item.kind === "date" && item.targetDate
                  ? dateRemainingDays(item.targetDate, now)
                  : null;
              return (
                <div
                  key={item.id}
                  className={`countdown-card ${onIsland ? "is-island" : ""}`}
                >
                  <div className="countdown-card-head">
                    <span
                      className={`detail-pill countdown-type is-${item.kind}`}
                    >
                      {item.kind === "target" ? (
                        <ClockCircleOutlined />
                      ) : item.kind === "date" ? (
                        <CalendarOutlined />
                      ) : (
                        <HourglassOutlined />
                      )}
                      {item.kind === "target"
                        ? t("目标时间")
                        : item.kind === "date"
                          ? t("目标日期")
                          : t("时长")}
                    </span>
                    {onIsland && (
                      <span className="detail-pill pinned-pill">
                        <PushpinFilled /> {t("显示在岛上")}
                      </span>
                    )}
                  </div>
                  <strong className="countdown-card-title">{item.label}</strong>
                  <div className="countdown-card-time">
                    {item.kind === "target"
                      ? item.targetTime
                      : item.kind === "date"
                        ? item.targetDate
                        : formatDurationSeconds(item.durationSeconds ?? 0)}
                    {dateDays !== null && (
                      <small>{formatDateCountdown(dateDays)}</small>
                    )}
                  </div>
                  <div className="countdown-card-actions">
                    <Button
                      type="text"
                      size="small"
                      icon={<PushpinOutlined />}
                      aria-pressed={onIsland}
                      disabled={!desktop || busy}
                      onClick={() =>
                        void persist({
                          ...settings,
                          islandId: onIsland ? null : item.id,
                        })
                      }
                    >
                      {onIsland ? t("取消显示") : t("显示在岛上")}
                    </Button>
                    <span className="countdown-card-tools">
                      <Button
                        type="text"
                        size="small"
                        icon={<EditOutlined />}
                        disabled={!desktop || busy}
                        aria-label={`${t("编辑")} ${item.label}`}
                        title={`${t("编辑")} ${item.label}`}
                        onClick={() => setDraft(draftFor(item))}
                      />
                      <Popconfirm
                        title={t("删除倒计时？")}
                        description={`${item.label} ${t("会从列表和空闲胶囊中移除。")}`}
                        okText={t("删除")}
                        cancelText={t("取消")}
                        okButtonProps={{ danger: true }}
                        onConfirm={() => void remove(item)}
                      >
                        <Button
                          type="text"
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          disabled={!desktop || busy}
                          aria-label={`${t("删除")} ${item.label}`}
                          title={`${t("删除")} ${item.label}`}
                        />
                      </Popconfirm>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Modal
        centered
        className="detail-modal"
        open={!!draft}
        title={draft?.id ? t("编辑倒计时") : t("添加倒计时")}
        okText={t("保存")}
        cancelText={t("取消")}
        confirmLoading={busy}
        okButtonProps={{ disabled: !desktop || !ready }}
        onCancel={() => setDraft(null)}
        onOk={() => void submit()}
        destroyOnHidden
      >
        {draft && (
          <Form layout="vertical" requiredMark={false}>
            <Form.Item label={t("名称")}>
              <Input
                value={draft.label}
                maxLength={24}
                placeholder={t("例如：下班、午休")}
                onChange={(event) =>
                  setDraft({ ...draft, label: event.target.value })
                }
                autoFocus
              />
            </Form.Item>
            <Form.Item label={t("倒计时类型")}>
              <Segmented
                value={draft.kind}
                onChange={(kind) =>
                  setDraft({ ...draft, kind: kind as CountdownKind })
                }
                options={[
                  { value: "target", label: t("目标时间") },
                  { value: "duration", label: t("时长") },
                  { value: "date", label: t("目标日期") },
                ]}
              />
            </Form.Item>
            {draft.kind === "target" ? (
              <Row gutter={8}>
                <Col span={12}>
                  <Form.Item label={t("小时")}>
                    <Select
                      value={draftHour}
                      options={hourOptions}
                      onChange={(hour) =>
                        setDraft({
                          ...draft,
                          targetTime: `${hour}:${draftMinute}`,
                        })
                      }
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item label={t("分钟")}>
                    <Select
                      value={draftMinute}
                      options={minuteOptions}
                      onChange={(minute) =>
                        setDraft({
                          ...draft,
                          targetTime: `${draftHour}:${minute}`,
                        })
                      }
                    />
                  </Form.Item>
                </Col>
              </Row>
            ) : draft.kind === "date" ? (
              <Form.Item label={t("目标日期")}>
                <Input
                  type="date"
                  value={draft.targetDate}
                  aria-label={t("选择日期")}
                  onChange={(event) =>
                    setDraft({ ...draft, targetDate: event.target.value })
                  }
                />
              </Form.Item>
            ) : (
              <Row gutter={8}>
                <Col span={12}>
                  <Form.Item label={t("分钟")}>
                    <Input
                      inputMode="numeric"
                      maxLength={3}
                      value={draft.minutes}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          minutes: event.target.value.replace(/\D/g, ""),
                        })
                      }
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item label={t("秒")}>
                    <Input
                      inputMode="numeric"
                      maxLength={2}
                      value={draft.seconds}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          seconds: event.target.value.replace(/\D/g, ""),
                        })
                      }
                    />
                  </Form.Item>
                </Col>
              </Row>
            )}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t("目标时间到点提醒，或从开始起倒数的固定时长。")}
            </Typography.Text>
          </Form>
        )}
      </Modal>
    </div>
  );
}
