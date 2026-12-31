#!/usr/bin/env python3
"""gen_openai.py [models | all | ID[:n] ...]  Reads openai-jobs.json, writes out/ID-n.png, skips files that exist. Never prints the key."""
import base64, json, os, pathlib, re, sys, time, urllib.error, urllib.request, uuid
from concurrent.futures import ThreadPoolExecutor
HERE = pathlib.Path(__file__).parent
API = "https://api.openai.com/v1/"
def key():
    if os.environ.get("OPENAI_API_KEY"): return os.environ["OPENAI_API_KEY"]
    for line in (HERE / "../../.env").read_text().splitlines():
        m = re.match(r"\s*(?:export\s+)?OPENAI_API_KEY\s*=\s*(.+)", line)
        if m: return m[1].strip().strip("\"'")
    sys.exit("no OPENAI_API_KEY in .env")
KEY = key()
def call(path, body=None, ctype=None):
    req = urllib.request.Request(API + path, body, {"authorization": "Bearer " + KEY, **({"content-type": ctype} if ctype else {})})
    return json.load(urllib.request.urlopen(req, timeout=600))
def form(fields, files):
    b = uuid.uuid4().hex; out = b""
    for k, v in fields.items(): out += f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    for f in files:
        out += f'--{b}\r\nContent-Disposition: form-data; name="image[]"; filename="{f.name}"\r\nContent-Type: image/webp\r\n\r\n'.encode() + f.read_bytes() + b"\r\n"
    return out + f"--{b}--\r\n".encode(), "multipart/form-data; boundary=" + b
GREEN = "\n\nThe background is one perfectly flat pure green #00ff00, with no shadow, glow or gradient on it."
def run(a):
    spec, job, out = a
    if out.exists(): return f"skip {out.name}"
    clear, err = job.get("transparent", False), ""
    for wait in (5, 20, 45):
        fields = {"model": spec["model"], "prompt": spec["style"] + "\n\n" + job["prompt"] + (GREEN if job.get("transparent") and not clear else ""), "size": job["size"], "quality": "high", "n": 1, "output_format": "png"}
        if clear: fields["background"] = "transparent"
        try:
            res = call("images/edits", *form(fields, [HERE / r for r in job["refs"]]))
            out.write_bytes(base64.b64decode(res["data"][0]["b64_json"])); return f"ok {out.name} {out.stat().st_size} {'alpha' if clear else ''}"
        except urllib.error.HTTPError as e:
            err = f"{e.code} {e.read().decode()[:400]}"
            if clear and "ackground" in err: clear = False; continue
            if e.code in (400, 401, 403) or "billing" in err or "insufficient_quota" in err: break
        except Exception as e: err = repr(e)[:200]
        time.sleep(wait)
    return f"FAIL {out.name}: {err}"
if sys.argv[1:] == ["models"]:
    print([m["id"] for m in call("models")["data"] if "image" in m["id"]]); sys.exit()
spec = json.loads((HERE / "openai-jobs.json").read_text())
(HERE / "out").mkdir(exist_ok=True)
todo = []
for arg in (spec["jobs"] if sys.argv[1:] == ["all"] else sys.argv[1:]):
    name, _, n = arg.partition(":")
    todo += [(spec, spec["jobs"][name], HERE / "out" / f"{name}-{i}.png") for i in range(1, int(n or spec["jobs"][name].get("n", 1)) + 1)]
with ThreadPoolExecutor(6) as pool:
    for line in pool.map(run, todo): print(line, flush=True)
