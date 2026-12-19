# 🧠 思维导图

一个极简、本地优先的单页思维导图应用。基于 [Mind Elixir](https://mind-elixir.com/) v5 构建，纯前端，数据存储在浏览器本地。可选 Tauri 桌面端。界面为 Apple 风格设计系统（毛玻璃顶栏、点阵画布、可折叠侧栏、导出/更多菜单）。

## 快速开始

```bash
# 打开应用（依赖已 vendored，可离线使用）
open index.html

# 或使用 CLI 一键加载导图（支持 JSON / XMind）
./mindmap <你的导图.json 或 .xmind>
```

无需安装、无需注册、无需后端。第三方库位于 `vendor/`。

## 功能

- **多导图管理** — 创建、切换、复制（Duplicate）、置顶（Pin）、重命名、自定义确认删除；支持按最近编辑 / 创建时间 / 名称排序与列表搜索
- **全量备份与恢复** — 一键导出全部导图为单个 JSON 备份；恢复时自动去重合并，避免清缓存丢数据
- **XMind 打开与导入（`.xmind`）** — 内置零依赖 ZIP 解析器，兼容新版 XMind（ZEN / 2020+ `content.json`）与老版 XMind 8（`content.xml`）；支持多画布勾选导入，保留笔记、链接、标签、图标标记、折叠态、自由主题、关系连线与概要
- **智能导入** — 多种 JSON 格式自动识别（AI 友好）
- **Markdown / 大纲导入** — 粘贴 `#` 标题、缩进或 `-` 列表；支持 `.md` 文件与拖拽导入
- **多格式导出** — PNG / SVG / Markdown / JSON（文件名取导图名；优先 Mind Elixir 原生导出）
- **画布效率增强** — 顶栏撤销/重做按钮、底栏一键适应画布与实时缩放比例（点击重置 100%）、节点笔记角标
- **复制回灌 AI** — 选中节点「复制 MD / 复制 JSON」
- **节点搜索** — `Ctrl/Cmd+F` 在当前导图内搜索定位并自动展开折叠分支
- **分享链接** — LZ-String 压缩写入 URL hash
- **链接预览** — 右侧面板 iframe（协议安全校验 + 防抖 + 沙箱 + 外链快捷跳转）
- **节点笔记** — 支持编辑与 Markdown 实时预览切换，自动保存
- **PWA 离线安装** — 内置 `manifest.json` 与 Service Worker，支持手机/桌面端作为独立应用离线使用
- **主题 / 语言** — 浅色/深色；中英文切换不刷新页面
- **自动保存** — 500ms 防抖；关闭标签 / 切后台强制落盘
- **CLI** — `./mindmap xxx.json` / `./mindmap xxx.xmind`；相同内容去重；端口自动探测
- **桌面端** — Tauri 2（macOS / Windows）

## CLI 用法

```bash
./mindmap path/to/map.json
./mindmap path/to/map.xmind
./mindmap   # 仅打开应用
```

默认 `localhost:8765`，占用时自动递增；CLI 解析实际端口再打开浏览器。

```bash
export PATH="$PATH:/path/to/mindmap"
```

## 与 AI 配合

> "帮我把 Python 学习路线整理成思维导图，保存 json 并打开"

或让 AI 输出 Markdown 大纲，在应用内「粘贴大纲」导入。

**JSON 形态（自动识别）：**
- `{ nodeData: { topic, children } }`
- `{ name/topic/title, children }`
- `{ nodes: [...] }` / `{ root }` / `{ data }` / `{ mindmap|map }`
- `[{...}, ...]`

**Markdown 示例：**
```markdown
# Python 学习路线
## 基础
- 变量与类型
- 控制流
## 进阶
- 装饰器
- 异步
```

选中子树 → **复制 MD / 复制 JSON** → 粘贴回 AI 继续讨论。

## 快捷键

| 快捷键 | 功能 |
|--------|------|
| Tab | 添加子节点 |
| Enter | 添加兄弟节点 |
| Ctrl+Enter | 添加父节点 |
| F2 / 双击 | 编辑节点 |
| Delete / Backspace | 删除节点 |
| Ctrl+Z / Ctrl+Y | 撤销 / 重做 |
| Ctrl+S | 保存 |
| Ctrl/Cmd+F | 搜索节点 |
| F1 | 居中画布 |
| 滚轮 / Ctrl+± | 缩放 |
| 拖拽空白区 / Space+拖拽 | 平移画布 |
| 拖入 .json / .md | 导入文件或恢复备份 |

## 技术栈

- Mind Elixir v5.11.2、html2canvas、lz-string（`vendor/`）
- localStorage 持久化
- Python 标准库 CLI 服务
- Tauri 2 可选桌面壳
- 零前端构建

## 项目结构

```
.
├── index.html          # HTML 入口与 PWA 元信息
├── styles.css          # Apple 风格样式与 Mind Elixir 适配
├── i18n.js             # 中英文国际化
├── app.js              # 核心解析逻辑 (MindMapCore) 与应用主控 (App)
├── manifest.json       # PWA 应用清单
├── sw.js               # PWA 离线缓存 Service Worker
├── icon.svg / icon-192.png / icon-512.png
├── tests/core.test.js  # 核心逻辑单元测试 (npm test)
├── vendor/             # 离线第三方依赖
├── server.py           # 本地多线程 HTTP 服务
├── mindmap             # CLI 启动脚本
├── scripts/vendor-deps.js
├── src-tauri/          # Tauri 2 桌面端外壳
├── CLAUDE.md
└── README.md
```

## 测试

```bash
npm test
```

## 桌面端

```bash
npm install
npm run dev                  # 启动跨平台本地开发服务 + Tauri 窗口
npm run build:mac            # 构建当前架构 macOS (.dmg)
npm run build:mac:universal  # 构建 macOS 通用版 (Apple Silicon + Intel .dmg)
npm run build:win            # 构建 Windows 安装包 (.msi + .exe)
```

- 打包前会自动执行 `npm run prepare:frontend` 将网页与 `vendor/` 资源复制到 `dist-frontend/`。
- 推送 `v*` 标签或在 GitHub Actions 手动运行 **构建桌面应用 (macOS & Windows)**，即可自动产出 macOS Universal `.dmg` 与 Windows `.msi` / `.exe` 安装包。

## 许可

MIT
