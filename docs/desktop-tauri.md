# Rust / Tauri v2 桌面打包指南

本项目已内置完整的 **Tauri v2 + Rust** 桌面端工程（位于 `src-tauri/`），可以将 React/TypeScript 前端打包为体积小巧、离线可用、支持本地文件系统读写与原生对话框的跨平台桌面应用（Windows / macOS / Linux）。

---

## 桌面版架构设计

| 层级 | 模块位置 | 职责说明 |
| :--- | :--- | :--- |
| **Web / 渲染层** | `src/` | React 18 + Canvas 2D 高精渲染、多场景教学、360° 雷达、方向盘操控与轨迹回放 |
| **前端适配桥接层** | `src/lib/desktop.ts` | 自动识别运行环境：在浏览器中回退 `localStorage` 与网页下载；在 Tauri 桌面端自动通过 `window.__TAURI__.core.invoke` 调用 Rust 原生命令 |
| **Tauri 配置与权限** | `src-tauri/tauri.conf.json`<br>`src-tauri/capabilities/default.json` | 窗口尺寸（1400×880，最小 960×660）、全局 IPC 开关、原生对话框 ACL 能力、多平台 Bundle 图标配置 |
| **Rust 原生命令层** | `src-tauri/src/lib.rs` | 提供 7 个 `#[tauri::command]` 命令：应用信息、本地方案库增删查、原生保存/打开 JSON 对话框、原生轨迹安全审计 |
| **Rust 本地存储模块** | `src-tauri/src/storage.rs` | 将用户自定义车库/避障方案持久化至系统应用数据目录（`app_data_dir/scenarios/*.json`），内置路径防穿越清洗 |
| **Rust 几何核心模块** | `src-tauri/src/geometry.rs` | 纯 Rust (`std`) 实现阿克曼圆弧运动学与多边形/圆形净距计算，可直接执行原生高速轨迹审计与独立单测 |

---

## 本地环境前置准备

### 1. 安装基础工具链

- **Node.js** `>= 20`
- **Rust** `>= 1.77`（推荐通过 [rustup](https://rustup.rs/) 安装）
- **Tauri CLI v2**：

```bash
cargo install tauri-cli --version "^2.0"
# 或使用 npx @tauri-apps/cli@2
```

### 2. 各操作系统平台依赖

- **Linux (Ubuntu / Debian)**：
  ```bash
  sudo apt-get update
  sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file \
    libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf
  ```
- **macOS**：安装 Xcode Command Line Tools (`xcode-select --install`)。
- **Windows**：安装 Microsoft Visual Studio C++ Build Tools（含 WebView2 Runtime，Win10/Win11 默认内置）。

---

## 常用开发与打包命令

### 1. 启动桌面端热重载开发模式

```bash
cargo tauri dev
# 或安装 @tauri-apps/cli 后运行：
npm run tauri:dev
```

Tauri 会自动启动 Vite 开发服务器（`http://127.0.0.1:5173`），并加载本地桌面窗口。

### 2. 构建跨平台桌面安装包

```bash
cargo tauri build
# 或：
npm run tauri:build
```

打包产物会输出至 `src-tauri/target/release/bundle/`：
- **Linux**：`.deb` / `.AppImage`
- **macOS**：`.dmg` / `.app`
- **Windows**：`.msi` / `.exe` (NSIS)

### 3. 单独验证 Rust 几何与存储核心测试（无需 GUI/WebKit 依赖）

```bash
npm run rust:test-core
```

---

## CI 自动多平台打包

仓库已内置 [`.github/workflows/tauri-release.yml`](../.github/workflows/tauri-release.yml)，支持：
1. 手动触发（GitHub Actions -> `Build Tauri Desktop App` -> `Run workflow`）
2. 推送 `v*` 标签（如 `git tag v0.2.0 && git push --tags`）时，自动并行构建 **Ubuntu / macOS / Windows** 三端安装包并上传为 Artifact。
