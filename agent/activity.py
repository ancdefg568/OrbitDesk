"""User-visible execution events only. Never record prompts, reasoning, shell text or files."""
import asyncio
import hashlib
import json
import re
import time
from contextvars import ContextVar
from settings import HOME, SPACE, WS, atomic
from urllib.parse import urlsplit

active = ContextVar("activity", default=None)
folder = HOME / "activity"
folder.mkdir(exist_ok=True)


def fingerprint(text):
    return hashlib.sha256(text.strip().encode()).hexdigest()


def path_for(sid):
    if not re.fullmatch("[0-9a-f]{32}", sid):
        raise ValueError
    return folder / (sid+".json")


def load(sid):
    try:
        return json.loads(path_for(sid).read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {}


def safe_path(path):
    path = str(path or ".").replace("\\", "/")
    root = WS.as_posix()
    if path.lower().startswith(root.lower() + "/"):
        path = path[len(root)+1:]
    if path in (".", "./", root):
        return "工作区根目录"
    if ".." in path.split("/") or path.startswith("/") or ":" in path:
        return "外部路径（已隐藏）"
    if re.search(r"(?i)(secret|password|token|credential|\.env|\.key|\.pem)", path):
        return "敏感路径（已隐藏）"
    return path[:90]


def describe(name, args):
    if name in ("list_dir","find_files","read_file","write_file","edit_file","grep","rg"):
        parts=[safe_path(args.get("path"))]
        if name=="find_files" and args.get("query"):
            parts.append("名称含 "+safe_path(args["query"]))
        if args.get("recursive"):parts.append("包含子目录")
        for field in ("glob","type"):
            if args.get(field):parts.append(safe_path(args[field]))
        if name=="read_file" and args.get("offset"):parts.append(f"起始行 {args['offset']}")
        return " · ".join(parts)
    if name=="web_fetch":
        try:return (urlsplit(str(args.get("url",""))).hostname or "")[:80]
        except ValueError:return ""

    if name == "orbit_catalog":
        resources = {"images":"影像","models":"模型","satellites":"卫星","tasks":"任务"}
        fields = [resources.get(args.get("resource"),"资源")]
        for k in ("province","city","q","sensor","origin","platform","dataset","grid","series","kind","status"):
            if args.get(k):
                fields.append(str(args[k])[:50])
        if "lon" in args and "lat" in args:fields.append(f"覆盖点 ({args['lon']}, {args['lat']})")
        if args.get("group"):fields.append("分组 "+args["group"])
        if "maxChipCloud" in args:fields.append(f"裁片云量 ≤ {args['maxChipCloud']}%")
        if args.get("from") or args.get("to"):
            fields.append(f"{args.get('from','不限')} 至 {args.get('to','不限')}")
        if "maxCloud" in args:
            fields.append(f"整景云量 ≤ {args['maxCloud']}%")
        if "cloudBelow" in args:
            fields.append(f"整景云量 < {args['cloudBelow']}%")
        if "maxResolution" in args:
            fields.append(f"分辨率 ≤ {args['maxResolution']} 米")
        if args.get("offset"):
            fields.append(f"从第 {args['offset']+1} 条开始")
        return " · ".join(fields)
    if name == "orbit_superresolve":
        return f"IRR-DiffSR ×4 · {args.get('image')}"
    if name == "orbit_detect":
        return f"{args.get('model')} · {args.get('image')} · 阈值 {args.get('confidence',0.4)}"
    if name == "orbit_position":
        return f"{args.get('id','')} · {args.get('at','当前时刻')}"
    if name == "orbit_propose":
        return args.get("kind","")
    if name == "subagent":
        return {"create":"创建任务","check":"检查进度","send":"发送消息","cancel":"取消任务"}.get(args.get("action"),"")
    return ""


def summarize(item, args, result):
    """Limit trace data to display metadata. Never let a preview break a call."""
    name = item["name"]
    try:
        if name=="orbit_catalog":
            data=json.loads(str(result))
            rows,total=data["items"],data["total"]
            start=data.get("offset",0)
            if not rows:
                item["empty"]=True
                item["result"]=f"共 {total} 条，当前页无记录" if total else "没有符合条件的记录"
            else:
                item["result"]=f"第 {start+1}–{start+len(rows)} 条，共 {total} 条"
                if start+len(rows)<total:item["result"]+=f" · 后面还有 {total-start-len(rows)} 条"
                samples=[]
                for row in rows[:3]:
                    fields=[row.get("id"),row.get("date"),row.get("sensor"),row.get("kind"),row.get("status")]
                    if row.get("cloud") is not None:fields.append(f"云量 {row['cloud']}%")
                    samples.append(" · ".join(str(f)[:60] for f in fields if f))
                item["samples"]=samples
                if data.get("groups"):
                    item["samples"]=[f"{g['label'][:60]} · {g['n']} 幅 · {g['dates']} 个日期" for g in data["groups"][:5]]
        elif name=="orbit_superresolve":
            data=json.loads(str(result))
            item["result"]=f"RGB GeoTIFF · {data['width']} × {data['height']}"
        elif name=="orbit_detect":
            data=json.loads(str(result))
            item["result"]=("4× 超分后 · " if data.get("superResolution") else "")+f"检出 {data['count']} 个候选目标"
            item["samples"]=[f"{k} × {v}" for k,v in data["classes"].items()]
        elif name=="orbit_position":
            pos=json.loads(str(result))
            item["result"]=f"经度 {pos['lon']:.3f}° · 纬度 {pos['lat']:.3f}° · 高度 {pos['alt']:.1f} km"
        elif name=="orbit_propose":
            item["result"]="已提交，等待人工审核"
            data=json.loads(str(result))
            if data.get("id"):item["result"]+=" · "+str(data["id"])[:60]
        elif name in ("find_files","list_dir"):
            text=str(result).strip()
            empty=not text or text=="No files found" or (text.startswith("Directory ") and text.endswith(" is empty"))
            count=0 if empty else len(text.split("\n\n",1)[0].splitlines())
            item["empty"]=empty
            item["result"]=(("目录为空" if name=="list_dir" else "未找到匹配路径") if empty
                            else f"列出 {count} 项" if name=="list_dir" else f"返回 {count} 条路径")
        elif name in ("read_file","web_fetch","web_search","grep","rg"):
            item["result"]=f"返回 {len(str(result)):,} 个字符"
        else:
            item["result"]={"orbit_remember":"偏好已保存","exec":"命令执行结束","write_file":"已写入文件",
                            "edit_file":"已更新文件","subagent":"已收到子任务响应"}.get(name,"已返回结果")
    except (ValueError, KeyError, TypeError, AttributeError, IndexError):
        item.setdefault("result","")
        if not item["result"]:item["result"]="已返回结果"


def enrich_history(trace, messages):
    if trace.get("version"):return
    steps=[s for s in trace["steps"] if s["kind"]=="tool"]
    calls=[c for m in messages for c in (m.get("tool_calls") or []) if isinstance(c,dict)]
    results={m.get("tool_call_id"):m.get("content") for m in messages if m.get("role")=="tool" and m.get("tool_call_id")}
    if len(calls)!=len(steps):return
    for item,call in zip(steps,calls):
        fn=call.get("function") or {}
        if item["state"]!="ok" or fn.get("name")!=item["name"]:continue
        result=results.get(call.get("id"))
        if not isinstance(result,str):continue
        args=fn.get("arguments",{})
        if isinstance(args,str):
            try:args=json.loads(args)
            except ValueError:continue
        if not isinstance(args,dict):continue
        if item["name"] in ("find_files","list_dir","read_file","web_fetch"):
            item["detail"]=describe(item["name"],args)
        if item["name"] in ("orbit_catalog","orbit_position","find_files","list_dir","read_file","web_fetch"):
            summarize(item,args,result)


class Activity:
    def __init__(self, msg, model, number, notify=None):
        self.notify=notify
        self.msg = msg
        self.rounds = {}
        self.number = number
        self.start_time = time.monotonic()
        self.steps = []
        self.local = msg["text"].strip().startswith("/")

        self.add("local" if self.local else "model", "工作库" if SPACE=="work" else "演示库", model if not self.local else "本地指令")

    def started(self, event):
        if event.iteration is not None:
            self.rounds.setdefault(event.iteration, []).append(event.name)

    def elapsed(self):
        return round((time.monotonic()-self.start_time)*1000)

    def add(self, name, detail="", result="", state="ok", kind="stage"):
        item = dict(name=name, detail=detail, result=result, state=state, kind=kind, at=self.elapsed())
        self.steps.append(item)
        return item

    def assign_rounds(self):
        calls=[s for s in self.steps if s["kind"]=="tool"]
        if len(self.rounds)>1:
            remaining=calls.copy()
            for index,names in enumerate(self.rounds.values(),1):
                for name in names:
                    item=next((s for s in remaining if s["name"]==name),None)
                    if item:
                        item["round"]=index
                        remaining.remove(item)
        return calls

    def progress(self):
        if self.notify:
            self.assign_rounds()
            self.notify(req=self.msg["req"],event="progress",
                        trace={"steps":self.steps,"ms":self.elapsed(),"retry":self.msg.get("retry",False)})

    def finish(self, event):
        error = event.get("error","")
        for step in self.steps:
            if step["state"]=="running":
                step["state"]="stopped"
        calls=self.assign_rounds()
        count=sum(s["state"]=="ok" for s in calls)
        summary=f"{count} / {len(calls)} 次调用成功" if calls else ""
        self.add("end",error or summary,state="failed" if error else "ok")
        trace = {"version":2,"steps":self.steps,"ms":self.elapsed(),"retry":self.msg.get("retry",False)}
        event["trace"]=trace
        sid=self.msg["sid"]
        try:
            data=load(sid)
            data[str(self.number)]={"hash":fingerprint(self.msg["text"]),"trace":trace}
            atomic(path_for(sid),json.dumps(data,ensure_ascii=False))
        except (OSError,ValueError):
            pass


class Observed:
    def __init__(self, tool, trace):
        self.tool=tool
        self.trace=trace

    def __getattr__(self,name):
        return getattr(self.tool,name)

    async def execute(self,**args):
        item=self.trace.add(self.name,describe(self.name,args),state="running",kind="tool")
        self.trace.progress()
        try:
            result=await self.tool.execute(**args)
            failed=getattr(result,"is_error",False)
            item["state"]="failed" if failed else "ok"
            if failed:
                item["result"]="未完成"
            else:
                summarize(item,args,result)
            return result
        except asyncio.CancelledError:
            item["state"]="stopped"
            raise
        except Exception:
            item["state"]="failed"
            raise
        finally:
            item["ms"]=self.trace.elapsed()-item["at"]
            self.trace.progress()


