# 发布流程

## 版本号

版本号保存在三处（并同步更新两份锁文件），必须保持一致：

- `package.json`（及 `package-lock.json`）
- `src-tauri/Cargo.toml`（及 `src-tauri/Cargo.lock`）
- `src-tauri/tauri.conf.json`

每次发布前同步上述版本，并在 `CHANGELOG.md` 中补充对应版本条目。

## 本地构建与检查

```powershell
npm ci
npm run check
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

NSIS 安装包输出到 `src-tauri/target/release/bundle/nsis/`。安装包未做代码签名，Windows SmartScreen 可能提示未知发布者。

## 发布到 GitHub Releases

### 方式一：本地构建 + `gh` CLI 直接发布

```powershell
git push origin main
gh release create v0.3.0 "src-tauri/target/release/bundle/nsis/Dynamic Island_0.3.0_x64-setup.exe" `
  --target main --title "Dynamic Island v0.3.0" --notes-file <notes.md>
```

### 方式二：通过 GitHub Actions 发布

1. 确认三处版本号、锁文件与 `CHANGELOG.md` 已更新并提交。
2. 推送版本标签（例如 `v0.3.0`）：

   ```powershell
   git tag v0.3.0
   git push origin v0.3.0
   ```

3. `.github/workflows/release.yml` 会在 `windows-latest` 上校验三处版本号一致、执行全量检查、构建 NSIS 安装包并创建草稿 Release。
4. 在 GitHub Releases 页面确认产物与说明后手动发布。

## 客户端升级说明

- 应用内「设置 → 关于 → 检查更新」仅在用户手动点击时访问 GitHub Releases API；检测到新版本后支持一键下载并启动 NSIS 安装程序覆盖升级（严格校验 `github.com` / `*.githubusercontent.com` HTTPS 地址、文件体积上限与 PE 头）。
- 手动或通过更新入口升级已识别的旧版 NSIS 安装时，安装器直接跳过卸载选择并覆盖安装，保留原有数据与开机自启动设置；若安装目录变更，启用的启动项会更新至新位置。普通卸载仍会移除该启动项。
- NSIS 模板 `src-tauri/installer-template.nsi` 基于 Tauri CLI 2.12.4，许可见 `src-tauri/TAURI-NSIS-LICENSE.txt`。升级 Tauri CLI 时须对照上游模板重新合并项目的升级与启动项逻辑，并重新测试安装、升级、取消与卸载。

## 回滚

- 若发布说明或产物有误，先取消发布或删除对应 Release 与标签，修复后使用递增的新版本号重新发布。
- 不要对已发布的标签强制推送；版本号只增不复用。
