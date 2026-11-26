import sys, socket, asyncio, concurrent.futures
from androidtvremote2 import AndroidTVRemote

TV_IP = "10.181.5.91"
TV_MAC = "4c:6b:b8:dd:46:c9"
CERT = "/data/data/com.termux/files/home/cert.pem"
KEY = "/data/data/com.termux/files/home/key.pem"

def find_tv_ip(default_ip):
    def check(ip):
        s = socket.socket()
        s.settimeout(0.3)
        try:
            s.connect((ip, 6466))
            return ip
        except:
            return None
        finally:
            s.close()

    if check(default_ip):
        return default_ip

    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        local_ip = s.getsockname()[0]
    except:
        return default_ip
    finally:
        s.close()

    prefix = ".".join(local_ip.split(".")[:3])
    with concurrent.futures.ThreadPoolExecutor(max_workers=64) as ex:
        for ip in ex.map(check, [f"{prefix}.{i}" for i in range(1, 255)]):
            if ip:
                return ip
    return default_ip

def send_wol(mac, ip):
    clean = mac.replace(":", "").replace("-", "")
    packet = bytes.fromhex("FF" * 6 + clean * 16)
    bcast = ".".join(ip.split(".")[:3]) + ".255"
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        s.sendto(packet, (bcast, 9))
        s.sendto(packet, ("255.255.255.255", 9))

async def run():
    cmd = sys.argv[1]
    count = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    ip = find_tv_ip(TV_IP)

    if cmd == "POWER":
        send_wol(TV_MAC, ip)
        await asyncio.sleep(2.5)
        ip = find_tv_ip(ip)

    r = AndroidTVRemote("Simplibot", CERT, KEY, ip)
    for attempt in range(3):
        try:
            await r.async_connect()
            break
        except Exception:
            if attempt == 2:
                raise
            await asyncio.sleep(1.5)

    await asyncio.sleep(0.4)
    for _ in range(max(1, count)):
        r.send_key_command(cmd)
        await asyncio.sleep(0.15)
    await asyncio.sleep(0.5)
    r.disconnect()

asyncio.run(run())
