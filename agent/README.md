# OrbitDesk 内嵌助手

在 OrbitDesk 根目录双击 start.cmd 或运行 `node server.js`。进入地面系统的 Agent 助手。默认地址为 http://127.0.0.1:8787/#agent ，该链接直接进入工作库。右上角可切换演示库。任务审核在任务中心完成。

## 启动与模型

- server.js 自动创建两个隔离的 worker.py 进程，分别运行工作库和演示库的 nanobot。bridge.js 通过标准输入输出和 Python 通信。关闭服务后，子进程收到管道关闭信号退出。无需运行 nanobot webui 或 gateway。
- 默认使用项目内 envs/agent/python.exe 和 nanobot-main。可用 ORBIT_PYTHON 指定其他已安装全部依赖的 Python 3.11+ 环境。
- 共用的 agent/data/provider.json 保存 provider、model、apiBase 等服务配置。模型密钥优先读取环境变量 ORBIT_MODEL_KEY。未设置时仅对官方 DeepSeek 地址读取 agent/data/credentials.json 的 deepseek.apiKey。该文件为明文，已由 .gitignore 排除，请勿公开分享。改完配置需重启服务。各库的 config.json 自动生成，不宜直接修改。
- 界面“引擎就绪”表示本地引擎就绪。自然语言对话依赖配置的模型、密钥和网络。云端模型可能收到当前请求、历史上下文、长期记忆和工具返回的元数据。不要填写敏感内容。本地指令本轮不调用模型，随后在同一会话调用云模型时，本地查询记录也可能进入上下文。

## 使用与权限

- 输入 `/影像 武汉`、`/模型`、`/卫星` 或 `/任务` 可直接检索，最多显示前 15 条。自然语言工具支持分页。
- 可询问“比较武汉 2025 年 4 月两期光学影像的整景云量，注明影像编号和时间”。orbit_catalog 只查询当前库的目录记录，不读取遥感文件像素。
- orbit_catalog 查询资源，orbit_position 推算卫星位置，orbit_propose 提交待审核任务，orbit_remember 记录偏好。观测任务需有卫星，视觉分析需有影像和模型。没有真实下发或自动审批功能。工作库可通过 orbit_detect 单独执行本地检测。停止生成不会回滚已经登记的提案。
- 保留原外部 Agent 接口。本机聊天及记忆接口不向外部 Agent 令牌开放。不要将端口暴露到公网。

## 本地文件

默认根目录为 agent/data，可通过 ORBIT_AGENT_DATA 更改。work 与 demo 各自保存以下内容。

| 相对目录 | 内容 |
| --- | --- |
| sessions/ | nanobot SQLite 会话和消息 |
| workspace/memory/ | 长期记忆，界面可编辑，删除单次会话不会清空长期记忆 |
| workspace/AGENTS.md | 当前库的助手指令，首次由 agent/instructions.md 初始化 |
| workspace/files/ | 预留文件目录，未开放任意磁盘读写 |
| cache/、logs/ | 缓存和日志目录 |

备份前先停止服务，再整体复制 agent/data 和 OrbitDesk 根目录的 data。后者保存资源目录和本机 API 令牌。影像原文件需单独备份。不需要复制旧 WebUI 的个人会话。

## 测试

在 OrbitDesk 根目录执行 `node --test test/agent.test.js test/resources.test.js`。测试使用临时数据库、本地模拟模型和实际 nanobot 引擎，无需真实 API 密钥。

## 消息重试

失败回复可重新发送，成功回复可重新生成。两者都在当前会话追加一轮只读请求，禁止写入任务和长期记忆。编辑后手动发送是新请求，可按正常权限创建待审核任务。错误分类记录在各库 logs/errors.log。

有模型时直接用自然语言提问，示例填入输入框后确认发送。影像检索支持 maxResolution（米，含上限）、maxCloud（百分比，含上限）或 cloudBelow（严格低于），两种云量条件互斥。未指定日期时查全部日期。自定义工作区提示词如有冲突请同步更新。云量比较由模型根据检索结果完成，需要配置模型。仅检索当前库，点击演示库的对比示例会先提示切换工作库。

临时预览进程的外网连接有时效。日常使用请直接双击 start.cmd，启动器会在没有任务运行时关闭临时预览并使用桌面环境启动服务。

## 原生工具与 MCP

在 Agent 助手页点击“工具”查看当前库实际加载的原生、遥感和 MCP 工具。工具注册由 worker.py 的 setup 管理，nanobot 先加载内置工具，OrbitDesk 随后追加四个业务工具。文件搜索使用 rg 或 find_files 与 grep，由 nanobot 按环境选择。网络搜索默认使用 DuckDuckGo，实际结果取决于网络连接。子智能体可使用工作区文件与网络工具，不能代替用户审批命令。

首次运行会在 agent/data/work/tools.json 和 agent/data/demo/tools.json 生成独立配置。可分别修改 exec.enable、web.enable、web.search 和 mcpServers，停止原服务后运行 start.cmd 生效。配置文件使用 nanobot 字段名，密钥建议使用环境变量占位。MCP 默认无服务，仅添加可信服务。stdio 服务本身会在模型对话建立连接时启动，具体工具调用另行确认。MCP 连接成功后，工具清单会在该轮结束时更新。

Shell 的 exec、exec_session 和 MCP 调用需要逐次确认，超时、关闭或拒绝都不会执行。Windows 的工作区限制是应用层检查，无法隔离操作系统进程。仅允许信任的命令，注意命令结果可能进入模型上下文。文件工具在当前库 workspace 内可以直接读写。只读重试额外限制工具清单并在后端检查执行权限。当前未接入跨会话发信、后台目标调度、CLI 应用安装和自配置工具。

## 执行过程

执行时自动显示进度，完成后点击回答下方的执行过程可回看。按模型调用轮次分组，同轮请求可能并行。目录查询展示筛选条件、返回区间和最多三条元数据样例，区分无匹配、空页和调用失败。文件操作显示工作区相对路径与结果摘要。旧记录尽量从同一轮保存的工具消息补充，缺失时保留原有信息。工具耗时包含等待人工确认的时间，各步骤可能并行。记录按库保存在 activity 目录，删除会话时同时删除对应记录。时间线不记录内部推理、完整命令或原始文件内容。

影像由 orbit_catalog 通过本地 API 读取 SQLite。通过 province、city、origin、platform、sensor、dataset、grid、series 筛选或用 group 汇总，lon、lat 精确查询覆盖点。来源类型与卫星平台独立。返回每页 15 幅，汇总数字涵盖全部匹配结果。
