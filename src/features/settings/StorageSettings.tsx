import { App, Button, Descriptions, Space, Typography } from "antd";
import {
  DownloadOutlined,
  FileSearchOutlined,
  FolderOpenOutlined,
  RedoOutlined,
  SafetyOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Section } from "./ui/Section";
import { t } from "../../services/i18n";

export function StorageSettings({
  canSwitch,
  canEdit,
  onChanged,
  resetMonitor,
  onResetDefaults,
}: {
  canSwitch: boolean;
  canEdit: boolean;
  onChanged: (imported?: boolean) => Promise<void>;
  resetMonitor: boolean;
  onResetDefaults: () => void;
}) {
  const { modal } = App.useApp();
  const [directory, setDirectory] = useState("");
  const [message, setMessage] = useState<{
    type: "danger" | "success";
    text: string;
  } | null>(null);
  function showError(text: string) {
    setMessage({ type: "danger", text });
  }
  const [busy, setBusy] = useState(false);
  const desktop = isTauri();
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void invoke<string>("get_data_directory")
      .then((value) => {
        if (active) setDirectory(value);
      })
      .catch(() => {
        if (active) showError(t("无法读取数据目录"));
      });
    return () => {
      active = false;
    };
  }, [desktop]);

  async function chooseDirectory(existing: boolean) {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("请选择数据存放目录"),
      });
      if (!selected) return;
      setBusy(true);
      const result = await invoke<string>(
        existing ? "use_existing_data_directory" : "set_data_directory",
        { directory: selected },
      );
      setDirectory(result);
      try {
        await onChanged();
        setMessage({
          type: "success",
          text: existing
            ? t("已切换到已有数据，原目录数据保留。")
            : t("数据已复制到新目录，原目录保留备份。"),
        });
      } catch {
        showError(t("数据目录已切换，但设置同步失败，请重启应用。"));
      }
    } catch (error) {
      showError(`${t("切换失败：")}${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function openDataDir() {
    if (!desktop) return;
    try {
      await invoke("open_data_directory");
    } catch {
      showError(t("无法打开数据目录"));
    }
  }

  async function exportSettings() {
    if (!desktop || busy) return;
    try {
      const path = await save({
        title: t("导出设置"),
        defaultPath: "dynamic-island-settings.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      setBusy(true);
      await invoke("export_settings_bundle", { path });
      setMessage({ type: "success", text: t("设置已导出") });
    } catch (error) {
      showError(`${t("导出失败")}: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function importSettings() {
    if (!desktop || busy) return;
    try {
      const selected = await open({
        title: t("导入设置"),
        multiple: false,
        directory: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!selected || typeof selected !== "string") return;
      setBusy(true);
      await invoke("import_settings_bundle", { path: selected });
      try {
        await onChanged(true);
        setMessage({ type: "success", text: t("设置已导入") });
      } catch {
        showError(t("设置已导入，但同步失败，请重启应用。"));
      }
    } catch (error) {
      showError(`${t("导入失败")}: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function exportDiagnostics() {
    if (!desktop || busy) return;
    try {
      const path = await save({
        title: t("导出诊断信息"),
        defaultPath: "dynamic-island-diagnostics.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      setBusy(true);
      await invoke("export_diagnostics", { path });
      setMessage({ type: "success", text: t("诊断信息已导出") });
    } catch (error) {
      showError(`${t("导出失败")}: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function confirmResetDefaults() {
    modal.confirm({
      title: t("恢复默认设置？"),
      content: t("不包含账户、密码或密钥。"),
      okText: t("确认重置"),
      cancelText: t("取消"),
      okButtonProps: { danger: true },
      onOk: async () => {
        if (desktop && resetMonitor) {
          try {
            await invoke("set_island_monitor", { monitorId: null });
          } catch {
            showError(t("切换显示器失败"));
            return;
          }
        }
        onResetDefaults();
        setMessage({ type: "success", text: t("已恢复默认设置") });
      },
    });
  }

  return (
    <div className="antd-stack settings-detail storage-page">
      <div className="storage-main-col">
        <Section
          title={t("数据目录")}
          description={t(
            "设置、邮箱账户与 AI 账户保存在本机数据库中，安装目录与数据目录分开。",
          )}
        >
          <div className="storage-path">
            <Typography.Text copyable={directory ? { text: directory } : false}>
              {desktop ? directory || t("正在读取…") : t("请在桌面应用中查看")}
            </Typography.Text>
          </div>
          <Space wrap>
            <Button
              type="primary"
              icon={<FolderOpenOutlined />}
              disabled={!desktop || busy}
              onClick={() => void openDataDir()}
            >
              {t("打开数据目录")}
            </Button>
            <Button
              disabled={!desktop || busy || !canSwitch}
              loading={busy}
              onClick={() => void chooseDirectory(false)}
            >
              {busy ? t("处理中…") : t("迁移到其他目录")}
            </Button>
            <Button
              disabled={!desktop || busy || !canSwitch}
              onClick={() => void chooseDirectory(true)}
            >
              {t("使用已有数据")}
            </Button>
          </Space>
          <Typography.Paragraph type="secondary" className="antd-hint">
            {t("迁移会复制并校验数据库，不覆盖目标目录中的文件，原目录保留。")}
          </Typography.Paragraph>
          {message && (
            <Typography.Paragraph
              type={message.type}
              className="antd-hint"
              role={message.type === "danger" ? "alert" : "status"}
            >
              {message.text}
            </Typography.Paragraph>
          )}
        </Section>

        <Section className="storage-reset" title={t("恢复默认设置")}>
          <div className="antd-setting-row">
            <Typography.Text type="secondary">
              {t("不包含账户、密码或密钥。")}
            </Typography.Text>
            <Button
              danger
              icon={<RedoOutlined />}
              disabled={!canEdit || busy}
              onClick={confirmResetDefaults}
            >
              {t("恢复默认设置")}
            </Button>
          </div>
        </Section>
      </div>

      <Section title={t("快捷操作")} className="storage-backup">
        <div className="backup-actions">
          <Button
            icon={<DownloadOutlined />}
            disabled={!desktop || busy || !canSwitch}
            onClick={() => void exportSettings()}
          >
            {t("导出设置")}
          </Button>
          <Button
            icon={<UploadOutlined />}
            disabled={!desktop || busy || !canSwitch}
            onClick={() => void importSettings()}
          >
            {t("导入设置")}
          </Button>
          <Button
            icon={<FileSearchOutlined />}
            disabled={!desktop || busy}
            onClick={() => void exportDiagnostics()}
          >
            {t("导出诊断信息")}
          </Button>
        </div>
        <div className="storage-privacy">
          <SafetyOutlined /> {t("不包含账户、密码或密钥。")}
        </div>
        <details>
          <summary>{t("凭据与隐私")}</summary>
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label={t("邮箱授权码")}>
              {t("Windows 凭据管理器，不写入数据库")}
            </Descriptions.Item>
            <Descriptions.Item label={t("AI 密钥")}>
              {t("当前 Windows 用户加密后入库，换用户需重新添加")}
            </Descriptions.Item>
            <Descriptions.Item label={t("邮件内容")}>
              {t("仅内存保留约 5 分钟，不保存正文与验证码")}
            </Descriptions.Item>
          </Descriptions>
        </details>
      </Section>
    </div>
  );
}
