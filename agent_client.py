"""Minimal synchronous client. Import OrbitDesk or run with --propose for a demo."""
import os
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import HTTPError


class OrbitDesk:
    def __init__(self, library="work", port=8787, token=None):
        if library not in {"demo", "work"}:
            raise ValueError("library must be demo or work")
        self.base = f"http://127.0.0.1:{int(port)}/api/v1/{library}/"
        self.token = token or os.getenv("ORBIT_TOKEN") or (
            Path(__file__).parent / "data" / "agent.key"
        ).read_text().strip()
        self.http = build_opener(ProxyHandler({}))

    def request(self, route, payload=None, **query):
        url = self.base + route + ("?" + urlencode(query) if query else "")
        req = Request(url, headers={
            "Authorization": "Bearer " + self.token,
            "Content-Type": "application/json",
        }, data=None if payload is None else json.dumps(payload).encode())
        try:
            with self.http.open(req, timeout=10) as response:
                return json.load(response)
        except HTTPError as exc:
            raise RuntimeError(json.load(exc)["error"]) from exc

    def search_images(self, *, limit=15, offset=0, **criteria):
        """Return total, items and optional groups, using the same filters as the UI."""
        return self.request("images", limit=limit, offset=offset,
                            **{k:v for k,v in criteria.items() if v is not None})

    def propose(self, name, start, end, *, satellite=None, image=None, model=None,
                target="", priority="普通", note=""):
        if start.tzinfo is None or end.tzinfo is None or end <= start:
            raise ValueError("Use ordered, timezone-aware datetimes")
        if not ((satellite and not image and not model) or (image and model and not satellite)):
            raise ValueError("Specify either a satellite or an image and a model")
        return self.request("tasks", {
            "name": name, "kind": "观测调度" if satellite else "视觉分析",
            "satellite": satellite or "", "image": image or "", "model": model or "",
            "priority": priority, "start": start.isoformat(), "end": end.isoformat(),
            "target": target, "note": note,
        })


if __name__ == "__main__":
    client = OrbitDesk("demo", port=os.getenv("PORT", "8787"))
    images = client.request("images", maxCloud=20)
    models = client.request("models", status="启用", kind="语义分割")
    print("Images:", [x["id"] for x in images])
    print("Models:", [x["id"] for x in models])
    sats = client.request("satellites", status="可用")
    if sats:
        print(client.request("satellites/" + sats[0]["id"] + "/position"))
    if "--propose" in sys.argv:
        pair = next(((i, m) for i in images for m in models if i["sensor"] == m["sensor"]), None)
        if not pair:
            raise SystemExit("No matching image and model in demo library")
        when = datetime.now(timezone.utc) + timedelta(hours=1)
        task = client.propose("Agent 水体分析提案", when, when + timedelta(minutes=10),
                              image=pair[0]["id"], model=pair[1]["id"], target=pair[0]["name"])
        print(task["id"], task["status"])

