import { useEffect, useRef, useState } from "react";
import {
  Alert,
  App,
  Button,
  Col,
  Empty,
  Form,
  Input,
  List,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Typography,
} from "antd";
import {
  ApiOutlined,
  DeleteOutlined,
  EditOutlined,
  MailOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import type { MailAccount } from "../mail/types";
import { Section } from "./ui/Section";
import { getLanguage, t } from "../../services/i18n";

type MailAccountItem = MailAccount & { name?: string };

const providers = [
  { id: "163", name: "网易 163", host: "imap.163.com" },
  { id: "126", name: "网易 126", host: "imap.126.com" },
  { id: "qq", name: "QQ 邮箱", host: "imap.qq.com" },
  { id: "gmail", name: "Gmail", host: "imap.gmail.com" },
  { id: "custom", name: "其他 IMAP 邮箱", host: "" },
];

function providerForHost(host: string): string {
  const match = providers.find(
    (item) => item.host && item.host.toLowerCase() === host.toLowerCase(),
  );
  return match ? match.id : "custom";
}

export function MailSettings() {
  const { message } = App.useApp();
  const desktop = isTauri();
  const [accounts, setAccounts] = useState<MailAccountItem[]>([]);
  const [monitorStatus, setMonitorStatus] = useState<Record<string, string>>(
    {},
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [provider, setProvider] = useState("163");
  const [name, setName] = useState("");
  const [host, setHost] = useState("imap.163.com");
  const [email, setEmail] = useState("");
  const [secret, setSecret] = useState("");
  const [port, setPort] = useState("993");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  async function refresh() {
    try {
      setAccounts(await invoke<MailAccountItem[]>("list_mail_accounts"));
    } catch {
      message.error(t("无法读取邮箱账户，请检查数据目录。"));
    }
  }

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void invoke<MailAccountItem[]>("list_mail_accounts")
      .then((value) => {
        if (active) setAccounts(value);
      })
      .catch(() => {
        if (active) message.error(t("无法读取邮箱账户，请检查数据目录。"));
      });
    return () => {
      active = false;
    };
  }, [desktop, message]);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let timer: number | undefined;
    async function poll() {
      try {
        const states = await invoke<Record<string, string>>(
          "get_mail_monitor_status",
        );
        if (active) setMonitorStatus(states);
      } catch {
        /* account configuration remains usable if status is unavailable */
      } finally {
        if (active) timer = window.setTimeout(() => void poll(), 5000);
      }
    }
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [desktop]);

  async function signalChange() {
    try {
      await emitTo("island", "mail-accounts-changed");
    } catch {
      /* the island also refreshes periodically */
    }
  }

  function openAdd() {
    setEditingId(null);
    setProvider("163");
    setName("");
    setHost("imap.163.com");
    setPort("993");
    setEmail("");
    setSecret("");
    setTestFeedback(null);
    setModalOpen(true);
  }

  function openEdit(account: MailAccountItem) {
    setEditingId(account.id);
    setProvider(providerForHost(account.host));
    setName(account.name ?? "");
    setHost(account.host);
    setPort(String(account.port));
    setEmail(account.email);
    setSecret("");
    setTestFeedback(null);
    setModalOpen(true);
  }

  async function testConnection() {
    if (!desktop || testing || busy) return;
    const parsedPort = Number(port);
    if (
      !email.trim() ||
      !host.trim() ||
      !secret ||
      !Number.isInteger(parsedPort) ||
      parsedPort < 1 ||
      parsedPort > 65535
    ) {
      setTestFeedback({
        type: "error",
        text: t("请填写有效的邮箱、服务器、端口和授权码。"),
      });
      return;
    }
    setTesting(true);
    setTestFeedback(null);
    try {
      await invoke<string>("test_mail_account", {
        address: email.trim(),
        host: host.trim(),
        port: parsedPort,
        password: secret,
      });
      setTestFeedback({
        type: "success",
        text: t("连接成功"),
      });
    } catch (error) {
      setTestFeedback({
        type: "error",
        text: `${t("连接失败")}: ${String(error)}`,
      });
    } finally {
      setTesting(false);
    }
  }

  const editing = accounts.find((account) => account.id === editingId);
  const changedTarget =
    editing &&
    (editing.email !== email.trim() ||
      editing.host !== host.trim().toLowerCase() ||
      editing.port !== Number(port));
  async function submit() {
    if (!desktop || busy || testing) return;
    if (changedTarget && !secret) {
      message.error(t("更换邮箱地址、服务器或端口时请重新输入授权码"));
      return;
    }
    const parsedPort = Number(port);
    const isEdit = editingId !== null;
    if (
      !email.trim() ||
      !host.trim() ||
      (!isEdit && !secret) ||
      !Number.isInteger(parsedPort) ||
      parsedPort < 1 ||
      parsedPort > 65535
    ) {
      message.error(t("请填写有效的邮箱、服务器、端口和授权码。"));
      return;
    }
    setBusy(true);
    try {
      if (isEdit) {
        await invoke<MailAccountItem>("update_mail_account", {
          id: editingId,
          name: name.trim(),
          address: email.trim(),
          host: host.trim(),
          port: parsedPort,
          password: secret ? secret : null,
        });
        setSecret("");
        setModalOpen(false);
        await refresh();
        await signalChange();
        message.success(t("账户已更新"));
      } else {
        await invoke("add_mail_account", {
          input: {
            email: email.trim(),
            host: host.trim(),
            port: parsedPort,
            secret,
          },
        });
        setModalOpen(false);
        setSecret("");
        setEmail("");
        await refresh();
        await signalChange();
        message.success(t("邮箱已添加，将提醒之后收到的新邮件。"));
      }
    } catch (error) {
      message.error(
        isEdit ? String(error) : `${t("添加失败：")}${String(error)}`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(account: MailAccountItem) {
    if (busy) return;
    setBusy(true);
    try {
      await invoke("remove_mail_account", { id: account.id });
      await refresh();
      await signalChange();
      message.success(t("邮箱已移除。"));
    } catch (error) {
      message.error(`${t("移除失败：")}${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  const isEdit = editingId !== null;
  const feedbackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (testFeedback) feedbackRef.current?.scrollIntoView({ block: "nearest" });
  }, [testFeedback]);

  return (
    <div className="antd-stack settings-detail account-page mail-page">
      <Section
        title={t("已添加的邮箱")}
        description={t("约每 8 秒检查一次收件箱，不改变邮件已读状态。")}
        extra={
          <Space>
            <span className="section-inline-note">
              {accounts.length ? `${accounts.length} ${t("个")}` : t("未添加")}
            </span>
            <Button
              size="small"
              type="primary"
              icon={<PlusOutlined />}
              disabled={!desktop || busy}
              onClick={openAdd}
              title={t("添加邮箱")}
              aria-label={t("添加邮箱")}
            />
          </Space>
        }
      >
        {accounts.length ? (
          <List
            split={false}
            dataSource={accounts}
            renderItem={(account) => {
              const displayName = account.name?.trim();
              const preset = providers.find(
                (item) =>
                  item.host &&
                  item.host.toLowerCase() === account.host.toLowerCase(),
              );
              const check = monitorStatus[account.id];
              const healthy = check === "检查正常";
              const failed = check === "检查失败，请检查网络和授权码";
              const status =
                getLanguage() === "en-US" && (healthy || failed)
                  ? healthy
                    ? t("已连接")
                    : t("读取失败")
                  : check || t("等待首次检查");
              return (
                <List.Item
                  className="account-card"
                  actions={[
                    <Button
                      key="edit"
                      type="text"
                      size="small"
                      icon={<EditOutlined />}
                      disabled={busy}
                      aria-label={`${t("编辑")} ${displayName || account.email}`}
                      title={`${t("编辑")} ${displayName || account.email}`}
                      onClick={() => openEdit(account)}
                    />,
                    <Popconfirm
                      key="delete"
                      title={t("移除邮箱？")}
                      description={`${account.email} ${t("的授权码也会从凭据管理器删除。")}`}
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
                        aria-label={`${t("移除 ")}${account.email}`}
                        title={`${t("删除")} ${account.email}`}
                      />
                    </Popconfirm>,
                  ]}
                >
                  <div className="antd-list-row">
                    <span className="antd-list-icon">
                      <MailOutlined />
                    </span>
                    <div className="antd-list-copy">
                      <strong>
                        {displayName ||
                          (preset ? t(preset.name) : t("其他 IMAP 邮箱"))}
                      </strong>
                      <span>{account.email}</span>
                      <small>
                        {displayName && preset ? `${t(preset.name)} · ` : ""}
                        {account.host}:{account.port}
                      </small>
                    </div>
                    <div
                      className={`detail-pill mail-status ${healthy ? "is-healthy" : failed ? "is-error" : ""}`}
                      title={check}
                    >
                      {status}
                    </div>
                  </div>
                </List.Item>
              );
            }}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              desktop ? t("还没有邮箱账户") : t("请在桌面应用中添加邮箱")
            }
          >
            {desktop && (
              <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
                {t("添加邮箱")}
              </Button>
            )}
          </Empty>
        )}
      </Section>

      <Modal
        className="detail-modal mail-settings-modal"
        centered
        open={modalOpen}
        title={isEdit ? t("编辑邮箱账户") : t("添加邮箱")}
        okText={isEdit ? t("保存") : t("连接并添加")}
        cancelText={t("取消")}
        confirmLoading={busy}
        okButtonProps={{ disabled: testing }}
        width={560}
        onCancel={() => {
          if (!busy && !testing) {
            setSecret("");
            setModalOpen(false);
          }
        }}
        onOk={() => void submit()}
        destroyOnHidden
        footer={(_, { OkBtn, CancelBtn }) => (
          <div className="antd-modal-footer">
            <Button
              icon={<ApiOutlined />}
              loading={testing}
              disabled={
                !desktop || busy || !email.trim() || !host.trim() || !secret
              }
              onClick={() => void testConnection()}
            >
              {testing ? t("正在测试连接") : t("测试连接")}
            </Button>
            <Space>
              <CancelBtn />
              <OkBtn />
            </Space>
          </div>
        )}
      >
        <Form layout="vertical" requiredMark={false} disabled={busy || testing}>
          <div className="mail-provider-fields">
            <Form.Item label={t("邮箱服务商")}>
              <Select
                prefix={<MailOutlined />}
                value={provider}
                onChange={(next) => {
                  const selected = providers.find((item) => item.id === next)!;
                  setProvider(selected.id);
                  if (selected.host) setHost(selected.host);
                  setPort("993");
                  setTestFeedback(null);
                }}
                options={providers.map((item) => ({
                  value: item.id,
                  label: t(item.name),
                }))}
              />
            </Form.Item>
            {isEdit && (
              <Form.Item label={t("名称")}>
                <Input
                  value={name}
                  maxLength={64}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t("例如：个人账户")}
                />
              </Form.Item>
            )}
          </div>
          <Form.Item label={t("邮箱地址")}>
            <Input
              type="email"
              value={email}
              autoComplete="username"
              onChange={(event) => {
                setEmail(event.target.value);
                setTestFeedback(null);
              }}
              placeholder="name@example.com"
            />
          </Form.Item>
          <Row gutter={12}>
            <Col span={16}>
              <Form.Item label={t("IMAP 服务器")}>
                <Input
                  value={host}
                  disabled={provider !== "custom" || testing || busy}
                  onChange={(event) => {
                    setHost(event.target.value);
                    setTestFeedback(null);
                  }}
                  placeholder="imap.example.com"
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label={t("SSL 端口")}>
                <Input
                  inputMode="numeric"
                  maxLength={5}
                  value={port}
                  onChange={(event) => {
                    setPort(event.target.value.replace(/\D/g, ""));
                    setTestFeedback(null);
                  }}
                />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            label={t("邮箱授权码")}
            extra={
              changedTarget
                ? t("更换邮箱地址、服务器或端口时请重新输入授权码")
                : undefined
            }
          >
            <Input.Password
              value={secret}
              autoComplete="off"
              onChange={(event) => {
                setSecret(event.target.value);
                setTestFeedback(null);
              }}
              placeholder={
                isEdit && !changedTarget
                  ? t("留空保留原授权码")
                  : t("邮箱服务商生成的授权码")
              }
            />
          </Form.Item>
          {testFeedback && (
            <div ref={feedbackRef}>
              <Alert
                type={testFeedback.type}
                showIcon
                title={testFeedback.text}
                className="mail-feedback"
                role="status"
              />
            </div>
          )}
          <Typography.Text type="secondary" className="mail-privacy">
            {t(
              "需在服务商开启 IMAP 并使用授权码；授权码存放在 Windows 凭据管理器，换 Windows 用户后需要重新添加。",
            )}
          </Typography.Text>
        </Form>
      </Modal>
    </div>
  );
}
