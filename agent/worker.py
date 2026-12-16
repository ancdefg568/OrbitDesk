"""One stdio worker per OrbitDesk library; no second web server."""
import asyncio
import os
import json
import re
import sys
import uuid
from datetime import datetime
from settings import prepare, HOME, WS, SPACE
import activity

wire = sys.stdout
sys.stdout = sys.stderr
from loguru import logger
logger.remove()
from nanobot.nanobot import Nanobot
from nanobot.config.loader import load_config, resolve_config_env_vars
from nanobot.agent.loop import AgentLoop
from nanobot.agent.tools.base import Tool, ToolResult
from nanobot.agent.tools.registry import ToolRegistry
from nanobot.agent.tools.mcp import MCPProvider
from contextvars import ContextVar

def emit(**event):
    trace=activity.active.get()
    if trace and event.get("req")==trace.msg["req"] and not event.get("event"):
        trace.finish(event)
    wire.write(json.dumps(event, ensure_ascii=False, allow_nan=False) + "\n")
    wire.flush()

waiting = {}
turn = None
read_only = False

def diagnose(detail):
    raw = str(detail).lower()
    for terms, reason in [
        (("401","authentication","invalid api key"), "模型认证失败，请核对 API 密钥。"),
        (("402","insufficient balance"), "模型账户余额不足。"),
        (("429","rate limit"), "模型请求过于频繁，请稍后重新发送。"),
        (("timeout","timed out","超时"), "模型服务响应超时，请稍后重新发送。"),
        (("connection","proxy","network","ssl","connecterror"), "连接模型服务失败，请检查网络及代理后重新发送。"),
        (("403","forbidden"),"模型服务拒绝访问，请检查账号权限。"),
        (("400","invalid_request","invalid parameter","unsupported"),"模型服务拒绝了请求参数，请检查模型与工具配置。"),
        (("500","502","503","504","unavailable"),"模型服务暂时不可用，请稍后重新发送。"),
    ]:
        if any(t in raw for t in terms):return reason
    return "模型未能完成请求，请重新发送或改用本地查询。"

def report(req,detail):
    reason=diagnose(detail)
    if os.getenv("ORBIT_PREVIEW")=="1" and ("连接" in reason or "超时" in reason):
        reason+=" 当前为临时预览，请在 OrbitDesk 文件夹双击 start.cmd 启动桌面服务后重试。"
    try:
        with (HOME/"logs"/"errors.log").open("a",encoding="utf8") as f:
            print(datetime.now().isoformat(), req, reason, file=f)
    except OSError:pass
    emit(req=req,error=reason)

current_req = ContextVar("orbit_request",default=None)
READ_TOOLS = {"orbit_superresolve","orbit_detect","orbit_position","orbit_catalog","read_file","list_dir","find_files","grep","rg",
              "web_fetch","web_search","read_session","search_sessions","list_exec_sessions"}

class ConfirmCall:
    def __init__(self, tool):
        self.tool=tool

    def __getattr__(self,name):
        return getattr(self.tool,name)

    async def execute(self,**params):
        req=current_req.get()
        if not req:return ToolResult.error("缺少交互式会话，无法确认。")
        trace=activity.active.get()
        approval=trace.add("approval",self.tool.name,state="running") if trace else None
        ticket=uuid.uuid4().hex
        fut=waiting[ticket]=asyncio.get_running_loop().create_future()
        try:
            emit(req=req,event="approval",ticket=ticket,name=self.tool.name,args=params)
            result=await asyncio.wait_for(fut,75)
            if approval:
                ok=result.get("approved") is True
                approval.update(state="ok" if ok else "failed",result="已允许" if ok else "已拒绝")
            if result.get("approved") is not True:
                return ToolResult.error("用户拒绝执行，请停止该操作。")
        except asyncio.TimeoutError:
            if approval:approval.update(state="failed",result="等待超时")
            return ToolResult.error("等待用户确认超时，未执行。")
        finally:
            if approval:approval["ms"]=trace.elapsed()-approval["at"]
            waiting.pop(ticket,None)
        return await self.tool.execute(**params)

class OrbitRegistry(ToolRegistry):
    def get_definitions(self):
        defs=super().get_definitions()
        return [d for d in defs if self._schema_name(d) in READ_TOOLS] if read_only else defs

    def prepare_call(self,name,params):
        trace=activity.active.get()
        if read_only and name not in READ_TOOLS:
            if trace:trace.add(name,result="只读重试已拦截",state="failed",kind="tool")
            return None,params,ToolResult.error("只读重试不允许执行该工具。")
        tool,params,error=super().prepare_call(name,params)
        if tool and not error and (name in {"exec","exec_session"} or name.startswith("mcp_")):
            tool=ConfirmCall(tool)
        if trace:
            if error:trace.add(name,result="工具或参数校验失败",state="failed",kind="tool")
            elif tool:tool=activity.Observed(tool,trace)
        return tool,params,error

registry = OrbitRegistry()
prefix = "orbit:"
def string(note):
    return {"type":"string","description":note}

class OrbitTool(Tool):
    def __init__(self, name, description, fields, required=()):
        self._name, self._desc = name,description
        self._schema = {"type":"object","properties":fields,"required":list(required),"additionalProperties":False}

    @property
    def name(self):return self._name

    @property
    def description(self):return self._desc

    @property
    def parameters(self):return self._schema

    async def execute(self, **args):
        if read_only and self.name in ("orbit_propose","orbit_remember"):
            return ToolResult.error("本次为只读重试，禁止重复写入。请用户核对原任务或记忆。")
        if self.name=="orbit_remember":
            note = args["note"].strip()
            if not note or len(note)>600:return ToolResult.error("记忆应为 1 至 600 字")
            prior=bot.memory.read()
            if note not in prior:
                bot.memory.write((prior.rstrip()+"\n- "+note+"\n").lstrip())
            return "已记住"
        if self.name=="orbit_propose":
            try:
                for field in ["start","end"]:
                    if not datetime.fromisoformat(args[field]).tzinfo: raise ValueError
            except (KeyError, ValueError):
                return ToolResult.error("须给出明确的起止时间与时区")
        call=uuid.uuid4().hex
        fut=waiting[call]=asyncio.get_running_loop().create_future()
        try:
            emit(call=call,tool=self.name,args=args,parent=current_req.get())
            result=await asyncio.wait_for(fut,800 if self.name in ("orbit_detect","orbit_superresolve") else 20)
            if "error" in result:return ToolResult.error(str(result["error"]))
            return json.dumps(result["value"],ensure_ascii=False)
        finally: waiting.pop(call,None)

def setup():
    global bot,configured,model,mcp
    configured,model=prepare()
    config=resolve_config_env_vars(load_config(HOME/"config.json"),config_path=HOME/"config.json")
    loop=AgentLoop.from_config(config,tool_registry=registry)
    mcp=MCPProvider.from_config(config,registry)
    bot=Nanobot(loop,config=config,mcp_provider=mcp)
    # Child runs have no interactive approval channel. Keep workspace tools and web.
    child_config=loop.subagents._subagent_tools_config
    def scoped_config():
        cfg=child_config().model_copy(deep=True)
        cfg.exec.enable=False
        cfg.cli_apps.enable=False
        cfg.my.enable=False
        return cfg
    loop.subagents._subagent_tools_config=scoped_config
    # This embedded runtime has no messaging bus consumer or goal scheduler.
    for name in ("message","send_session_message","create_goal","update_goal"):
        registry.unregister(name)
    filters={
        "q":string("关键词，如虹桥机场；地区优先使用 city 或 province"),
        "province":string("影像所在省份或直辖市，如上海、湖北"),
        "city":string("影像所在城市，如上海、武汉"),
        "origin":string("来源类型，如自有卫星、外部开放、商业采购、合作共享、未分类"),
        "platform":string("卫星平台精确名称，如 SENTINEL-2B"),
        "dataset":string("数据集名称，如 Shanghai2025、ChinaEO、上海航拍 OAM、上海城区 ImageryDataset（投影像元 1 m，日期未知）"),
        "grid":string("空间网格，如 G4"),
        "series":string("月度主序列或补充时相"),
        "lon":{"type":"number","minimum":-180,"maximum":180,"description":"目标经度，与 lat 一起按实际覆盖范围查找"},
        "lat":{"type":"number","minimum":-90,"maximum":90,"description":"目标纬度，与 lon 同时传入"},
        "maxChipCloud":{"type":"number","minimum":0,"maximum":100,"description":"裁片云量百分比上限，缺失值排除"},
        "group":{"type":"string","enum":["province","city","sensor","origin","platform","dataset","grid","series"],"description":"按该维度统计全部匹配影像，groups 中 n 是幅数，dates 是日期数"},
        "from":string("UTC 起始日期 YYYY-MM-DD，含当天"),
        "to":string("UTC 截止日期 YYYY-MM-DD，含当天"),
        "maxCloud":{"type":"number","minimum":0,"maximum":100,"description":"整景云量上限 (%)，含边界"},
        "cloudBelow":{"type":"number","minimum":0,"maximum":100,"description":"整景云量严格低于 (%)，与 maxCloud 二选一"},
        "maxResolution":{"type":"number","exclusiveMinimum":0,"description":"最大地面采样距离（米），含边界"},
        "offset":{"type":"integer","minimum":0}
    }
    registry.register(OrbitTool("orbit_catalog","查询当前库影像、模型、任务或卫星。影像从空间数据库检索，地区、平台、覆盖点、来源、分组和云量参数限 images。每页15条，影像日期按 UTC、云量为整景百分比。",{
        "resource":{"type":"string","enum":["images","models","satellites","tasks"]},
        **filters,"sensor":string("如 SAR 或多光谱"),
        "kind":string("模型或任务类型"),"status":string("资源状态"),
    },["resource"]))
    registry.register(OrbitTool("orbit_superresolve","对 Shanghai2025 或 ChinaEO 的 Sentinel-2、Landsat 光学影像执行 IRR-DiffSR 4×，保存 RGB GeoTIFF。仅生成增强图时用此工具。生成细节须复核。",{
        "image":string("影像 ID")
    },["image"]))
    registry.register(OrbitTool("orbit_detect","在真实工作库对一幅影像执行本地目标检测。统一使用 yolo26s-obb，支持船舶等15类。成功后界面自动附上本次检测详情入口，无需生成网址。结果不写入影像库。返回候选总数、分类统计及最多30个像素框，不能视为已核实目标。",{
        "image":string("影像 ID"),"model":{"type":"string","enum":["yolo26s-obb"]},
        "superResolution":{"type":"boolean","description":"要求先超分再检测，或低分辨率小目标辅助分析时可设 true。自动调用或复用 IRR-DiffSR 4× 并分块检测，坐标回映原图。仅支持 Shanghai2025 和 ChinaEO 光学影像，结果须标注为增强候选。默认 false。"},
        "confidence":{"type":"number","minimum":0.05,"maximum":1,"description":"默认 0.4"}
    },["image","model"]))
    registry.register(OrbitTool("orbit_position","根据卫星编号获取指定时刻推算的经纬度和轨道高度。",{
        "id":string("卫星 ID"),"at":string("ISO 时间含时区，缺省为当前")},["id"]))
    registry.register(OrbitTool("orbit_propose","提交一条等待人工审核的任务，观测指定卫星，分析指定影像和模型。",{
        "name":string("任务名称"),"kind":{"type":"string","enum":["观测调度","视觉分析"]},
        "start":string("ISO 时间含时区"),"end":string("ISO 时间含时区"),
        "satellite":string("卫星 ID"),"image":string("影像 ID"),"model":string("模型 ID"),
        "target":string("观测地点或分析区域"),"note":string("执行要求")
    },["name","kind","start","end","target"]))
    registry.register(OrbitTool("orbit_remember","用户明确要求记住偏好时，保存一条长期记忆。",{"note":string("简洁偏好")},["note"]))

def check_id(s):
    if not re.fullmatch("[a-f0-9]{32}",s):raise ValueError
    return prefix+s

async def transcript(key):
    snap=await bot.sessions.get(key)
    if not snap:return []
    rows=[]
    records=activity.load(key[len(prefix):])
    number=0
    entry=None
    turn_messages=[]
    for m in snap.messages:
        if m.get("role")=="user":
            turn_messages=[]
            number+=1
            entry=records.get(str(number))
            if entry and entry["hash"]!=activity.fingerprint(str(m.get("content",""))):entry=None
        if m.get("tool_calls") or m.get("role")=="tool":
            turn_messages.append(m)
            continue
        text=m.get("content")
        if m.get("role") not in ("user","assistant") or not isinstance(text,str) or not text.strip():continue
        if m["role"]=="assistant" and text.strip()=="[Assistant reply unavailable due to model error.]":
            rows.append({"role":"assistant","text":"","error":"上次模型请求失败，可重新发送或编辑问题。"})
        else:rows.append({"role":m["role"],"text":text})
        if entry and m["role"]=="assistant":
            activity.enrich_history(entry["trace"],turn_messages)
            rows[-1]["trace"]=entry["trace"]
    return rows

async def local_query(key,text,req):
    cmd,_,q=text.partition(" ")
    resources={"/影像":"images","/卫星":"satellites","/模型":"models","/任务":"tasks"}
    if cmd not in resources:raise ValueError
    emit(req=req,event="tool",name="orbit_catalog")
    out=await registry.execute("orbit_catalog",{"resource":resources[cmd],"q":q.strip()})
    if getattr(out,"is_error",False):raise RuntimeError("catalog")
    result=json.loads(str(out))
    lines=[f"本地查询 · {cmd[1:]}共 {result['total']} 条，显示 {len(result['items'])} 条。"]
    for r in result["items"]:
        fields=[r["id"],r["name"],r.get("acquired") or r.get("date"),r.get("sensor"),r.get("kind"),r.get("status")]
        if r.get("cloud") is not None:fields.append(f"整景云量 {r['cloud']}%")
        lines.append(" · ".join(str(v) for v in fields if v))
    reply="\n\n".join(lines)
    await save_reply(key,text,req,reply)

async def save_reply(key,text,req,reply):
    await bot.sessions.ingest(key,[{"role":"user","content":text},{"role":"assistant","content":reply}])
    emit(req=req,event="delta",text=reply)

async def handle(msg):
    global read_only
    req=msg["req"]
    try:
        action=msg["op"]
        if action=="sessions":
            value=[{"id":s.key[len(prefix):],"name":s.title or s.preview or "新会话","updated":s.updated_at}
                   for s in await bot.sessions.list() if s.key.startswith(prefix)]
        elif action=="memory":
            value=bot.memory.read()
        elif action=="saveMemory":
            bot.memory.write(msg["text"]);value=True
        else:
            key=check_id(msg["sid"])
            if action=="history":value=await transcript(key)
            elif action=="delete":
                value=await bot.sessions.delete(key)
                if value:activity.path_for(msg["sid"]).unlink(missing_ok=True)
            elif action=="chat":
                text=msg["text"].strip()
                snap=await bot.sessions.get(key)
                number=1+sum(m.get("role")=="user" for m in snap.messages) if snap else 1
                activity.active.set(activity.Activity(msg,model,number,emit))
                current_req.set(req)
                read_only=msg.get("retry") is True
                if text.startswith("/"):
                    await local_query(key,text,req)
                elif not configured:
                    emit(req=req,error="未配置模型密钥，可先用 /影像 武汉 等本地指令。");return
                else:
                    answer=""
                    async for e in bot.stream(text,session_key=key,channel="orbitdesk",chat_id=msg["sid"]):
                        if e.type=="text.delta" and e.delta:
                            answer+=e.delta
                            emit(req=req,event="delta",text=e.delta)
                        elif e.type=="tool.started":
                            activity.active.get().started(e)
                            emit(req=req,event="tool",name=e.name)
                        elif e.type=="run.failed" or (e.result and e.result.error):
                            report(req,e.error or e.result.error or e.result.content if e.result else e.error);return
                        elif e.type=="run.completed" and e.result and e.result.content and not answer:
                            emit(req=req,event="delta",text=e.result.content)
                value=True
            else:raise ValueError
        emit(req=req,value=value)
    except asyncio.CancelledError:
        emit(req=req,error="本次生成已停止")
    except Exception as e:
        print("operation",msg["op"],type(e).__name__,file=sys.stderr,flush=True)
        if isinstance(e,ValueError) and msg.get("text","").startswith("/"):
            emit(req=req,error="本地查询支持 /影像、/模型、/卫星、/任务，其他问题请直接用自然语言提问。")
        else:report(req,str(e))

    finally:
        if msg["op"]=="chat":
            read_only=False
            publish_status()

def publish_status():
    emit(ready=True,configured=configured,model=model,tools=registry.tool_names,
         mcpConfigured=sorted(mcp.configured_server_names),mcpConnected=sorted(mcp.connected_server_names))

async def main():
    global turn
    setup()
    publish_status()
    jobs=set()
    while line:=await asyncio.to_thread(sys.stdin.buffer.readline):
        msg=json.loads(line)
        if "call" in msg:
            f=waiting.get(msg["call"])
            if f and not f.done():f.set_result(msg)
            continue
        if msg["op"]=="stop":
            if turn and not turn.done():turn.cancel()
            continue
        if msg["op"] in ("chat","delete","saveMemory") and turn and not turn.done():
            emit(req=msg["req"],error="当前库正在执行，请等待本轮结束。");continue
        job=asyncio.create_task(handle(msg))
        jobs.add(job);job.add_done_callback(jobs.discard)
        if msg["op"]=="chat":turn=job
    for job in jobs:job.cancel()
    await asyncio.gather(*jobs,return_exceptions=True)
    await bot.aclose()

if __name__=="__main__":asyncio.run(main())

