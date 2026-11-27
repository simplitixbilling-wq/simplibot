import subprocess, re, os, time, urllib.request, json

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
NTFY_TOPIC = env.get("NTFY_TOPIC", "")

proc = subprocess.Popen(
    ["cloudflared", "tunnel", "--url", "http://127.0.0.1:3000"],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1
)

last_url = ""
for line in proc.stdout:
    print(line, end="", flush=True)
    m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
    if m and m.group(0) != last_url:
        last_url = m.group(0)
        with open(os.path.join(base_dir, "active_url.txt"), "w") as f:
            f.write(last_url + "\n")
        time.sleep(4)
        if GAS_URL and GAS_URL.startswith("http"):
            try:
                req = urllib.request.Request(
                    GAS_URL,
                    data=json.dumps({"action": "update_tunnel", "tunnelUrl": last_url, "key": API_KEY}).encode(),
                    headers={"Content-Type": "application/json"}
                )
                resp = urllib.request.urlopen(req, timeout=15).read().decode()
                print(f"GAS sync OK ({last_url}): {resp}", flush=True)
            except Exception as e:
                print("GAS sync error:", e, flush=True)
        if NTFY_TOPIC:
            try:
                req = urllib.request.Request(f"https://ntfy.sh/{NTFY_TOPIC}", data=f"Simplibot online: {last_url}".encode())
                urllib.request.urlopen(req, timeout=10)
            except Exception:
                pass
proc.wait()
