# 遥感智能系统开发底座

基于 nanobot 的 Python 智能体框架，已完成首轮通用功能剪枝。当前提供智能体运行、模型接入、会话与记忆、文件和命令工具、MCP、WebUI 及 CLI/TUI；尚未实现遥感数据处理、影像解译或地图展示。

## 安装与启动

需要 Python 3.11 或更新版本。在项目根目录执行：

```bash
python -m pip install -e .
nanobot --home D:/file/codes/nanobot-data onboard
nanobot --home D:/file/codes/nanobot-data webui
```

在生成的配置文件中填写模型服务地址、模型名称和凭据。凭据可使用 `${VAR}` 引用环境变量，避免写入源码。

本机 `agent` 环境通过 `NANOBOT_HOME=D:/file/codes/nanobot-data` 保存运行数据；重新激活环境后，直接运行 `nanobot webui` 也会使用此目录。`--home` 可为单次启动指定其他实例目录。

## 目录

| 路径 | 用途 |
| --- | --- |
| `nanobot/agent/` | 智能体执行与工具 |
| `nanobot/gateway/` | 共享后端运行服务 |
| `nanobot/session/` | 会话状态与持久化 |
| `nanobot/security/` | 权限与执行安全 |
| `nanobot/providers/` | 模型接入 |
| `nanobot/channels/websocket/` | WebUI 和客户端通信 |
| `webui/` | 浏览器界面 |
| `tui/` | 终端界面 |
| `tests/` | 核心功能测试 |

## 剪枝范围

已删除 18 个第三方聊天平台渠道、GitHub/天气/tmux/ClawHub/摘要/图像生成等 6 个内置技能、前端组件演示与浏览器演示测试、宣传图片、上游 GitHub 工作流及 Render 托管配置。保留 WebSocket 渠道和通用插件接口。删除的是内置图像生成技能，底层图像工具尚保留。

上游产品文档和重复的内置文档技能已移除。Docker 部署、上游 GitHub 工作流辅助脚本、发布与签名审批、独立安装器、发布包验收及其专用测试已移除；当前以源码安装和本地开发为主。Python 安装配置、WebUI/TUI 构建、通用插件接口和核心测试继续保留。运行时的版本检查与更新模块尚保留，未在本轮拆除。遥感需求、架构及数据规范待设计后编写。执行和权限策略由 Python 后端统一管理。

## 开发与验证

前端开发需要 Node.js/npm 或 Bun。在 `webui/` 中安装依赖，然后在项目根目录启动开发入口：

```bash
cd webui
npm ci
cd ..
nanobot --home D:/file/codes/nanobot-data webui --dev
```

在 `webui/` 中执行 `npm run build` 构建浏览器资源，执行 `npm run typecheck` 和 `npm test` 检查前端。在项目根目录执行 `python -m scripts.check_import_boundaries` 检查 Python 模块边界；安装开发依赖后可执行 `python -m pytest`。开发约束见 [AGENTS.md](AGENTS.md)，安全约束见 [SECURITY.md](SECURITY.md)。

## 来源与许可

本项目基于 [nanobot](https://github.com/HKUDS/nanobot) 修改，保留原作者与贡献者的 MIT 许可。详见 [LICENSE](LICENSE) 和 [第三方声明](THIRD_PARTY_NOTICES.md)。
