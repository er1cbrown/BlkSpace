# Broken Sabertooth PC hosts everything

The house host is the **ASUS Sabertooth** desktop, even if Windows/GPU/display is dead. It runs **Linux x86_64** and BlkSpace. `bun run dev` binds **127.0.0.1**. `bun run console:host -- --dev` sets `BLKSPACE_LAN=1` so Vite listens on **0.0.0.0:24442**. The Pi is spare. Consoles are clients.

## What “broken” still has to do

| Must work | Typical Sabertooth |
|---|---|
| CPU + ≥1 DIMM | AM3+ FX/Phenom II (990FX) or LGA1155 (Z77) |
| PSU 24-pin + CPU 8-pin | ATX |
| Onboard **Realtek RTL8111** RJ45 | `r8169` on Linux |
| Boot media | USB stick or remaining SATA SSD |

| Can be dead | Workaround |
|---|---|
| GPU / monitor | **990FX has no iGPU.** Borrow any PCIe GPU for install, then **headless SSH**. Z77: use **HDMI/DP** on the I/O |
| Windows / HDD | Debian/Ubuntu USB; `ssh` after first boot |
| Extra DIMMs / USB 3 | One stick + USB 2 is enough for the lobby |

Wake-on-LAN / PXE exist on these boards (WfM). Enable in UEFI if you want the box to come up from the switch.

## Install (headless)

1. Ethernet to the **same switch** as the Slim / Xbox / other PCs.
2. Debian or Ubuntu **amd64**. `openssh-server`.
3. [bun](https://bun.sh) on that box.
4. Clone BlkSpace. From `Code-Companion/artifacts/blkspace`:

```bash
bun run console:host           # write yard-share, print this box’s LAN URLs
bun run console:host -- --dev  # sets BLKSPACE_LAN=1, Vite 0.0.0.0:24442
# homework interpreter: BLKSPACE_HOMEWORK=1 bun run console:host -- --dev
```

Clients (pc1–pc5, Pi, PS3/Xbox/PS2 Linux):

`http://SABERTOOTH:24442/console.html?who=weix&game=homebrew&box=linux&via=lan`

Lobby seat **`who=sabertooth`**.

## What this box hosts (everything we wrote)

- `/maps` routes and search through this box (`/api/maps/osrm`, `/api/maps/search`)
- `/ide?program=msbd515` class desk: emp.txt 1.5% raise + toy patients/visits combine
- Shared road marks (`/api/maps/reports`) for every phone on the switch
- `/console.html` lobby + 10 GameOS vs Linux moves
- `/lan.json` `house.host` = sabertooth
- `/yard-share/` posts, music, `house-linux.txt`
- Windows 10 laptop: `\\SABERTOOTH\BlkSpace` (SMB). Homegroup does not exist on Win10.
- Optional **Kai / XBSlink** on the same NIC (pcap needs the Realtek, not a Wi-Fi dongle)
- Chupathingy **can** run here if RAM ≥4 GB; otherwise leave Halo CE on pc1–pc5

It does **not** translate Xbox↔PS2 or clone Insignia.

## 990FX vs Z77

| | **Sabertooth 990FX** | **Sabertooth Z77** |
|---|---|---|
| CPU | AM3+ (FX-8350 class is plenty) | LGA1155 |
| Video with dead GPU | Need a spare PCIe card **once** | Onboard HDMI/DP |
| LAN | RTL8111E, kernel `r8169` | RTL8111, same |
| Linux | Current Debian amd64 is fine | Same |

If DHCP flakes on `r8169`, set a **static** IPv4 on the house subnet (old openSUSE bug; static always works for this host).
