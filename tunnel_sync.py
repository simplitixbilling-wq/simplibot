import subprocess, re, os, time, urllib.request, urllib.error, json, threading

base_dir = os.path.dirname(os.path.abspath(__file__))
env = {}
env_path = os.path.join(base_dir, ".env")
if os.path.exists(env_path):
    for line in open(env_path):
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.strip().split("=", 1)
            env[k.strip()] = v.strip().strip("\"'")

GAS_URL = env.get("GAS_WEBHOOK_URL", "https://script.google.com/macros/s/AKfycbxiUvwaEbyxtM-eMSUJmnDOVMPiMGt7WfcexcfWKzQ22IcKZx-yaUb1w4jEdeCtAFMr/exec")
API_KEY = env.get("SIMPLIBOT_API_KEY") or env.get("SIMPLIBOT_WEB_KEY") or "simplibot-chandu-2026"

last_url = ""
proc = None

def sync_gas(url):
    if not (GAS_URL and GAS_URL.startswith("http")):
        return
    for attempt in range(1, 4):
        try:
            req = urllib.request.Request(
                GAS_URL,
                data=json.dumps({"action": "update_tunnel", "tunnelUrl": url, "key": API_KEY}).encode(),
                headers={"Content-Type": "application/json"}
            )
            resp = urllib.request.urlopen(req, timeout=15).read().decode()
            print(f"GAS sync OK ({url}): {resp}", flush=True)
            return
        except Exception as e:
            print(f"GAS sync error (attempt {attempt}): {e}", flush=True)
            time.sleep(3)

def watchdog():
    fails = 0
    while True:
        time.sleep(120)
        if not last_url:
            continue
        try:
            req = urllib.request.Request(last_url + "/health", method="GET")
            with urllib.request.urlopen(req, timeout=12) as r:
                if r.status < 500:
                    fails = 0
                    continue
        except urllib.error.HTTPError as e:
            if e.code < 500:
                fails = 0
                continue
            fails += 1
            print(f"[Watchdog] Health check failed ({fails}/2) for {last_url}: HTTP {e.code}", flush=True)
        except Exception as e:
            fails += 1
            print(f"[Watchdog] Health check failed ({fails}/2) for {last_url}: {e}", flush=True)
        if fails >= 2:
            print("[Watchdog] Tunnel DNS/HTTP dead — restarting cloudflared for fresh URL...", flush=True)
            if proc and proc.poll() is None:
                proc.terminate()
            os._exit(1)

threading.Thread(target=watchdog, daemon=True).start()

proc = subprocess.Popen(
    ["cloudflared", "tunnel", "--protocol", "http2", "--url", "http://127.0.0.1:3000"],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1
)

for line in proc.stdout:
    print(line, end="", flush=True)
    m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
    if m and m.group(0) != last_url:
        last_url = m.group(0)
        with open(os.path.join(base_dir, "active_url.txt"), "w") as f:
            f.write(last_url + "\n")
        time.sleep(5)
        sync_gas(last_url)

proc.wait()
