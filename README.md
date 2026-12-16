# OrbitDesk · 星地协同遥感工作台

OrbitDesk 是一款本地运行的遥感工作台。你可以用自然语言查找影像、调用视觉模型，再回到原图逐个核对候选目标。智能体和图形界面共用同一套影像目录、卫星资源与任务审核服务。

![OrbitDesk 演示库中的三维轨道视图、卫星详情与任务动态](Preview.jpg)

[快速启动](#启动) · [智能体配置](agent/README.md) · [目标检测](#本地目标检测) · [接口示例](agent_client.py)

## 从一个问题开始

> 找一张 2025 年 1 月覆盖上海黄浦江的低云量影像，先做 4 倍超分，再检测船舶，给我看候选目标的位置。

在已导入相关影像、配置智能体和模型的工作库中，可以这样完成一次分析。

1. **选择影像**。智能体查询 SQLite 目录，按时间、区域和云量筛选。也可以在数据页按来源、模态或卫星平台切换分组。
2. **运行模型**。IRR-DiffSR 分块生成 4 倍 RGB 影像，YOLO26s-OBB 在重叠窗口中检测并去重，将旋转框映射回原图坐标。
3. **复核目标**。点击回复下方的「查看超分检测详情」，切换原图和增强图，按类别筛选、放大定位，或关闭标注查看地物细节。

超分可能生成原图中无法验证的纹理。检测框代表候选目标，需要结合原始观测复核。当前对话中的详情沿用本次推理结果，刷新后不保留检测历史。

## 智能体如何执行任务

展开回复中的「执行过程」，可以查看工具名称、检索条件、返回数量和耗时。下图以武汉影像检索为例。

![智能体查询武汉影像的执行过程](agent/activity-preview.jpg)

## 系统范围

| 模块 | 当前能力 |
| --- | --- |
| 影像目录 | SQLite 空间检索、时间筛选、元数据与全尺寸大图 |
| 视觉分析 | 15 类旋转框检测、4 倍超分、GPU 优先与 CPU 回退 |
| 遥感智能体 | 基于 nanobot 的工具调用、执行记录、结果查看和任务提案 |
| 卫星与任务 | 三维轨道推演、资源管理、时段冲突检查与人工审核 |

目前实现地面工作流。星上模块只预留接口，轨道推演用于演示，无法向真实卫星发送指令。

## 启动

先安装 Node.js 22.13 或更高版本，在仓库根目录运行以下命令。

```sh
node server.js
```

打开 [本地工作台](http://127.0.0.1:8787)，选择「演示库」即可体验资源管理、轨道推演与任务审核。基础服务使用 Node.js 内置模块，无需模型密钥。工作库初始为空。

| 可选功能 | 准备工作 |
| --- | --- |
| 智能体 | 用 Python 3.11+ 在独立环境执行 `python -m pip install -e ./nanobot-main`，用 `ORBIT_PYTHON` 指向该环境的解释器。云端对话需配置 `ORBIT_MODEL_KEY`。 |
| 视觉分析 | 用 `ORBIT_VISION_PYTHON` 指向安装了 PyTorch、torchvision、Ultralytics、NumPy、Pillow、OpenCV、tifffile、rasterio 和 einops 的解释器。将匹配的权重放入 `vision/weights/` 后执行 `node vision/index.js`。 |
| 数据接入 | 在工作库导入自己的影像元数据并关联本地文件。仓库保留数据准备脚本，原始影像、下载清单及本地数据库需自行准备。 |

仓库仅包含源码、演示素材、测试及必要的第三方组件。请勿提交本地密钥、会话记录、影像或权重。

### Windows 使用说明

在 Windows 双击 start.cmd。也可在项目目录运行 `node server.js`，浏览器打开 http://127.0.0.1:8787 。需要 Node.js 22.13 或更高版本，资源管理功能可离线使用。源码仓库不含本地运行环境，云模型对话需联网。关闭自己启动的终端或按 Ctrl+C 停止。若端口被占用，在 PowerShell 设置 `$env:PORT=8790` 后启动。Win 环境的示例客户端使用 Python 3.9 或更新版本。

右上角选择 **演示库** 或 **工作库**。首次启动自动创建示例库，工作库为空。示例任务、采集信息、轨道、状态、模型地址均为虚构。时间显示为 UTC+8。画面为离线示意，不能用于实际飞行控制。

## 人工工作流

1. 影像管理。登记数据 URI、位置、采集日、分辨率、模态、波段、云量等。支持附加一张 1 MB 内的 PNG、JPEG 或 WebP 浏览图。中心点可定位，具有闭合覆盖多边形的影像支持按经纬度查询。大幅 GeoTIFF、原始条带留在原存储。
2. 模型管理。登记版本、输入模态、波段顺序、推理框架、输出格式和权重路径或服务 URL。状态表示人工启停，不代表已检查服务健康。影像或模型详情可直接发起关联任务。
3. 卫星管理。登记载荷、分辨率、维护状态与轨道。TLE 两行各 69 字符，校验编号及校验和。采用 satellite.js SGP4 推算，请及时更新根数。简化圆轨道模式输入历元、经纬度、高度和倾角，假设向北过境、球形地球和匀速自转。经度东正，纬度北正。
4. 轨道态势。拖动旋转、滚轮缩放、点击标签或右侧选择器切换卫星。虚线是过去半圈，实线是未来半圈。仅展示可见半球，背面的卫星可从列表定位。可开关网格、切换单星、跟随或在前后 90 分钟内推演。超过 24 颗卫星时只绘制选中目标的完整轨迹。滑块不会更改任务时间。
5. 任务中心。支持观测调度、视觉分析两类记录。选择执行资源、区域、时段、优先级。待审核任务可以批准或拒绝。已计划、进行中的观测按同星时段检测冲突。任务引用资源时禁止直接删除资源。模态需完全匹配或模型为“通用”。只有时间冲突及资源状态检查，未实现过境覆盖、光照、气象和姿态约束求解。任务状态由人工维护，登记任务不自动执行推理或星上指令。

## 接入已有资源

导出资源可得到当前库的完整 JSON 模板（不含访问令牌和日志）。导入时追加，失败则整批不写入。导入文件上限 24 MB。资源 ID 可选，使用 1 到 60 个英文、数字、横杠或下划线，关联任务使用相应 ID。可以只给出部分数组。以下是格式示例，路径需替换为实际地址。

```json
{
 "images":[{"id":"SCENE-1","name":"长江光学影像","sensor":"多光谱","bands":"R,G,B,NIR","date":"2026-12-08","resolution":2,"cloud":6,"lon":114.3,"lat":30.5,"uri":"file:///D:/rs/scene.tif"}],
 "models":[{"id":"WATER-1","name":"水体分割","kind":"语义分割","version":"1.0","sensor":"多光谱","status":"启用","runtime":"PyTorch","bands":"R,G,B,NIR","uri":"file:///D:/models/water.pth"}]
}
```

另支持带有四值 bbox、properties.datetime、gsd、eo:cloud_cover 和 assets 的 STAC Item / FeatureCollection 子集。取矩形中心和第一个 data 资产地址，缺失字段会拒绝整批导入。批量 TLE 文本支持两行格式或前置名称的三行格式，同一批次填写统一载荷与分辨率。已有卫星更新轨道请编辑该卫星。

## 内嵌 Agent 助手

启动工作台后，进入地面系统 → Agent 助手。可输入 /影像 武汉 进行本地查询。会话与记忆按库分别保存于 agent/data。模型配置与备份方式见 [助手说明](agent/README.md)。

## 外部 Agent 接入

Python 客户端 `agent_client.py` 仅依赖标准库。运行 `python agent_client.py` 只读演示库。运行 `python agent_client.py --propose` 会写入一条待审核的演示任务。另一个项目可引入 OrbitDesk 类，通过环境变量 ORBIT_TOKEN 传入界面中复制的令牌。避免把令牌写入源码或提交到版本库。

```python
from agent_client import OrbitDesk
client = OrbitDesk("work")
scenes = client.request("images", maxCloud=15, sensor="多光谱")
models = client.request("models", status="启用")
approved = client.request("tasks", status="已计划")
```

请求根路径为 /api/v1/work/ 或 /api/v1/demo/。使用 Authorization: Bearer TOKEN，请求体为 application/json。所有任务提案默认待审核，即使调用者指定其他状态也会覆盖。浏览器每 6 秒检查一次版本，编辑时不覆盖本地内容。如果保存时版本落后，先保留输入，再刷新重试。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | images, models, satellites, tasks | 列表。可按 q、sensor、status、kind、satellite、model、image 过滤。影像可加 from、to、maxCloud |
| GET | 对应集合/{id} | 详情。影像预览仅在单条详情返回 |
| GET | satellites/{id}/position 或 track | at 可选 ISO 8601 时间，轨迹含 121 个时刻，角度为度，高度 km，速度 km/s，周期 min |
| POST | tasks | 见 agent_client.py 中的 propose。开始和结束使用带时区时间，201 表示提案已登记 |
| GET | logs | 最近 300 次维护记录 |
| GET | onboard/capabilities | enabled 为 false |
| POST | onboard/simulations、telemetry、reports | 预留，返回 501 |

## 部署边界

仅监听 127.0.0.1，面向单用户、受信任本机。界面与 Agent 共用服务，UI 标识用于区分调用入口，不是对本机进程的强鉴权。不要将本服务端口转发至公网或多用户网络。未提供远程登录、多租户权限或隔离不受信任程序的能力。数据 URI 和备注不要包含口令。接入外部系统前请配置独立身份管理和受控网关。

资源数据库位于 data/resources.sqlite。首次启动从旧版 demo.json、work.json 初始化，此后旧 JSON 仅作快照。停服后完整备份 data 目录及对应影像文件，另行备份 agent/data。首次导入上海数据时运行 node datasets/import-shanghai.js，核验 92 个 GeoTIFF 后按批次提交，保留旧虹桥编号。仅在原始数据部署时执行。不要用旧版服务同时写入。测试命令 node --test 使用独立临时库。

## 影像检索

支持 province、city、sensor、origin、platform、dataset、grid、series 交叉筛选。origin 为来源类型，platform 为实际成像平台。省市为标注属性，缺少可靠城市信息时留空。group 任选上述维度，搭配 limit（1–100）和 offset 获取分页及全量分组 n、采集日期数 dates。无 limit 时沿用数组响应。from、to 均含当天，日期按 UTC。maxCloud 为整景云量上限，maxChipCloud 为裁片云量上限，缺失相应云量的记录不参与该筛选。

经纬度参数 lon、lat 必须同时给出，按 WGS84 闭合外环查询覆盖该点的影像（含边界），仅记录中心点的影像不参加。例子为 images?city=上海&lon=121.336&lat=31.197&group=platform&limit=15 。可用 Python 客户端 search_images(city="上海", origin="外部开放", group="platform")。影像文件保存在原位置，库中保存 URI、预览及元数据。

## 文件和素材

- server.js 提供本地 HTTP、资源校验和日志。seed.js 提供演示资源。
- public/app.js、forms.js、style.css 为界面，globe.js 为离线球面投影，orbit.js 为前后端共享的轨道计算。
- 影像示例取自本项目演示文稿。地球表面、云层与灯光纹理取自 three.js examples/textures/planets 的 earth_atmos_2048.jpg、earth_clouds_1024.png、earth_lights_2048.png。公开分发时请复核原始素材的授权。
- satellite.js 5.0.0 与 Lucide 图标许可见 public/assets 目录。


## 本地目标检测

运行 start-vision.cmd，进入工作库的视觉模型页，点击检测。选择 Shanghai2025 影像并设置置信度阈值。影像详情也可直接运行。检测不会提交任务，检测结果仅本次返回，不写入数据库。优先使用 PyTorch CUDA，CUDA 不可用或出现显存不足等 CUDA 错误时回退 CPU。每次调用加载模型，完成后退出。可在启动服务前设置 ORBIT_VISION_DEVICE=cpu 强制使用 CPU。设置 ORBIT_VISION_DEVICE=cuda 可要求必须使用 GPU。请求串行运行，忙时需稍后重试。

- yolo26s-obb 使用 DOTA-v1.0 旋转框，对上海 10 米影像只能作探索性测试。权重来自 https://huggingface.co/Ultralytics/YOLO26 。
- Python 默认 envs/vision/python.exe，可用 ORBIT_VISION_PYTHON 覆盖。依赖 torch、torchvision、numpy、tifffile、opencv、ultralytics 8.4.239。当前使用 torch 2.10.0+cu128 和 torchvision 0.25.0+cu128。权重位于 vision/weights，每次加载前校验 SHA-256。新工作库在安装权重后运行 node vision/index.js 注册。
- POST /api/v1/work/detect/{model}/{image}?confidence=0.4 使用现有认证。Agent 调用 orbit_detect，参数为 model、image 和可选 confidence。返回类别总数与最多 30 条候选的原图像素四边形，原点为左上角。UI 另含全量框及预览。

## Windows x64 迁移（已有完整本地部署）

1. 关闭服务后完整复制 OrbitDesk 目录到可信设备，建议使用较短的路径，如 D:\OrbitDesk。务必包含 envs、nanobot-main、vision/weights、data、datasets 及 agent。只复制 Git 跟踪的文件会遗漏环境和数据。旧版 ZIP 未同步。
2. 双击 start.cmd。默认使用 envs/node.exe 和两个子目录下的 python.exe，无需激活 Conda。若之前设置了 ORBIT_PYTHON 或 ORBIT_VISION_PYTHON，应清除失效的覆盖路径。安装适配 CUDA 12.8 的 NVIDIA 驱动可使用 GPU。若出现 DLL 缺失，检查 Microsoft Visual C++ 2015–2022 x64 运行库。
3. 云端对话需要网络和模型密钥。如果本机使用 agent/data/credentials.json，复制目录时会同时复制密钥。环境变量 ORBIT_MODEL_KEY 优先。agent/data 可能包含私人会话、工具配置和凭据，data/agent.key 也是敏感文件，勿公开分发。
4. 在视觉模型页运行检测查看实际设备。目录查询和检测时按 datasets 下相对路径解析旧库影像，数据库原始 URI 不会改写。项目目录之外的文件需要另外迁移。
5. 复制的环境用于运行应用，部分 Conda 元数据和 Scripts 启动器可能保留原安装路径。维护依赖时使用对应目录下的 python.exe -I -m pip，不直接调用 pip.exe。
## IRR-DiffSR ×4

工作库 → 视觉模型 → IRR-DiffSR，或在光学影像详情点击“4× 超分”。可预览和下载 RGB GeoTIFF。检测对话框可选“先用 IRR-DiffSR 4× 超分”。ChinaEO 光学影像的检测入口需要超分，上海 Sentinel-2 可直接检测。SAR 和已有高分辨率航拍不适用。

- Agent 单独增强使用 orbit_superresolve(image)。检测使用 orbit_detect(image, model, confidence, superResolution=true)，无需事先单独运行超分。检测坐标始终采用原图像素。两种入口复用 results/irr-diffsr-x4 下按原图 SHA-256 命名的结果。替换权重或改变预处理后应更换缓存目录版本。
- 模型由原项目 Stage2_IRR_DiffSR_arch.py、common.py 与 ldm/ddpm.py 推理部分移植，参数见 vision/irr/__init__.py。依赖项目 vision 环境和 einops 0.8.1。权重为 IRR-DiffSR-S2-net_g_latest.pth 的完整副本，加载 params_ema。推理不使用 S1 和判别器。
- 输入为原始四波段 TIFF 的 RGB 部分。Sentinel-2 显示值除以 2500，Landsat L2 先按比例和偏移转换后除以 0.25，裁到 [0,1]。分块核心 256×256，每侧最多扩 16 像素，反射补齐到 8 的倍数，移除外边缘后按 4 倍位置写入，保留坐标系、范围和有效区掩膜。输出仅用于显示和辅助分析，不能代替实测细节、定量光谱或原始 NIR。
- 超分后通用检测用 1024 像素窗口，相邻窗口至少重叠 1/8。按类别全图去重，框坐标除以 4。建议复核原图。

## 影像大图与本次检测

在工作库点击影像卡片上的大图入口，或通过影像详情查看。查看器读取本地栅格，按原始像素尺寸生成 RGB 显示图，支持原图和已生成的超分图切换。显示图采用 JPEG 编码，不用于定量分析。滚轮缩放、拖动平移、双击复位。人工检测后可按类别筛选或点击编号定位，关闭检测对话框后清空结果。直接查看大图不会运行检测。

在智能体对话中，目标检测、超分后检测和独立超分成功后，回复下方会按影像显示详情入口。点击可直接打开本次完整标注或超分大图，关闭后回到对话。模型收到的框最多为 30 个，界面接收完整结果。入口只在当前页面的当前对话中有效，刷新或切换会话会清除，不保存检测历史。
