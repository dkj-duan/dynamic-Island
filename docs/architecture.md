# Windows 灵动岛技术架构

## 目标与当前状态

在 Windows 10/11 上提供苹果风格的桌面灵动岛：顶部常驻的透明小窗负责状态展示与快捷操作，独立设置窗口负责配置。当前已实现双/三窗口（设置、灵动岛、外置伙伴）、托盘、九页灵动岛（计时、音乐、邮件、喝水、久坐、AI 额度、设备、消息、通知）、媒体与歌词、系统状态与音频设备切换、邮件验证码、微信与 QQ 消息提醒、AI 额度、番茄钟/喝水/久坐/倒计时、本地存储与迁移。插件运行时尚未实现。

## 技术选型

- Tauri 2：桌面容器、窗口、托盘、单实例与前后端通信；Windows 使用 WebView2。
- React 19、TypeScript、Vite：界面与构建；设置页使用 Ant Design，灵动岛使用自有样式与 CSS 动画。
- Rust：Windows 系统接口、媒体、IMAP、SQLite、凭据与后台轮询。
- SQLite（rusqlite，bundled）：设置与业务数据；Windows 凭据管理器保存邮箱授权码；DPAPI 加密 AI 密钥。

## 分层与依赖方向

1. `src/domain`：与 UI、运行时无关的领域类型与纯逻辑（番茄钟、喝水、倒计时、额度、显示优先级、设置校验与迁移）。
2. `src/features`：按功能组织界面。`island` 渲染灵动岛（计时、音乐、邮件、喝水、久坐、AI 额度、设备、消息、通知九页），`settings` 管理设置交互，`mail`/`ai`/`water`/`stats` 提供数据 hooks。
3. `src/services`：Tauri 命令封装、设置/数据仓库、显示与主题适配、i18n。
4. `src-tauri/src`：平台层。前端不直接调用 Windows API，只通过命令与事件交互。

依赖方向为界面 → 领域/服务 → Tauri 边界。领域层不得依赖 UI 或 Tauri。

## 窗口与运行时

- `main`：设置窗口，启动居中，关闭即隐藏；单实例再次启动时显示该窗口。
- `island`：440×320 CSS 视口的透明、无边框、置顶窗口，通过 URL `?window=island` 选择界面；空闲组件与微信/QQ 消息槽共享时面板可临时加宽到 400px。
- `peek`：启用外置伙伴且需要显示时创建的透明窗口，通过 URL `?window=peek` 选择界面。三个窗口共用 `src/main.tsx`，各自按需加载界面模块和样式。
- 灵动岛 WebView 尺寸固定，展开/收起由 CSS 动画完成。使用 ResizeObserver 记录前后布局尺寸，通过 transform 和 opacity 做弹性展开与定向切页。`set_island_panel_bounds` 在过渡中保留原生绘制范围，稳定后收紧，右键菜单打开时纳入其边界。毛玻璃使用 WebView 内的半透明材质，不启用整窗系统 Acrylic：DWM 的亚克力只能染整个窗口（440×320），无法裁成胶囊或面板形状。
- 高分辨率屏幕按逻辑宽度分级缩放 WebView（1.0–1.4），布局仍按 440×320 CSS 像素计算。
- 托盘提供显示设置、输出设备子菜单、勿扰、开机自启动与退出；设备列表变化时重建菜单。
- 开机自启动使用 `tauri-plugin-autostart`，启动参数 `--autostart` 使应用只显示灵动岛、不弹设置窗口。
- 拖拽松手后（位置事件静默 600 毫秒即视为松手），若胶囊顶端落在屏幕顶部 36 逻辑像素内，自动贴齐到标准顶端偏移并保存位置；任务栏模式下不生效，可在交互设置关闭（`set_island_snap_top`）。
- Windows 使用 `tauri-plugin-single-instance`，避免两个进程写入不同数据库。
- 任务栏模式每 250 毫秒检查灵动岛的置顶标记和主任务栏层级，仅在需要时无焦点提升窗口；全屏避让或窗口隐藏时不提升。此模式是覆盖任务栏，不保证压过其他置顶窗口或 Windows 的系统界面。

## 系统集成

### 媒体与歌词

通过 Global System Media Transport Controls 读取当前会话、曲目与封面，并发送播放/暂停、上一首、下一首请求。部分播放器（如网易云）暴露会话却拒绝控制请求，此时回退到系统媒体按键再试一次，仍失败则向界面返回具体原因。歌词按歌名、歌手与时长查询网易云音乐与 LRCLIB，结果按歌曲信息做短期缓存（结果 10 分钟、失败 2 分钟），同一首歌的时间轴字段渐进上报不会触发重复外呼；封面来自网易云 CDN 并校验协议、体积与格式。切歌时旧请求不得覆盖新歌曲。无媒体会话且此前从未出现过会话时，媒体轮询自动降频，出现播放立即恢复。网易云客户端不提供系统时间轴时，只读本机播放事件日志或已验证版本的时间轴作为回退。

音乐页在本地缩采样封面并限制环境光亮度。仅有时间戳与播放进度时显示三行同步歌词，支持跳转的会话可点击歌词调用 `seek_media`。

### 系统状态与音频设备

- 麦克风占用与静音分别驱动隐私点和静音图标。收起态可选用滚轮调节默认输出音量。`perf.rs` 提供 CPU、内存与网络采样，高负载变化可触发性能组件。
- Core Audio：默认输出设备音量/静音、默认输出与默认输入设备；WMI：显示器亮度；Win32：交流电与电池；WinRT：已连接蓝牙设备及电量。
- 状态采集由 Rust 后台采样线程完成（音量/电源每 2 秒，亮度/蓝牙每 6 秒），按快照比较、仅在变化时向两个窗口广播 `system-status-changed` / `device-status-changed` 事件；前端启动时读取一次作为基线，另有 60 秒一次的低频对账读取兜底。启动时先建立基线，不提示已有状态。
- 状态采集在后台线程执行，不阻塞窗口线程；失败时保留上一份快照，避免误报断开。
- 设备页通过 `get_audio_devices` 获取输出与输入端点，`set_audio_device` 切换默认设备。枚举使用公开的 Core Audio 接口；切换使用未公开的 `IPolicyConfig`（Win10/11 通用），同时设置 Console/Multimedia/Communications 三个角色，失败会向界面返回错误。
- 设备列表不滚动：按数量收缩行高，超过阈值后折成多列，面板高度计入提示条与顶部横幅。

### 邮箱

账户以独立 ID 存储于 SQLite；授权码保存在当前 Windows 用户凭据管理器，并与邮箱地址、服务器及端口绑定。后台以 TLS 连接 IMAP，使用只读 `EXAMINE` 与 `BODY.PEEK`，按 UIDVALIDITY/UID 记录检查位置；首次添加以现有邮件为基线。设置页可编辑账户或单独测试 IMAP 连接。检查间隔约 8 秒，连接按账户复用，失效时丢弃缓存并重连一次。每次读取限制响应大小；验证码按本地规则从纯文本提取。邮件正文与验证码不持久化，提醒仅在内存保留约 5 分钟。

### AI 额度

支持 Codex（本机 CLI App Server）、Antigravity（本机已登录的 Antigravity CLI `agy`）、Kimi Code（仅本机 HTTP 服务）、DeepSeek、MiniMax（中国区/国际区）与 OpenRouter。密钥经 DPAPI 用当前 Windows 用户加密后存入 `ai_accounts`；本地服务令牌同样加密。每两分钟刷新，常驻账户的额度显示在灵动岛；只展示服务实际返回的额度，失败或字段缺失时显示错误。可编辑账户，`pin_ai_account` 接收空 ID 时取消常驻。

### 快捷键、通知转发与任务栏模式

- 全局快捷键在 Rust 侧注册（`apply_hotkeys`），五个动作（`focus`、`water`、`island`、`micMute`、`dnd`）各自可开关并支持双击；被占用的组合键以失败列表返回设置页，触发后经 `global-hotkey` 事件派发到灵动岛。
- 应用通知转发与消息上岛只读本地内容（toast 首行文本、微信 4.x 与 QQ NT 会话列表未读数与摘要），经 `app-notification` 事件进入灵动岛的提示队列，不落盘、不上传；通知平台未就绪时有限重试。
- 消息源以注册表组织（`wechat.rs` / `qq.rs` 各自实现扫描器，结构镜像）：按应用校验窗口进程名，发现会话列表容器后逐项解析联系人、预览与未读数。消息带来源标识，微信、QQ 与普通通知分别聚合在「消息」页与通知页并各自在内存保留最新一条；内容隐藏设置同时遮住联系人和摘要，演示消息不覆盖真实消息。
- 消息提醒在会话内维护按来源的待查看标识，胶囊为不影响提醒优先级的空闲、音乐和计时状态预留统一的消息点击区域（显示最近到达来源的图标）；用户查看对应提醒或成功切换应用后才清除，不能将其视为应用的准确未读数。打开应用时校验已运行的进程：已显示的窗口直接切到前台，隐藏的微信通过开始菜单快捷方式恢复，隐藏的 QQ 通过其唯一托盘宿主请求恢复；成功切换后清除该来源已查看的岛上消息。QQ 最小化时 UIA 树不可读，会漏报。
- `list_monitors` 返回显示器标识与缩放信息。`set_island_monitor` 按目标屏幕 DPI 停靠，`targetMonitorId` 随外观保存，复位和退出任务栏时优先使用当前选择，目标不可用时回退主屏。
- 任务栏模式（`check_taskbar_mode` / `set_taskbar_mode`）把胶囊覆盖在主显示器底部任务栏左侧，面板向上展开；桌面/任务栏两种摆放决定面板的展开方向与命中区域计算。

### 存储与迁移

- SQLite 位于可配置的数据目录，默认使用应用数据目录；位置索引写在应用配置目录的 `data-location.json`。
- 数据库 `PRAGMA user_version` 当前为 6（连接启用 `WAL` 与 `synchronous = NORMAL`）：`settings`（键值 JSON）、`mail_accounts`、`ai_accounts`、`daily_stats`（喝水、番茄、久坐）。
- 设置结构带版本（外观当前为 v33），读取时校验版本与字段；v27 新增收起样式，v28 增加毛玻璃预设，v29–v32 演进自由配色、伙伴形象与外置探头，旧配置平滑迁移，未知或未来版本报错而不是覆盖。
- 外观 v33 保存面板页顺序与可见性、勿扰、声音、通知过滤、滚轮音量、目标屏幕和新增快捷键。倒计时 v2 兼容 v1，新增按本地日历日计算的 `date` 类型。
- `storage/bundle.rs` 按白名单导出五类偏好，排除账户、凭据、正文、统计和运行进度。导入限制 256 KiB，验证后使用单一事务写入，主窗口严格重读五类配置，更新概览并通知岛。诊断仅含版本、屏幕规格、数据库完整性与计数、部分开关和通知授权状态。
- 切换数据目录使用 SQLite 备份、完整性检查与原子更新索引，并同步清理邮件监控缓存；不覆盖目标目录已有文件，旧目录保留。
- 数据库连接与迁移失败时不静默重建，避免覆盖用户数据。

## 前端结构

- `src/main.tsx` 按窗口 URL 选择 `IslandWindow` 或设置界面。
- 设置页提供今日概览和空闲、音乐、计时、提醒、展开、任务栏六态预览。Ant Design 仅由设置窗口加载。岛支持固定面板、右键菜单和自定义页序。
- 托盘维护运行时勿扰状态，两个窗口先订阅再查询。设置窗口合并更新并负责保存，收到广播时不回发命令。Web Audio 在本机合成提示音及专注白噪音，勿扰时停用，两者均不依赖外部音频文件。
- 灵动岛状态主要包括：展开状态、当前页、计时器、番茄进度、喝水、计次、媒体、邮件、AI 额度与系统状态。
- 设置窗口使用 Ant Design 组件与各设置页；修改通过仓库层保存并广播事件。

### 事件

| 事件                                                                              | 方向            | 用途                   |
| --------------------------------------------------------------------------------- | --------------- | ---------------------- |
| `dnd-changed`                                                                     | Rust → 两个窗口 | 勿扰状态同步           |
| `appearance-changed`                                                              | 设置 → 灵动岛   | 外观/语言/闲时组件更新 |
| `pomodoro-changed` / `water-changed` / `sedentary-changed` / `countdowns-changed` | 设置 → 灵动岛   | 配置同步               |
| `sedentary-stand-recorded`                                                        | 设置 → 灵动岛   | 久坐起身记录同步       |
| `mail-accounts-changed` / `ai-accounts-changed`                                   | 设置 → 灵动岛   | 账户列表同步           |
| `ai-quota-updated`                                                                | Rust → 两窗口   | 额度刷新结果           |
| `daily-stats-changed`                                                             | Rust → 两窗口   | 喝水/番茄统计更新      |
| `system-status-changed` / `device-status-changed`                                 | Rust → 两窗口   | 状态采样结果（仅变化） |
| `global-hotkey`                                                                   | Rust → 灵动岛   | 全局快捷键触发         |
| `app-notification`                                                                | Rust → 灵动岛   | 转发的系统通知         |
| `fullscreen-changed`                                                              | Rust → 灵动岛   | 全屏应用前台/退出      |
| `autostart-changed`                                                               | Rust → 设置     | 自启动状态变化         |
| `system-notice-preview`                                                           | 设置 → 灵动岛   | 演示系统提示           |
| `island-lyrics-changed`                                                           | 灵动岛 → 设置   | 岛上歌词开关           |
| `update-download-progress`                                                        | Rust → 设置     | 更新安装包下载进度     |

## 命令面

Tauri 命令按模块注册，主要包括：

- 窗口/托盘：`open_settings`、`reveal_settings_window`、`show_settings_window`、`quit_app`、`island_diagnostic`、`set_island_expanded`、`set_island_panel_bounds`、`set_fullscreen_avoid`、`apply_island_scale`、`start_island_drag`、`check_taskbar_mode`、`set_taskbar_mode`、`reset_island_position`、`list_monitors`、`set_island_monitor`、`get_dnd_mode`、`set_dnd_mode`、`set_window_theme`、`get_system_theme`、`mascot_peek::*`。
- 自启动：`get_autostart`、`set_autostart`、`is_autostart_launch`。
- 快捷键与通知：`hotkeys::apply_hotkeys`、`notifications::get_notification_access`、`notifications::set_notification_forwarding`、`notifications::open_notification_settings`、`wechat::set_wechat_notifications`、`wechat::open_wechat`、`qq::set_qq_notifications`、`qq::open_qq`、`set_island_snap_top`。
- 媒体：`get_media_state`、`get_media_artwork`、`control_media`、`seek_media`；歌词 `lyrics::get_lyrics`。
- 系统与音频：`system_status::get_system_status`、`system_status::get_device_status`、`toggle_microphone_mute`、`adjust_system_volume`、`get_audio_devices`、`set_audio_device`。
- 邮件：`mail::list_mail_accounts`、`add_mail_account`、`update_mail_account`、`test_mail_account`、`remove_mail_account`、`poll_mail`、`get_mail_monitor_status`、`copy_mail_code`。
- AI：`ai_quota::list_ai_accounts`、`add_ai_account`、`update_ai_account`、`remove_ai_account`、`pin_ai_account`、`query_ai_quota`。
- 存储：`load/save_*` 系列（含久坐设置与进度）、`get_daily_stats`、`add_water`、`reset_water`、`record_pomodoro`、`record_sedentary`、`reset_sedentary`、`get_data_directory`、`set_data_directory`、`use_existing_data_directory`、`open_data_directory`、`export_settings_bundle`、`import_settings_bundle`、`export_diagnostics`。
- 版本更新：`updater::check_app_update`、`updater::download_and_install_update`、`updater::open_release_page`（仅 `main` 窗口手动触发，固定 GitHub HTTPS 域名与有界下载）。

## 安全与隐私边界

- 外部数据（网络响应、IMAP 邮件、本机服务输出）先校验再使用；限制重定向、响应大小与超时；WebView 启用最小权限 CSP，文件选择与保存权限（`dialog:allow-open`、`dialog:allow-save`）仅授予 `main` 设置窗口。
- 共享网络客户端（`http.rs`）复用 TLS/TCP 连接并默认禁止自动重定向；后台线程通过 `background.rs` 条件变量在功能关闭时零空转休眠。
- 凭据不写入日志、不提交仓库；邮箱授权码只进凭据管理器，AI 密钥只以 DPAPI 密文入库。
- 所有网络请求发往固定可信域名；Kimi 只访问 `127.0.0.1`。详细清单见 README「数据与隐私」。
- 应用不包含遥测与后台静默更新检查；版本更新仅在用户于「设置 → 关于」手动点击检查时访问 GitHub Releases。

## 验证

每个新功能在领域逻辑边界写单元测试；平台功能必须在真实 Windows 桌面手工验收：透明窗口、点击穿透、DPI、真实播放器、IMAP 账户与音频设备。依赖变更须提交 npm 与 Cargo 锁文件。

## 扩展设计（规划，尚未承诺稳定协议）

未来插件使用独立进程与版本化消息通信：清单声明 ID、协议版本、能力和入口；宿主管理启动、停止、超时、错误与重启。活动消息包含来源、稳定 ID、标题、摘要、优先级和时间；操作通过显式 action ID 往返。明确版本协商、资源限制与卸载流程后再发布 SDK。进程隔离不等于安全沙箱，运行第三方代码前必须确认来源与权限。
