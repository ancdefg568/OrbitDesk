"""Instance storage and one-time provider setup. Never export the original WebUI config."""
import hashlib
import os
import sys
import json

from pathlib import Path

APP = Path(__file__).resolve().parent
ROOT = APP.parent
DATA = Path(os.getenv("ORBIT_AGENT_DATA") or APP / "data").resolve()
SPACE = sys.argv[1]
assert SPACE in ("work", "demo")
HOME = DATA / SPACE
WS = HOME / "workspace"
for folder in (WS / "memory", WS / "files", HOME / "logs", HOME / "sessions", HOME / "cache"):
    folder.mkdir(parents=True, exist_ok=True)
os.environ["NANOBOT_HOME"] = str(HOME)
os.environ["TIKTOKEN_CACHE_DIR"] = str(HOME / "cache")
sys.path.insert(0, str(ROOT / "nanobot-main"))
os.chdir(WS)

def atomic(path, text):
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(text, encoding="utf8")
    tmp.replace(path)

def prepare():
    profile = DATA / "provider.json"
    if not profile.exists():
        atomic(profile, json.dumps({"model":"deepseek-flash","provider":"deepseek","apiBase":"https://api.deepseek.com"}, indent=2))
    opt = json.loads(profile.read_text(encoding="utf-8-sig"))
    provider = opt["provider"]
    key = os.getenv("ORBIT_MODEL_KEY")
    credentials = DATA / "credentials.json"
    if not key and provider == "deepseek" and opt["apiBase"].rstrip("/") == "https://api.deepseek.com" and credentials.is_file():
        local = json.loads(credentials.read_text(encoding="utf-8-sig"))
        key = local.get("deepseek", {}).get("apiKey")
    os.environ["ORBIT_MODEL_KEY"] = key or "missing-key"
    cfg = {"agents":{"defaults":{
           "model":opt["model"],"provider":provider,"workspace":str(WS),"timezone":"Asia/Shanghai",
           "temperature":opt.get("temperature",0.1),"maxTokens":opt.get("maxTokens",4096),
           "maxToolIterations":12,"maxToolResultChars":12000}},
           "providers":{provider:{"apiKey":"${ORBIT_MODEL_KEY}","apiBase":opt["apiBase"]}},
           "tools":{"restrictToWorkspace":True,"webuiAllowLocalServiceAccess":False,
                    "cliApps":{"enable":False},"my":{"enable":False},
                    "exec":{"enable":True},"web":{"enable":True}}}
    tools_path=HOME/"tools.json"
    if not tools_path.exists():
        atomic(tools_path,json.dumps({"exec":{"enable":True},"web":{"enable":True,"search":{"provider":"duckduckgo"}},"mcpServers":{}},indent=2))
    opts=json.loads(tools_path.read_text(encoding="utf-8-sig"))
    for field in ("web","exec","mcpServers"):
        if field in opts:cfg["tools"][field]=opts[field]
    atomic(HOME / "config.json", json.dumps(cfg,ensure_ascii=False,indent=2))
    prompt = WS / "AGENTS.md"
    # Upgrade only unmodified legacy defaults. Preserve custom workspace instructions.
    legacy = ['b57ccc2d80ca4d2dc3667cb571a993d1799e14aca14a6c0a7d35e538856ce51b', '81a44edca73f84807329b04d6374c290e4f33ef1fe25c870400ad3ec6e9546e6','a78224d234d4cbb846c103749c97085882cfc8410a7496f851fc00b92e876714', '81e55bbb7e97dbb3251be4436501d184dc376a9d485cb07698ea3f551ce3b5a3',
        '8c7caa07cbcecd5cd10fa6223493fe5f2f53068dd5b38e4b6deb61294fef4b0c', 'a775331a61bb61882183335d9487654e2537b9102c2e5043e00231779ad08cc4',
        'dbfee2cfd3173b2e80e68d9a48b9b6d22c180b594db51cdb392f724711743635', 'e73595c8be34b90ab0a5bf24c11dd4fa74d9bbbb5f9cb3bc4398add51912f58b',
        'dab37e0bc686beaf7392a28ab467c7b678bb87985ac26a24084ecf9ac9b5a687', 'a7999e9f28693e11da7f90704081037701c495371bd1e82199031bdb5ac6cf4d']
    if not prompt.exists() or hashlib.sha256(prompt.read_text(encoding="utf8").encode()).hexdigest() in legacy:
        source = (APP / "instructions.md").read_text(encoding="utf8")
        atomic(prompt, source.replace("{LIB}", "真实工作库" if SPACE=="work" else "虚构演示库"))
    return bool(key), opt["model"]


