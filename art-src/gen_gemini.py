#!/usr/bin/env python3
"""gen_gemini.py [models | ID[:n] ...]  Reads gemini-jobs.json, writes ID-n.png, skips files that exist."""
import base64, json, os, pathlib, re, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
HERE = pathlib.Path(__file__).parent
API = "https://generativelanguage.googleapis.com/v1beta/"
def key():
    for name in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "GOOGLE_AI_API_KEY"):
        if os.environ.get(name): return os.environ[name]
        for line in (HERE / "../../.env").read_text().splitlines():
            m = re.match(rf"\s*(?:export\s+)?{name}\s*=\s*(.+)", line)
            if m: return m[1].strip().strip("\"'")
    sys.exit("no Gemini key under the expected names")
KEY = key()
def call(path, body=None):
    req = urllib.request.Request(API + path, json.dumps(body).encode() if body else None, {"x-goog-api-key": KEY, "content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=400))
def run(spec, job, out, model):
    if out.exists(): return f"skip {out.name}"
    parts = [{"inline_data": {"mime_type": "image/webp" if r.endswith("webp") else "image/jpeg", "data": base64.b64encode((HERE / r).read_bytes()).decode()}} for r in job["refs"]]
    parts.append({"text": spec["style"] + "\n\n" + job["prompt"]})
    body = {"contents": [{"parts": parts}], "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": job["ratio"], "imageSize": job["size"]}}}
    err = ""
    for wait in (5, 20, 45):
        try:
            res = call(f"models/{model}:generateContent", body)
            for part in res["candidates"][0].get("content", {}).get("parts", []):
                data = part.get("inlineData")
                if data:
                    out.write_bytes(base64.b64decode(data["data"])); return f"ok {out.name} {out.stat().st_size}"
            err = "no image: " + str(res["candidates"][0].get("finishReason"))
        except urllib.error.HTTPError as e: err = f"{e.code} {e.read().decode()[:300]}"
        except Exception as e: err = repr(e)[:200]
        time.sleep(wait)
    return f"FAIL {out.name}: {err}"
names = [m["name"].split("/")[1] for m in call("models?pageSize=1000")["models"]]
images = [n for n in names if "image" in n and "gemini" in n]
print("image models:", images)
if sys.argv[1:] == ["models"]: sys.exit()
spec = json.loads((HERE / "gemini-jobs.json").read_text())
model = next((m for m in spec["models"] if m in names), None) or sys.exit("none of the wanted models is listed")
print("using", model)
todo = []
for arg in sys.argv[1:]:
    name, _, n = arg.partition(":")
    job = spec["jobs"][name]
    todo += [(spec, job, HERE / f"{name}-{i}.png", model) for i in range(1, int(n or job.get("n", 1)) + 1)]
with ThreadPoolExecutor(4) as pool:
    for line in pool.map(lambda a: run(*a), todo): print(line, flush=True)
