import json, urllib.request, pathlib
out = pathlib.Path("data/septa-elevator"); out.mkdir(parents=True, exist_ok=True)
for name, url in [("elevator", "https://www3.septa.org/api/elevator/index.php"), ("elevator_v2", "https://www3.septa.org/api/elevator/")]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "uplift-transit (github.com/meyeringn/uplift-transit)"})
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read().decode("utf-8", "replace")
            (out / f"probe-{name}.txt").write_text(f"status {r.status}\ncontent-type {r.headers.get('content-type')}\n\n{body[:20000]}")
    except Exception as e:
        (out / f"probe-{name}.txt").write_text(f"ERROR {type(e).__name__}: {e}")
