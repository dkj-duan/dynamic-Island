import type { PreviewQuota } from "../island/IslandPreview";
import { useEffect, useState } from "react";
import {
  App,
  Button,
  Empty,
  Form,
  Input,
  List,
  Modal,
  Popconfirm,
  Select,
  Space,
  Progress,
  Typography,
} from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  StarFilled,
} from "@ant-design/icons";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { quotaPercent } from "../../domain/aiQuota";
import { useAiQuota, type AiAccount, type AiResult } from "../ai/useAiQuota";
import { ProviderIcon } from "../ai/ProviderIcon";
import { Section } from "./ui/Section";
import { getLanguage, t } from "../../services/i18n";
import { formatResetMoment } from "../island/islandFormat";

const providers = [
  {
    id: "codex-local",
    label: "Codex（本机登录）",
    hint: "使用已登录的本机 Codex CLI 查询 ChatGPT 额度，不需要复制密钥。",
  },
  {
    id: "antigravity-local",
    label: "Antigravity（本机登录）",
    hint: "使用已登录的本机 Antigravity CLI (agy) 查询额度，不需要输入密钥。",
  },
  {
    id: "kimi-local",
    label: "Kimi Code（本地服务）",
    hint: "先启动并登录 kimi web，再填写本地服务的端口和访问令牌；只连接本机。",
  },
  {
    id: "deepseek",
    label: "DeepSeek API 余额",
    hint: "使用 DeepSeek API 密钥。",
  },
  {
    id: "openrouter",
    label: "OpenRouter 积分",
    hint: "需要 OpenRouter 管理密钥（Management Key），普通推理密钥无法查询账户积分。",
  },
  {
    id: "minimax-cn",
    label: "MiniMax Token Plan（中国）",
    hint: "使用中国区 Token Plan 订阅密钥。",
  },
  {
    id: "minimax-global",
    label: "MiniMax Token Plan（国际）",
    hint: "使用国际区 Token Plan 订阅密钥。",
  },
] as const;

function isLocalCliProvider(id: string): boolean {
  return id === "codex-local" || id === "antigravity-local";
}

function validPort(value: string): boolean {
  return (
    /^\d{4,5}$/.test(value) && Number(value) >= 1024 && Number(value) <= 65535
  );
}

function LastChecked({ timestamp }: { timestamp?: number }) {
  if (
    timestamp === undefined ||
    !Number.isFinite(timestamp) ||
    Math.abs(timestamp) > 8.64e15
  )
    return null;
  const date = new Date(timestamp);
  return (
    <small>
      {t("上次查询")}{" "}
      <time dateTime={date.toISOString()}>
        {date.toLocaleTimeString(getLanguage(), {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })}
      </time>
    </small>
  );
}

function QuotaReadout({
  result,
  loading,
}: {
  result?: AiResult;
  loading: boolean;
}) {
  const items = result?.quota?.items;
  if (loading)
    return (
      <span className="quota-loading" role="status">
        <ReloadOutlined spin /> {t("正在查询…")}
      </span>
    );
  if (result?.error)
    return <Typography.Text type="danger">{result.error}</Typography.Text>;
  if (!items?.length)
    return (
      <Typography.Text type="secondary">
        {result ? t("暂不可读取") : t("等待查询…")}
      </Typography.Text>
    );
  const language = getLanguage();
  const multiRow = items.length > 2;
  return (
    <div
      className="account-metrics"
      style={
        multiRow
          ? {
              flex: "1 1 300px",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
              gap: "8px 12px",
            }
          : undefined
      }
    >
      {items.map(({ label, value, resetAt }, index) => {
        const percent = quotaPercent(value);
        const resetLabel =
          resetAt != null ? formatResetMoment(resetAt, language) : null;
        return (
          <div
            className="account-metric"
            key={`${label}-${index}`}
            style={multiRow ? { minWidth: 0 } : undefined}
          >
            {percent !== null && (
              <Progress
                type="circle"
                percent={percent}
                size={multiRow ? 30 : 34}
                strokeWidth={10}
                showInfo={false}
                strokeColor="var(--detail-accent)"
                aria-hidden="true"
              />
            )}
            <div style={{ minWidth: 0 }}>
              <small>{t(label)}</small>
              <strong>{value || "—"}</strong>
              {resetLabel && (
                <small style={{ display: "block", fontSize: 11 }}>
                  {t("重置")} {resetLabel}
                </small>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AiSettings({
  onQuotaChange,
}: {
  onQuotaChange: (quota: PreviewQuota | null) => void;
}) {
  const { message } = App.useApp();
  const { accounts, results, error, reload, refreshing, querying } =
    useAiQuota();
  useEffect(() => {
    const pinned = accounts.find((account) => account.pinned);
    onQuotaChange(pinned ? (results[pinned.id]?.quota ?? null) : null);
  }, [accounts, results, onQuotaChange]);
  const desktop = isTauri();
  const [addOpen, setAddOpen] = useState(false);
  const [provider, setProvider] = useState<string>(providers[0].id);
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  const [port, setPort] = useState("58627");
  const [editing, setEditing] = useState<AiAccount | null>(null);
  const [editName, setEditName] = useState("");
  const [editSecret, setEditSecret] = useState("");
  const [editPort, setEditPort] = useState("");
  const [busy, setBusy] = useState(false);

  const invalidPort = provider === "kimi-local" && !validPort(port);
  const editPortTrimmed = editPort.trim();
  const invalidEditPort =
    editing?.provider === "kimi-local" &&
    ((editPortTrimmed !== "" && !validPort(editPortTrimmed)) ||
      (editSecret !== "" && !validPort(editPortTrimmed)));

  async function changed() {
    try {
      await emitTo("island", "ai-accounts-changed");
    } catch {
      /* the island refreshes on its own */
    }
    await reload();
  }

  function openAdd() {
    setProvider(providers[0].id);
    setName("");
    setSecret("");
    setPort("58627");
    setAddOpen(true);
  }

  function openEdit(account: AiAccount) {
    setEditing(account);
    setEditName(account.name);
    setEditSecret("");
    setEditPort("");
  }

  async function add() {
    if (!desktop || busy || invalidPort) return;
    setBusy(true);
    try {
      await invoke("add_ai_account", {
        provider,
        name:
          name.trim() ||
          (provider === "antigravity-local" ? "Antigravity" : ""),
        secret: isLocalCliProvider(provider)
          ? "local"
          : provider === "kimi-local"
            ? `${port}:${secret}`
            : secret,
      });
      setSecret("");
      setAddOpen(false);
      message.success(t("账户已保存并开始查询"));
      await changed();
    } catch (value) {
      message.error(String(value));
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (!desktop || !editing || busy || invalidEditPort || !editName.trim()) {
      return;
    }
    setBusy(true);
    try {
      await invoke<AiAccount>("update_ai_account", {
        id: editing.id,
        name: editName.trim(),
        endpoint:
          editing.provider === "kimi-local" && editPortTrimmed
            ? editPortTrimmed
            : null,
        secret:
          isLocalCliProvider(editing.provider) || !editSecret
            ? null
            : editSecret,
      });
      setEditSecret("");
      setEditing(null);
      message.success(t("账户已更新"));
      await changed();
    } catch (value) {
      message.error(String(value));
    } finally {
      setBusy(false);
    }
  }

  async function setPinned(id: string | null) {
    if (busy) return;
    setBusy(true);
    try {
      await invoke("pin_ai_account", { id });
      await changed();
    } catch (value) {
      message.error(String(value));
    } finally {
      setBusy(false);
    }
  }

  async function remove(account: AiAccount) {
    if (busy) return;
    setBusy(true);
    try {
      await invoke("remove_ai_account", { id: account.id });
      message.success(t("账户已删除"));
      await changed();
    } catch (value) {
      message.error(String(value));
    } finally {
      setBusy(false);
    }
  }

  const currentHint = providers.find((item) => item.id === provider)?.hint;
  const editHint = editing
    ? providers.find((item) => item.id === editing.provider)?.hint
    : undefined;

  return (
    <div className="antd-stack settings-detail account-page ai-page">
      <Section
        title={t("账户与额度")}
        description={t("每两分钟自动刷新一次，常驻账户显示在岛上。")}
        extra={
          <Space>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={refreshing}
              disabled={!desktop || busy}
              onClick={() => void reload()}
              title={t("刷新")}
              aria-label={t("刷新")}
            />
            <Button
              size="small"
              type="primary"
              icon={<PlusOutlined />}
              disabled={!desktop || busy}
              onClick={openAdd}
              title={t("添加账户")}
              aria-label={t("添加账户")}
            />
          </Space>
        }
      >
        {error && <Typography.Text type="danger">{error}</Typography.Text>}
        {!desktop ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={t("请在桌面应用中配置账户")}
          />
        ) : accounts.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={t("还没有 AI 账户")}
          >
            <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
              {t("添加账户")}
            </Button>
          </Empty>
        ) : (
          <List
            split={false}
            dataSource={accounts}
            renderItem={(account) => (
              <List.Item
                className={`account-card ${account.pinned ? "is-pinned" : ""}`}
                actions={[
                  <Button
                    key="pin"
                    aria-pressed={account.pinned}
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      void setPinned(account.pinned ? null : account.id)
                    }
                  >
                    {account.pinned
                      ? t("取消常驻")
                      : getLanguage() === "en-US"
                        ? t("固定")
                        : t("常驻")}
                  </Button>,
                  <Button
                    key="edit"
                    type="text"
                    size="small"
                    icon={<EditOutlined />}
                    disabled={busy}
                    aria-label={`${t("编辑")} ${account.name}`}
                    title={`${t("编辑")} ${account.name}`}
                    onClick={() => openEdit(account)}
                  />,
                  <Popconfirm
                    key="delete"
                    title={t("删除账户？")}
                    description={`${account.name} ${t("的密钥会一并删除，之后需要重新添加才能查询。")}`}
                    okText={t("删除")}
                    cancelText={t("取消")}
                    okButtonProps={{ danger: true }}
                    onConfirm={() => void remove(account)}
                  >
                    <Button
                      danger
                      type="text"
                      size="small"
                      icon={<DeleteOutlined />}
                      disabled={busy}
                      aria-label={`${t("删除")} ${account.name}`}
                      title={`${t("删除")} ${account.name}`}
                    />
                  </Popconfirm>,
                ]}
              >
                <div className="antd-list-row">
                  <ProviderIcon provider={account.provider} size="normal" />
                  <div className="antd-list-copy">
                    <div className="account-title">
                      <strong>{account.name}</strong>
                      {account.pinned && (
                        <span className="detail-pill pinned-pill">
                          <StarFilled />
                          {t("常驻")}
                        </span>
                      )}
                    </div>
                    <small>
                      {t(
                        providers.find((item) => item.id === account.provider)
                          ?.label ?? account.provider,
                      )}
                    </small>
                    <LastChecked timestamp={results[account.id]?.updatedAt} />
                  </div>
                  <QuotaReadout
                    result={results[account.id]}
                    loading={querying.includes(account.id)}
                  />
                </div>
              </List.Item>
            )}
          />
        )}
        {desktop && refreshing && (
          <Typography.Text type="secondary" className="antd-hint" role="status">
            {t("正在查询所有账户…")}
          </Typography.Text>
        )}
      </Section>

      <Modal
        centered
        className="detail-modal"
        open={addOpen}
        title={t("添加 AI 账户")}
        okText={t("添加账户")}
        cancelText={t("取消")}
        confirmLoading={busy}
        onCancel={() => {
          if (!busy) {
            setSecret("");
            setAddOpen(false);
          }
        }}
        onOk={() => void add()}
        okButtonProps={{
          disabled:
            !desktop ||
            invalidPort ||
            (!name.trim() && provider !== "antigravity-local") ||
            (!isLocalCliProvider(provider) && !secret),
        }}
        destroyOnHidden
      >
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label={t("服务")}>
            <Select
              value={provider}
              onChange={(value) => {
                setProvider(value);
                setSecret("");
              }}
              options={providers.map((item) => ({
                value: item.id,
                label: t(item.label),
              }))}
            />
          </Form.Item>
          <Form.Item label={t("账户名称")}>
            <Input
              value={name}
              maxLength={40}
              onChange={(event) => setName(event.target.value)}
              placeholder={
                provider === "antigravity-local"
                  ? t("留空默认 Antigravity")
                  : t("例如：个人账户")
              }
            />
          </Form.Item>
          {provider === "kimi-local" && (
            <Form.Item
              label={t("本地服务端口")}
              validateStatus={invalidPort ? "error" : undefined}
              help={
                invalidPort
                  ? t("请输入 1024–65535 之间的整数端口号")
                  : undefined
              }
            >
              <Input
                inputMode="numeric"
                value={port}
                onChange={(event) => setPort(event.target.value)}
              />
            </Form.Item>
          )}
          {!isLocalCliProvider(provider) && (
            <Form.Item
              label={
                provider === "kimi-local" ? t("本地访问令牌") : t("查询密钥")
              }
            >
              <Input.Password
                value={secret}
                autoComplete="off"
                onChange={(event) => setSecret(event.target.value)}
                placeholder={t("输入该服务的密钥")}
              />
            </Form.Item>
          )}
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {currentHint ? t(currentHint) : ""}
            {!isLocalCliProvider(provider) &&
              t(
                " 密钥由当前 Windows 用户加密后存入数据库，换电脑或 Windows 用户后需重新添加。",
              )}
          </Typography.Text>
        </Form>
      </Modal>

      <Modal
        centered
        className="detail-modal"
        open={!!editing}
        title={t("编辑 AI 账户")}
        okText={t("保存")}
        cancelText={t("取消")}
        confirmLoading={busy}
        onCancel={() => {
          if (!busy) {
            setEditSecret("");
            setEditing(null);
          }
        }}
        onOk={() => void saveEdit()}
        okButtonProps={{
          disabled: !desktop || !editName.trim() || invalidEditPort,
        }}
        destroyOnHidden
      >
        {editing && (
          <Form layout="vertical" requiredMark={false}>
            <Form.Item label={t("服务")}>
              <Select
                value={editing.provider}
                disabled
                options={providers.map((item) => ({
                  value: item.id,
                  label: t(item.label),
                }))}
              />
            </Form.Item>
            <Form.Item label={t("账户名称")}>
              <Input
                value={editName}
                maxLength={40}
                onChange={(event) => setEditName(event.target.value)}
                placeholder={t("例如：个人账户")}
                autoFocus
              />
            </Form.Item>
            {editing.provider === "kimi-local" && (
              <Form.Item
                label={t("本地服务端口")}
                validateStatus={invalidEditPort ? "error" : undefined}
                help={
                  invalidEditPort
                    ? t("请输入 1024–65535 之间的整数端口号")
                    : undefined
                }
              >
                <Input
                  inputMode="numeric"
                  value={editPort}
                  placeholder={t("留空则不修改")}
                  onChange={(event) => setEditPort(event.target.value)}
                />
              </Form.Item>
            )}
            {!isLocalCliProvider(editing.provider) && (
              <Form.Item
                label={
                  editing.provider === "kimi-local"
                    ? t("本地访问令牌")
                    : t("查询密钥")
                }
              >
                <Input.Password
                  value={editSecret}
                  autoComplete="off"
                  onChange={(event) => setEditSecret(event.target.value)}
                  placeholder={t("留空保留原密钥")}
                />
              </Form.Item>
            )}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {editHint ? t(editHint) : ""}
            </Typography.Text>
          </Form>
        )}
      </Modal>
    </div>
  );
}
