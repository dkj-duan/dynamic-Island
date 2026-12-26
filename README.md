# Dynamic Island for Windows

把 macOS 灵动岛带到 Windows 桌面：番茄钟、喝水、久坐提醒、音乐与歌词、邮件验证码、微信与QQ消息提醒、AI 额度和音频设备切换，都收进屏幕顶部一枚始终置顶的胶囊里。

_A dynamic island for Windows 10/11 — pomodoro, water, media & lyrics, mail codes, AI quota and audio device switching in one always-on-top capsule._

Tauri 2 · Rust · React 19 · TypeScript · WebView2 · [MIT License](LICENSE)

[![Quality](https://github.com/dkj-duan/dynamic-Island/actions/workflows/quality.yml/badge.svg)](https://github.com/dkj-duan/dynamic-Island/actions/workflows/quality.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform: Windows 10/11](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4.svg)](#环境要求)

![展开后的音乐页](docs/screenshots/island-music.png)

## 功能

**灵动岛**

- 收起态按内容自适应宽度，悬停或点击展开；可设置鼠标离开后按预设档位收起，或自定义 0～60 秒（0.1 秒步进）。
- 空闲时自定义显示哪些组件：时钟、喝水进度、番茄进度（今日个数 / 专注分钟 / 本轮轮次）、常驻额度环、正在播放、电池与充电、今日专注、连续专注、音量与静音、蓝牙耳机电量、喝水倒计时、倒计时、久坐时长和系统性能（高负载变化时提示）。组件按「常驻 / 活跃 / 变化」三档管理，可全部启用并在预览里拖动排序；排在前 6 个的显示在岛上，其余排队备用，变化组件在数值变化后于胶囊末尾插队、数分钟后自动让位。微信或 QQ 消息角标出现时，空闲胶囊会临时加宽，不会挤掉已选组件。
- 可在「设置 → 外观 → 空闲组件」添加动态小岛伙伴，并在「伙伴形象」中切换经典伙伴和奶蛙。喝水、专注完成、倒计时到点等事件会触发伙伴的小动作。系统开启减少动画时使用静态形象。
- 展开后按页展示计时器、音乐、邮件、喝水、久坐、AI 额度、设备、消息、通知，可自定义顺序、隐藏页面，使用两侧箭头、底部图标、滚轮或数字键 1–9 切换；设备页可直接切换默认扬声器与麦克风。
- 收起态提供经典胶囊、圆角卡片、分组组件、极简细条四种样式，可在设置中即时预览并切换。空闲、计时、音乐和提醒共用所选轮廓；空闲行使用各样式自己的高度，计时与提醒保留 38px 内容高度。实色和毛玻璃是独立材质，可搭配任意收起样式，展开面板沿用所选材质；材质只覆盖胶囊或面板本身，不会在桌面上留下窗口大小的底色。微信/QQ 消息角标会进入与当前样式匹配的独立消息槽，保留品牌反馈和点击区域。
- 展开面板提供经典与灵动两种轮廓。灵动岛默认使用黑色背景，可选背景预设，也可分别自定义背景颜色和文字颜色。配色同时应用于收起、展开和设置页预览。
- 面板可固定，按 Esc 收起。右键菜单可展开或收起、记水、操作计时、切换麦克风静音或勿扰、打开设置。播放音乐或运行计时时，胶囊底部的细线显示进度。
- 麦克风使用中显示橙色隐私点，静音时显示静音图标，点击可切换默认输入设备的静音状态。可选开启收起态滚轮调节系统音量。
- 常驻置顶、可拖动并记住位置。浅色和深色主题只作用于设置窗口。
- 按屏幕逻辑宽度自动分级字号与面板尺寸，适配 2K / 4K 与 Windows 缩放。

**设置窗口**

- 外观：设置页主题（跟随系统 / 浅色 / 深色）、语言（简体中文 / English）、四种收起样式与独立材质、展开样式与灵动岛配色、空闲、音乐、计时、提醒、展开、任务栏六种预览（空闲组件可拖动或按 ← / → 排序）、闲时组件三档管理、音乐页的「岛上歌词」开关。
- 今日概览显示专注时长、番茄数、饮水进度、起身次数和连续专注天数。
- 交互：选择目标显示器、展开方式、自动收起（预设档位或自定义 0～60 秒）、恢复默认位置、拖动松手吸附屏幕顶部、开机自启动、全局快捷键。
- 任务栏模式：将胶囊放在主显示器底部任务栏左侧，面板向上展开；在「设置 → 交互」中切换并可拖动调整位置。当前需要底部且未自动隐藏的主任务栏，属于覆盖窗口，不占用系统任务栏布局空间。
- 提醒：动效与提示音、自动展开、应用通知转发与黑名单。托盘、设置和灵动岛共享勿扰模式，开启时隐藏通知弹出和胶囊验证码，暂停自动展开、提示音和专注白噪音。
- 消息提醒：微信与 QQ 消息上岛，以及各自的自动展开、内容显示、显示时长与演示功能。
- 侧栏搜索：支持中英文关键词快速定位对应设置页。
- 番茄钟 / 喝水 / 久坐提醒：主视觉卡片、可配置参数与近 30 天统计图表。
- 倒计时：每天的目标时间、固定时长或指定日期，可启用一条显示在空闲胶囊。
- 系统状态：音量、亮度、电源、蓝牙、麦克风占用/静音与 CPU/内存/网速实时面板，5 类状态提醒按项开关，以及输出/输入音频设备切换。
- 邮箱可编辑并测试连接，AI 账户支持 Codex、Antigravity、Kimi、DeepSeek、MiniMax、OpenRouter，可编辑、设为常驻或取消常驻。
- 数据与存储 / 关于：支持打开数据目录、脱敏配置 JSON 导入导出、诊断信息导出、恢复默认设置，以及手动检查更新并下载启动安装程序。

## 截图

### 灵动岛

<table>
  <tr>
    <td><img src="docs/screenshots/island-idle.png" alt="收起：闲时" width="331"><br><sub>收起：闲时组件（时钟 · 喝水 · 番茄 · Antigravity 额度 · 音乐频谱 · 小岛伙伴 · 麦克风隐私灯）</sub></td>
    <td><img src="docs/screenshots/island-timer.png" alt="展开：计时器" width="348"><br><sub>展开：番茄钟与专注白噪音</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/island-music.png" alt="展开：音乐" width="348"><br><sub>展开：音乐、封面氛围光与 3 行可点击同步歌词</sub></td>
    <td><img src="docs/screenshots/island-water.png" alt="展开：喝水" width="348"><br><sub>展开：喝水进度与一键记录</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/island-mail.png" alt="展开：邮件" width="348"><br><sub>展开：邮件提醒</sub></td>
    <td><img src="docs/screenshots/island-device.png" alt="展开：设备" width="348"><br><sub>展开：输出与输入设备切换</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/island-sedentary.png" alt="展开：久坐" width="348"><br><sub>展开：久坐提醒与一键起身</sub></td>
    <td><img src="docs/screenshots/island-messages.png" alt="展开：消息" width="348"><br><sub>展开：消息页（微信与 QQ 聚合 · 点击行唤起应用）</sub></td>
  </tr>
</table>

<img src="docs/screenshots/island-ai.png" alt="展开：AI 额度" width="348">
<br><sub>展开：AI 额度（Antigravity · Codex · DeepSeek 多账户切换与同心双圆环）</sub>

### 设置窗口

<img src="docs/screenshots/settings-appearance.png" alt="设置：外观" width="900">

<details>
<summary>更多设置页截图</summary>

<img src="docs/screenshots/settings-interaction.png" alt="设置：交互" width="900">

<img src="docs/screenshots/settings-pomodoro.png" alt="设置：番茄钟" width="900">

<img src="docs/screenshots/settings-water.png" alt="设置：喝水" width="900">

<img src="docs/screenshots/settings-sedentary.png" alt="设置：久坐提醒" width="900">

<img src="docs/screenshots/settings-ai.png" alt="设置：AI 额度" width="900">

<img src="docs/screenshots/settings-mail.png" alt="设置：邮箱提醒" width="900">

<img src="docs/screenshots/settings-messages.png" alt="设置：消息提醒" width="900">

<img src="docs/screenshots/settings-reminder.png" alt="设置：提醒" width="900">

<img src="docs/screenshots/settings-countdown.png" alt="设置：倒计时" width="900">

<img src="docs/screenshots/settings-status.png" alt="设置：系统状态与音频设备" width="900">

<img src="docs/screenshots/settings-storage.png" alt="设置：数据与存储" width="900">

<img src="docs/screenshots/settings-about.png" alt="设置：关于" width="900">

</details>

## 快速开始

### 环境要求

- Windows 10 / 11，需要 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)（Windows 11 已内置）
- Node.js 20+ 与 npm
- Rust stable 与 [Tauri 2 的 Windows 构建依赖](https://v2.tauri.app/start/prerequisites/)（含 Microsoft C++ Build Tools 与 Windows SDK）

### 运行

```powershell
npm ci
npm run tauri dev
```

启动后屏幕顶部出现灵动岛，同时打开设置窗口。关闭设置窗口只是隐藏，可从灵动岛标题栏的设置图标重新打开。

### 构建安装包

```powershell
npm run tauri build
```

产物为 NSIS 安装包（`src-tauri/target/release/bundle/nsis`），安装时可选择目录；应用数据目录与安装目录相互独立。

### 其他命令

```powershell
npm run dev     # 仅浏览器预览，不涉及真实媒体、透明窗口与本地数据
npm run check   # prettier + eslint + vitest + tsc + vite build
```

## 使用说明

### 交互与外观

点击胶囊或悬停展开（在「设置 → 交互」里切换），拖动面板顶部可移动灵动岛，松手时靠近屏幕顶部会自动贴齐顶端，「恢复默认位置」会回到目标显示器顶部居中，显示器不可用时回到主屏。展开面板每一页高度随内容自适应，「立即」表示鼠标离开面板就收起，也可自定义 0～60 秒、精确到 0.1 秒。滚轮与两侧箭头可以切页，设备页等长列表也不会出现滚动条。交互页还可以开启「开机自启动」：开机启动只显示灵动岛，不弹设置窗口。调整设置后会立即同步到灵动岛。

使用悬停展开时，喝水、久坐、邮件、计时完成和应用通知胶囊会暂时改为点击展开，方便操作胶囊上的按钮。微信红点出现时仍可悬停胶囊主体展开，也可直接点击红点查看微信提醒。提醒或通知的「自动展开」是独立设置；如果提醒到达时鼠标已在可操作的胶囊上，该次提醒会保持收起，避免打断点击。

### 番茄钟

专注 / 短休 / 长休三段可分别配置时长，达到设定轮数后下一次休息自动使用长休。只有自然结束的专注才计入统计，手动取消不计。今日完成数与近 30 天专注情况保存在本地。展开的计时器页可以启动「设置 → 倒计时」里配置的时长倒计时，或输入临时 mm:ss；倒计时设置支持目标时间（如下班 18:00）、固定时长和指定日期（按本地日历显示剩余天数、今天或已过），并可选一条显示在空闲胶囊。运行中的番茄、临时计时器和倒计时会跨应用重启恢复；关闭期间已经结束的只恢复为已结束，不会补记番茄。计时结束后岛上保持提醒直到确认。可为计时结束、喝水和久坐开启提示音。专注期间可播放雨声、粉噪或褐噪，计时页可临时静音。

### 喝水

设置每日目标、每杯容量、提醒间隔与提醒时段。到达间隔且当天未达标时，灵动岛出现提醒与喝水动画；提醒只出现在岛上，不弹系统通知。展开喝水页可一键记录一杯或输入自定义毫升数，颜色随完成度从琥珀、天蓝过渡到绿色；设置页可查看近 30 天记录并单独重置今天。

### 久坐

设置久坐提醒间隔，灵动岛按「已坐 N 分钟」在空闲胶囊计时并在超过间隔时提醒；展开久坐页可一键记录起身，点「稍后」可暂缓 10 分钟，暂缓期内不重复提醒。设置页可查看近 30 天起身记录。

### 音乐与歌词

读取 Windows 当前媒体会话，显示旋转封面与取自封面的背景光、曲名、艺人和三行同步歌词。播放器支持跳转时，可拖动进度或点击歌词定位，并提供上一首 / 播放暂停 / 下一首。歌词按歌名、歌手和时长向网易云音乐与 LRCLIB 查询；未找到、无时间戳或网络失败会分别提示，不会伪造同步结果。

「岛上歌词」开启时，收起胶囊显示歌名和当前歌词；没有媒体播放时不显示音乐组件（设置页预览用示例曲目演示位置）。网易云客户端不提供系统时间轴时，会只读本地播放事件日志或已验证版本的时间轴作为回退，该进度不保证可以拖动。

### 邮箱提醒

支持网易 163 / 126、QQ、Gmail 和自定义 IMAP，仅使用 TLS，暂不支持需要 OAuth 的账户。应用在收件箱建立基线后约每 8 秒检查一次新邮件，不改动已读状态：识别到验证码时直接在收起胶囊上显示数字并提供复制，停留到复制或展开为止（最长 2 分钟）；普通邮件显示主题。验证码识别基于文本规则，可能有遗漏或误识别，请以邮件内容为准。

### AI 额度

支持多账户并选择一个常驻灵动岛，每两分钟自动刷新：

| 服务        | 数据来源                                                                        |
| ----------- | ------------------------------------------------------------------------------- |
| Codex       | 本机已登录的 Codex CLI（ChatGPT 周期额度，含重置时间）                          |
| Antigravity | 本机已登录的 Antigravity CLI (agy)（Gemini 与 Claude/GPT 周期额度，含重置时间） |
| Kimi Code   | 本机已启动并登录的本地服务（需端口与访问令牌）                                  |
| DeepSeek    | API 账户余额                                                                    |
| MiniMax     | Token Plan（中国区 / 国际区）                                                   |
| OpenRouter  | 账户积分（需管理密钥）                                                          |

订阅额度用同心圆环展示，单指标时百分比显示在环内；货币余额按金额显示，不推算百分比。只展示服务实际返回的数据，接口缺失或失败时显示错误，不假设满额。

### 系统状态提醒

音量、显示器亮度、电源连接、蓝牙连接和默认音频设备发生变化时会短暂接管灵动岛，随后恢复原有内容。亮度依赖显示器与驱动提供的 WMI 数据，外接显示器可能不支持；蓝牙电量优先读取系统 BatteryLife，经典蓝牙耳机则从 Hands-Free 节点的电量指示读取，设备未上报时自动隐藏。启动时先建立基线，不会提示已有状态；「设置 → 系统状态」可刷新读数或用示例数据演示。

「设置 → 系统状态」和托盘右键菜单都能列出并切换默认输出设备；灵动岛「设备」页同时列出输出与麦克风输入设备，点击即可设为默认。设备枚举使用公开的 Core Audio 接口，切换默认设备依赖 Windows 未公开的 PolicyConfig 接口（Win10/11 通用），失败时会保留原设备并显示错误。

### 全局快捷键与应用通知

「设置 → 交互」为五个动作（开始/暂停专注、记一杯水、展开或收起灵动岛、麦克风静音、勿扰）各自提供开关与组合键录制：按下「录制」后敲击想要的组合即可，支持 Ctrl / Shift / Alt / Win 与字母、数字、F1–F24、Space 的任意组合，也可以开启「双击」要求短时间按两次才触发。前三项默认组合为 Ctrl+Alt+P、Ctrl+Alt+W、Ctrl+Alt+E，后两项默认关闭。组合键在包括全屏应用在内的任何界面都生效；被其他程序占用的组合键会在设置页列出，换个组合或关闭即可。裸字母、数字和空格不允许单独作为快捷键，避免吞掉正常输入。

「微信消息上岛」与「QQ消息上岛」在「设置 → 消息提醒」中分别开启：本地只读扫描 Windows 微信 4.x 与 QQ NT 会话列表的未读数量和摘要，首次启用以现有会话为基线，不补发历史消息。应用需要运行且窗口未最小化，会话列表需能被 Windows UI Automation 读取；界面切换、列表虚拟化、托盘状态、应用更新或未读标记不可用时可能漏报。只识别已扫描过的会话，消息内容不落盘、不上传。每个应用的自动展开、内容显示和显示时长独立设置，默认不自动展开。微信的会话解析参考了 [WeChat Message Notifier](https://github.com/zddiao-max/wechat-message-notifier)，许可证见 `src-tauri/WECHAT-NOTIFIER-LICENSE.txt`。

聊天消息以来源品牌的提示样式展示在聚合的「消息」页上，普通应用通知保留在通知页；各页只保留本次运行中的最新一条，可分别清空。「消息提醒」设置中的「消息演示」使用示例内容，不替换真实消息；关闭「显示消息内容」时也会隐藏联系人和消息摘要。

收到消息提醒后，常驻胶囊、音乐或计时状态会显示对应应用的图标和红点；点击图标查看消息页，或在消息页选择「打开微信 / 打开QQ」。关闭某应用的「显示消息内容」后，新消息只触发图标动画和红点，不弹出消息或自动展开；若其他重要提醒正在显示，消息图标会在胶囊恢复常驻、音乐或计时状态后出现。红点表示本次运行中有待查看的提醒，并非应用的准确未读状态或未读数量；手动查看后消失，应用重启后不保留。应用无法找到或 Windows 阻止切换时会提示手动打开。

「应用通知转发」开启后，系统 toast 通知会以「应用名 + 首行文本」的形式短暂显示在灵动岛上，内容只在本地读取和展示，不落盘、不上传。该功能需要在系统设置中授予「通知访问」权限，设置页会显示当前授权状态并提供跳转；开启转发不会重放已存在于操作中心的历史通知。

提醒触发的自动展开是「被动提示」：面板可见但初始点击穿透、不改变前台焦点，不会打断当前的鼠标操作；把鼠标在面板上停留片刻即恢复可交互，提醒按钮（如记一杯水）可直接点击，随后按自动收起节奏自行收起；点击胶囊仍可正常交互。

## 数据与隐私

- 设置、邮箱账户、邮件游标、AI 账户与每日统计存放于 SQLite。
- 邮箱授权码保存在 Windows 凭据管理器，不写入数据库。更换邮箱地址、服务器或端口时需重新输入授权码。AI 密钥与本地服务令牌经 Windows DPAPI 用当前用户身份加密后入库。
- 不保存邮件正文与验证码；邮件提醒仅在内存保留约 5 分钟。
- 「数据与存储」可打开数据目录、导入或导出 JSON。设置包仅含外观 v33、番茄、喝水、久坐和倒计时 v2 等偏好，不含账户、凭据、消息和历史统计。分享前请检查倒计时名称、屏蔽应用和显示器标识。另可单独导出脱敏诊断信息。
- 「设置 → 数据与存储」可迁移数据目录或复用已有数据库，迁移不会覆盖目标目录中已有的数据库，原目录文件保留。复制数据库到其他 Windows 用户或电脑后，需要重新添加邮箱授权码。

网络请求只发往功能实际需要的服务：

| 功能       | 目标                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------- |
| 歌词       | `music.163.com`、`lrclib.net`；封面来自 `p1.music.126.net`                                                  |
| AI 额度    | `api.deepseek.com`、`openrouter.ai`、`www.minimaxi.com`、`www.minimax.io`                                   |
| Kimi       | 仅本机 `127.0.0.1` 上的 Kimi 服务，不经过外网                                                               |
| 邮箱       | 你填写的 IMAP 服务器；预置 `imap.163.com`、`imap.126.com`、`imap.yeah.net`、`imap.qq.com`、`imap.gmail.com` |
| 版本更新   | 仅在手动点击「检查更新」时访问 `api.github.com`；下载安装包仅允许 `github.com` 与 `*.githubusercontent.com` |
| 网易云回退 | 只读取本机客户端日志，不上传                                                                                |

应用不包含遥测、崩溃上报或后台静默更新检查；除上述功能请求及手动检查更新外不会主动联网。

## 已知限制

- 多显示器可选择停靠目标，同一时间只显示一个岛。任务栏模式使用主屏底部任务栏。全屏应用前台时可自动隐藏。
- 目标时间过点后显示“已到”，次日重新开始。指定日期不会每天重置。
- 只有 Codex 与 Antigravity 返回重置时间，其余服务的接口没有该字段，因此不显示。
- 插件机制尚未实现。
- 浏览器预览（`npm run dev`）只用于调样式，不保存设置，也不调用任何 Windows 能力。
- 安装包未做代码签名；Windows SmartScreen 可能提示未知发布者。升级采用手动检查更新并下载启动 NSIS 安装程序的方式，不后台静默更新。

## 开发

### 项目结构

```
src/features   三套窗口（main / island / peek）的界面与交互
src/domain     纯业务逻辑（番茄钟、喝水、久坐、倒计时、性能、额度、显示优先级……）
src/services   Tauri 命令封装、仓库、Web Audio 合成、显示适配与 i18n
src/styles     设计 token、灵动岛与一屏设置页样式
src-tauri/src  Rust：窗口、系统状态、性能、音频、媒体、歌词、IMAP、AI 额度、更新、SQLite
docs/          架构、开发、发布与路线图文档
```

### 提交前检查

```powershell
npm run check
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

窗口、字体、媒体与额度相关的改动还需要在真实 Windows 桌面上验收（透明区域、点击穿透、DPI 缩放、实际播放器）。

更多设计说明见 [技术架构](docs/architecture.md)，开发约定见 [开发规范](docs/development.md)，发布步骤见[发布流程](docs/release.md)。

## 贡献

欢迎提交 Issue 与 Pull Request。开始前请阅读：

- [贡献指南](CONTRIBUTING.md)：环境搭建、改动范围、测试与提交要求。
- [行为准则](CODE_OF_CONDUCT.md)：参与社区时的基本约定。
- [安全策略](SECURITY.md)：漏洞请私下报告，不要在公开 Issue 中贴出凭据或利用细节。
- [路线图](docs/roadmap.md) 与 [变更日志](CHANGELOG.md)：了解计划中的功能和版本变化。

## 第三方与许可

项目代码以 [MIT 许可](LICENSE)发布，Copyright (c) 2026 dkj。

- 网易云音乐时间轴适配参考了岛仔项目，许可见 [`src-tauri/DAOZAI-LICENSE.txt`](src-tauri/DAOZAI-LICENSE.txt)。
- AI 服务图标及其归属见 [`src/assets/ai/ATTRIBUTION.txt`](src/assets/ai/ATTRIBUTION.txt)。
- 应用图标、吉祥物与界面插图为本项目原创，随项目以 MIT 许可发布。
- 其余第三方依赖的许可证以其各自仓库为准。
