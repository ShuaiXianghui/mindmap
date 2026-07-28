# 🧠 思维导图

一个极简、本地优先的单页思维导图应用。基于 [Mind Elixir](https://mind-elixir.com/) v5 构建，纯前端，数据存储在浏览器本地。可选 Tauri 桌面端。界面为 Apple 风格设计系统（毛玻璃顶栏、点阵画布、可折叠侧栏、导出/更多菜单）。

## 快速开始

```bash
# 打开应用（依赖已 vendored，可离线使用）
open index.html

# 或使用 CLI 一键加载导图
./mindmap <你的导图.json>
```

无需安装、无需注册、无需后端。第三方库位于 `vendor/`。

## 功能

- **多导图管理** — 创建、切换、删除（需确认）、重命名；列表搜索与最近编辑时间
- **智能导入** — 多种 JSON 格式自动识别（AI 友好）
- **Markdown / 大纲导入** — 粘贴 `#` 标题、缩进或 `-` 列表；支持 `.md` 文件与拖拽导入
- **导出** — JSON / PNG（文件名取导图名；优先 Mind Elixir 原生 PNG）
- **复制回灌 AI** — 选中节点「复制 MD / 复制 JSON」
- **节点搜索** — `Ctrl/Cmd+F` 在当前导图内搜索并定位
- **分享链接** — LZ-String 压缩写入 URL hash
- **链接预览** — 右侧面板 iframe（防抖 + 沙箱）
- **节点笔记** — 纯文本笔记，自动保存
- **主题 / 语言** — 浅色/深色；中英文切换不刷新页面
- **自动保存** — 500ms 防抖；关闭标签 / 切后台强制落盘
- **CLI** — `./mindmap xxx.json`；相同内容去重；端口自动探测
- **桌面端** — Tauri 2（macOS / Windows）

## CLI 用法

```bash
./mindmap path/to/map.json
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
| Space | 编辑节点 |
| Delete / Backspace | 删除节点 |
| Ctrl+Z / Ctrl+Y | 撤销 / 重做 |
| Ctrl+S | 保存 |
| Ctrl/Cmd+F | 搜索节点 |
| 滚轮 | 缩放 |
| 拖拽空白区 | 平移画布 |
| 拖入 .json / .md | 导入文件 |

## 技术栈

- Mind Elixir v5.11.2、html2canvas、lz-string（`vendor/`）
- localStorage 持久化
- Python 标准库 CLI 服务
- Tauri 2 可选桌面壳
- 零前端构建

## 项目结构

```
.
├── index.html
├── vendor/
├── server.py
├── mindmap
├── scripts/vendor-deps.js
├── src-tauri/
├── CLAUDE.md
└── README.md
```

## 桌面端

```bash
npm install
npm run dev
npm run build:mac
npm run build:win
```

## 许可

MIT
