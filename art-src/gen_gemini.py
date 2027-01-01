#!/usr/bin/env python3
"""gen_gemini.py [models | all | ID[:n] ...]  Reads gemini-jobs.json, writes out-gemini/ID-n.png, skips files that exist. GEMINI_IMAGE_MODEL overrides the model. Never prints the key."""
import base64, json, os, pathlib, re, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
HERE = pathlib.Path(__file__).parent
API = "https://generativelanguage.googleapis.com/v1beta/"
NAMES = ("GOOGLE_AI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY")
def key():
    for n in NAMES:
        if os.environ.get(n): return os.environ[n]
    text = (HERE / "../../.env").read_text()
    for n in NAMES:
        m = re.search(rf"^\s*(?:export\s+)?{n}\s*=\s*(.+)$", text, re.M)
        if m: return m[1].strip().strip("\"'")
    sys.exit("no Gemini key under the names " + ", ".join(NAMES))
KEY = key()
def call(path, body=None):
    req = urllib.request.Request(API + path, json.dumps(body).encode() if body else None, {"x-goog-api-key": KEY, "content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=400))
GREEN = "\n\nThe background is one perfectly flat pure green #00ff00, with no shadow, glow or gradient on it, and no green light on the character."
def run(a):
    spec, job, out = a
    if out.exists(): return f"skip {out.name}"
    parts = [{"inline_data": {"mime_type": "image/webp", "data": base64.b64encode((HERE / r).read_bytes()).decode()}} for r in job["refs"]]
    parts.append({"text": spec["style"] + "\n\n" + job["prompt"] + (GREEN if job.get("transparent") else "")})
    body = {"contents": [{"parts": parts}], "generationConfig": {"responseModalities": ["TEXT", "IMAGE"], "imageConfig": {"aspectRatio": job["ratio"], "imageSize": job["scale"]}}}
    err = ""
    for wait in (5, 20, 45):
        try:
            res = call(f"models/{spec['model']}:generateContent", body)
            for part in (res.get("candidates") or [{}])[0].get("content", {}).get("parts", []):
                data = part.get("inlineData") or part.get("inline_data")
                if data and not part.get("thought"):
                    out.write_bytes(base64.b64decode(data["data"])); return f"ok {out.name} {out.stat().st_size}"
            err = "no image: " + json.dumps({k: v for k, v in res.items() if k != "candidates"})[:300]
        except urllib.error.HTTPError as e:
            err = f"{e.code} {e.read().decode()[:500]}"
            if e.code in (400, 401, 403, 404) or re.search("billing|credit|depleted|per day", err, re.I): break
        except Exception as e: err = repr(e)[:200]
        time.sleep(wait)
    return f"FAIL {out.name}: {err}"
if sys.argv[1:] == ["models"]:
    print([m["name"] for m in call("models?pageSize=1000")["models"] if "image" in m["name"]]); sys.exit()
spec = json.loads((HERE / "gemini-jobs.json").read_text())
spec["model"] = os.environ.get("GEMINI_IMAGE_MODEL", spec["model"])
(HERE / "out-gemini").mkdir(exist_ok=True)
todo = []
for arg in (spec["jobs"] if sys.argv[1:] == ["all"] else sys.argv[1:]):
    name, _, n = arg.partition(":")
    todo += [(spec, spec["jobs"][name], HERE / "out-gemini" / f"{name}-{i}.png") for i in range(1, int(n or spec["jobs"][name].get("n", 1)) + 1)]
with ThreadPoolExecutor(4) as pool:
    for line in pool.map(run, todo): print(line, flush=True)
