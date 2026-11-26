import asyncio
from androidtvremote2 import AndroidTVRemote

async def main():
    ip = input("TV IP: ").strip()
    r = AndroidTVRemote("Simplibot", "cert.pem", "key.pem", ip)
    await r.async_generate_cert_if_missing()
    await r.async_start_pairing()
    await r.async_finish_pairing(input("6-char TV code: ").strip())
    print("Paired! Copy cert.pem and key.pem to $HOME/")

asyncio.run(main())
