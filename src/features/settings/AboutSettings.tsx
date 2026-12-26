import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { App, Button, Card, Progress, Space, Tag, Typography } from "antd";
import {
  BellOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloudDownloadOutlined,
  CloudOutlined,
  CustomerServiceOutlined,
  ExportOutlined,
  FolderOpenOutlined,
  HourglassOutlined,
  MailOutlined,
  MessageOutlined,
  ReloadOutlined,
  RiseOutlined,
  RobotOutlined,
  SafetyOutlined,
} from "@ant-design/icons";
import { Section } from "./ui/Section";
import { t } from "../../services/i18n";
import appIcon from "../../assets/app-icon.png";
import { version as packageVersion } from "../../../package.json";

interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number | null;
  notes: string;
  publishedAt: string | null;
}

interface DownloadProgress {
  downloaded: number;
  total: number | null;
}

const aboutFeatures = [
  {
    icon: <ClockCircleOutlined />,
    label: "计时器与番茄钟",
    text: "一键开始专注或休息，结束时灵动岛持续提醒。",
  },
  {
    icon: <CustomerServiceOutlined />,
    label: "音乐控制",
    text: "显示曲名、歌手与同步歌词，可直接切歌和暂停。",
  },
  {
    icon: <MailOutlined />,
    label: "邮箱验证码",
    text: "新邮件验证码直接显示在岛上，一键复制。",
  },
  {
    icon: <RobotOutlined />,
    label: "AI 额度",
    text: "Codex、Antigravity、DeepSeek 等账户额度常驻显示。",
  },
  {
    icon: <CloudOutlined />,
    label: "喝水打卡",
    text: "记录每日饮水量，进度以圆环显示在灵动岛。",
  },
  {
    icon: <RiseOutlined />,
    label: "久坐提醒",
    text: "按间隔提醒起身，记录每天的活动次数。",
  },
  {
    icon: <HourglassOutlined />,
    label: "倒计时",
    text: "按目标时间、目标日期或固定时长倒计时，可在胶囊上查看。",
  },
  {
    icon: <MessageOutlined />,
    label: "微信/QQ 消息提醒",
    text: "在岛上查看微信和 QQ 消息，可分别设置提醒方式。",
  },
  {
    icon: <BellOutlined />,
    label: "系统状态提醒",
    text: "音量、亮度、电源、蓝牙与性能变化即时提示。",
  },
];

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AboutSettings({ onStorage }: { onStorage: () => void }) {
  const { message } = App.useApp();
  const [version, setVersion] = useState(packageVersion);
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);

  useEffect(() => {
    if (!isTauri()) return;
    void getVersion()
      .then(setVersion)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<DownloadProgress>("update-download-progress", (event) => {
      if (active) setProgress(event.payload);
    }).then((dispose) => {
      if (active) unlisten = dispose;
      else dispose();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  async function handleCheckUpdate() {
    if (!isTauri()) {
      message.info(t("浏览器预览模式不支持检查更新"));
      return;
    }
    setChecking(true);
    setUpdateError(null);
    try {
      const info = await invoke<UpdateInfo>("check_app_update");
      setUpdateInfo(info);
      if (!info.hasUpdate) {
        message.success(t("当前已是最新版本"));
      }
    } catch (error) {
      const text = String(error);
      setUpdateError(text);
      message.error(text);
    } finally {
      setChecking(false);
    }
  }

  async function handleDownloadAndInstall() {
    if (!updateInfo?.downloadUrl || !updateInfo.assetName) return;
    setDownloading(true);
    setUpdateError(null);
    setProgress({ downloaded: 0, total: updateInfo.assetSize });
    try {
      await invoke("download_and_install_update", {
        downloadUrl: updateInfo.downloadUrl,
        assetName: updateInfo.assetName,
      });
      message.success(t("安装包已下载，正在启动安装程序…"));
    } catch (error) {
      const text = String(error);
      setUpdateError(text);
      message.error(text);
      setDownloading(false);
    }
  }

  async function handleOpenRelease(url: string) {
    if (!isTauri()) return;
    try {
      await invoke("open_release_page", { url });
    } catch (error) {
      message.error(String(error));
    }
  }

  const downloadPercent =
    progress && progress.total && progress.total > 0
      ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
      : undefined;

  return (
    <div className="antd-stack settings-detail about-page">
      <Card className="about-identity">
        <div className="antd-about-head">
          <img className="antd-about-mark" src={appIcon} alt="" />
          <div className="antd-about-copy">
            <div className="antd-about-title">
              <Typography.Title level={3}>{t("灵动岛")}</Typography.Title>
              <Tag variant="filled">v{version}</Tag>
            </div>
            <Typography.Text type="secondary">
              {t("为 Windows 桌面打造的状态提醒与快捷操作入口。")}
            </Typography.Text>
          </div>
          <Space className="antd-about-actions" wrap>
            <Button
              type={updateInfo?.hasUpdate ? "default" : "primary"}
              icon={<ReloadOutlined spin={checking} />}
              loading={checking}
              disabled={downloading}
              onClick={() => void handleCheckUpdate()}
            >
              {t("检查更新")}
            </Button>
            <Button icon={<FolderOpenOutlined />} onClick={onStorage}>
              {t("查看数据目录")}
            </Button>
          </Space>
        </div>

        {(updateInfo || updateError) && (
          <div className="about-update-bar" role="status">
            {updateError ? (
              <Typography.Text type="danger">{updateError}</Typography.Text>
            ) : updateInfo?.hasUpdate ? (
              <div className="about-update-found">
                <div className="about-update-meta">
                  <Space size={8} wrap>
                    <Tag color="blue" variant="filled">
                      {t("发现新版本")} v{updateInfo.latestVersion}
                    </Tag>
                    {updateInfo.assetSize && (
                      <Typography.Text type="secondary">
                        {formatMegabytes(updateInfo.assetSize)}
                      </Typography.Text>
                    )}
                  </Space>
                  {updateInfo.notes && (
                    <Typography.Text
                      type="secondary"
                      className="about-update-notes"
                      ellipsis={{ tooltip: updateInfo.notes }}
                    >
                      {updateInfo.notes.replace(/\s+/g, " ")}
                    </Typography.Text>
                  )}
                </div>
                <Space size={8} wrap>
                  {updateInfo.downloadUrl && updateInfo.assetName && (
                    <Button
                      type="primary"
                      size="small"
                      icon={<CloudDownloadOutlined />}
                      loading={downloading}
                      onClick={() => void handleDownloadAndInstall()}
                    >
                      {downloading ? t("正在下载更新…") : t("下载并安装")}
                    </Button>
                  )}
                  <Button
                    size="small"
                    icon={<ExportOutlined />}
                    onClick={() =>
                      void handleOpenRelease(updateInfo.releaseUrl)
                    }
                  >
                    {t("查看发布页")}
                  </Button>
                </Space>
                {downloading && progress && (
                  <div className="about-update-progress">
                    <Progress
                      size="small"
                      percent={downloadPercent ?? 0}
                      status="active"
                      showInfo={downloadPercent !== undefined}
                    />
                    <Typography.Text type="secondary">
                      {formatMegabytes(progress.downloaded)}
                      {progress.total
                        ? ` / ${formatMegabytes(progress.total)}`
                        : ""}
                    </Typography.Text>
                  </div>
                )}
              </div>
            ) : (
              <div className="about-update-latest">
                <CheckCircleOutlined />
                <span>{t("当前已是最新版本")}</span>
                {updateInfo?.releaseUrl && (
                  <Button
                    type="link"
                    size="small"
                    icon={<ExportOutlined />}
                    onClick={() =>
                      void handleOpenRelease(updateInfo.releaseUrl)
                    }
                  >
                    {t("查看发布页")}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Card>

      <Section title={t("主要功能")}>
        <div className="about-features">
          {aboutFeatures.map((feature) => (
            <div className="antd-feature" key={feature.label}>
              <span className="antd-feature-icon">{feature.icon}</span>
              <div>
                <strong>{t(feature.label)}</strong>
                <Typography.Text type="secondary">
                  {t(feature.text)}
                </Typography.Text>
              </div>
            </div>
          ))}
        </div>
      </Section>
      <footer className="about-footer">
        <div className="about-stack">
          <strong>{t("技术栈")}</strong>
          {["Tauri 2", "React 19", "Rust", "Ant Design"].map((name) => (
            <span key={name} className="detail-pill">
              {name}
            </span>
          ))}
        </div>
        <div>
          <strong>{t("运行环境")}</strong> Windows 10/11 · WebView2
        </div>
        <div className="about-privacy">
          <SafetyOutlined /> {t("本机 SQLite，凭据使用 Windows 用户加密")}
        </div>
      </footer>
    </div>
  );
}
