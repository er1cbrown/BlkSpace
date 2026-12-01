# Console LAN (roommates, same family)

The open-source / revival stacks **already exist**. They connect **softmodded (or retail) consoles that already speak the same protocol**. They do **not** turn an OG Xbox disc into a PS2 Slim executable. **PS4 → PS5** is Sony shipping a dual/official build.

BlkSpace’s website job is to **host the lobby + this directory** on the Pi. The match still runs in the game + one of the stacks below.

## Outside research (what actually runs)

| Stack | License / form | What it does | What we host |
|---|---|---|---|
| [XLink Kai](https://www.teamxlink.co.uk) | Free client, **not** OSS. Pi / Linux. | Tunnels System Link / ad-hoc so remote boxes look LAN-local. ~142 OG Xbox, ~56 PS2, PSP, PS3… | Link + lobby `via=xlink`. Run **their** client on the Pi. |
| [XBSlink](https://github.com/seuffert/XBSlink) | **OSS** C# / pcap (2010–2016) | Same idea: capture System Link Ethernet, P2P or “cloud list”. PS2/PS3/360. | Link. Optional later: host their tiny PHP cloud-list. |
| [xlink-pi](https://github.com/src-dev/xlink-pi) | Scripts | Wi-Fi bridge + Kai on a Pi for OG Xbox | Pattern we already match (Pi on the switch). |
| [Insignia](https://insignia.live) | Revival; server **closed**. Helpers on GitHub. | Replaces **Xbox Live** for OG Xbox (~216 titles). Xbox only. | Link. Register at Insignia. We do not clone Live. |
| [OpenSpy](https://github.com/openspy/openspy-core) | **OSS** GameSpy clone | Matchmaking for games that already used GameSpy (mostly PC). | Link. Full self-host is Redis/AMQP — not in this yard yet. |
| [nxdk](https://github.com/XboxDev/nxdk) | **OSS** Xbox SDK | Homebrew XBE with BSD sockets (XNET chat, ioquake3-Xbox, etc.) | Future: ship **our** homebrew, not retail ISOs. |
| [ps2dev / ps2sdk](https://github.com/ps2dev/ps2sdk) | **OSS** | Homebrew ELF for PS2. New software. | `homebrew/ps2-yard-ping` GET lobby. |
| PCSX2 / xemu / PPSSPP | **OSS** emulators | Join **same family** LAN as a real PS2 / Xbox / PSP | Pi/PC as another “box” of that family. Your BIOS/discs only. |

GitHub “Xbox 2 PlayStation emulator” trees that claim full-speed Halo on a slim PS2 are **prank/fake** (example: koraxial/Xbox-2-PlayStation-Emulator-AlFa). XBSX2 is PCSX2 on a **modern** Xbox, not OG Xbox → PS2 Slim.

## Softmods

Retail System Link often works **without** a mod (XLink wiki: Xbox/PS2 LAN). Softmod helps FTP, OPL SMB, Insignia DNS, PSP CFW for XLHA. BlkSpace does not ship exploits or BIOS patches.

## What actually works for roommates

| Path | Who can play together |
|---|---|
| Couch | Two pads on **one** TV / one disc |
| Ethernet System Link | Same console family, same title, same version (PS2+PS2, Xbox+Xbox) |
| PSP ad-hoc | PSP+PSP (or Vita) for that SKU’s ad-hoc |
| [XLink Kai](https://www.teamxlink.co.uk) on the Pi | Tunnels **that same** System Link / ad-hoc over the LAN or internet so it still looks local. ~56 PS2 LAN titles, ~142 OG Xbox System Link titles, PSP ad-hoc list on Team XLink. |
| Official sixth-gen cross | **Call of Duty 2: Big Red One** PS2 ↔ Xbox (DemonWare). Almost nothing else. |

Pi / Linux / PCSX2 / xemu / PPSSPP can join **only** when they emulate **that same family** and the game’s LAN. A PC running Halo on xemu can System-Link with an OG Xbox. It cannot play *Halo* against a PS2.

## What this yard does not build

Research (2026-12): [already-exists-halo-kai-insignia.md](already-exists-halo-kai-insignia.md). OpenCE/Chupathingy, halo-ce-ps3 (GameOS), XBSlink, and Insignia **already exist**. This yard lists them. It does not vendor maps or clone Live.

These three asks stay on `/console.html` as **cannot vendor**, with an **Already exists** table:

| Ask | Why it is not code |
|---|---|
| Play Halo on a PS2 or PS3 Linux | No Halo SKU on PS2. PS3 OtherOS is Cell Linux, not Xbox/GameOS. Xbox Halo System Link, or xemu on the Pi with an Xbox. |
| Translate Xbox ↔ PS2 | Separate CPUs and netcodes. Fake GitHub “Xbox 2 PlayStation” trees. Only notable official sixth-gen cross: CoD 2 Big Red One. |
| Replace Kai / Insignia / System Link | Those **are** the match. We host the lobby. Install their clients on the Pi. |

## What does not work

- Xbox ISO → PS2 Slim (GitHub “Xbox 2 PlayStation” repos that claim this are pranks or unrelated OPL forks)
- PS2 ISO → OG Xbox native
- Xbox → PSP or PS2 → PSP as a converter (official **ports** exist as separate SKUs you already own)
- BlkSpace hosting, streaming, or bridging the match
- Mixing netcodes (Battlefront 2 PS2 vs Battlefront 2 Xbox)

XBSX2 / PCSX2 on a **modern** Xbox or PC is “PS2 on a stronger x86 box,” not OG Xbox → PS2 Slim.

## Pi host (`bun run console:lan`)

```bash
cd Code-Companion/artifacts/blkspace
bun run console:host           # write yard-share + print host URLs
bun run console:host -- --dev  # BLKSPACE_LAN=1, Vite :24442 on 0.0.0.0
bun run console:lan            # stacks sheet
bun run dev                    # 127.0.0.1 unless BLKSPACE_LAN=1
```

| URL | Who |
|---|---|
| `/console.html` | PS3 / phone |
| `/console.html?plain=1` | OG Xbox LinksBoks (no CSS) |
| `/lan.json` | Tools / nxdk HTTP GET |
| `/console.html?who=NAME&game=GAME&box=xbox&via=lan` | Check-in with no JS |

Install **Kai** or **XBSlink** on the same Pi if roommates are off the switch. Insignia stays on insignia.live.

## Linux on a softmodded box

First-class research: [linux-on-console.md](linux-on-console.md) (PS3 OtherOS, OG Xbox Cromwell, PS2 Slim frno7 5.4). Boot Linux with tools you already have, then POSIX-ping. We do not ship CFW.

| Box | CPU / RAM | Boot (you already have) | Net for lobby ping |
|---|---|---|---|
| **PS3** | Cell ppc64, 256 MB XDR | Petitboot / OtherOS++ on CFW. Slim: CECH-20/21 yes; 25xx if minver ≤3.56; 30xx/super-slim no traditional CFW | Built-in Ethernet. `curl` / native `cc` |
| **OG Xbox** | PIII 733 MHz i686, 64 MB | Xromwell.xbe or Cromwell on a chip that still chains MS BIOS | Built-in 10/100. Native i686 `cc` |
| **PS2 Slim** | R5900 ~299 MHz, **32 MB** | `vmlinuz` renamed `.elf` from wLaunchELF. Official Sony kit is **fat+HDD only** | On-board NIC **not** in 5.4 kernel yet. USB Ethernet dongle |
| Pi | ARM | Host `:24442` | `make -C homebrew/linux-yard-ping host` |

## ps2dev homebrew (`homebrew/ps2-yard-ping`)

New ELF, not a disc converter. POSIX `make host` pings the lobby from a laptop. `docker run … ps2dev/ps2dev make elf` builds `yard-ping.elf` for a softmodded PS2 (FTP / uLaunchELF). Query string matches `yardPingPath()`:

```
GET /console.html?who=weix&game=homebrew&box=ps2&via=lan
```

## 10 moves (GameOS vs Linux)

Same table lives on `/console.html`, `/lan.json` (`moves`), and `yard-share/linux-vs-gameos.txt`. Softmod is how you talk to the Pi. Linux vs GameOS is which OS is up.

1. Open lobby — PS3 browser / Xbox `?plain=1` vs lynx/curl `box=linux`
2. FTP/SMB `yard-share`
3. GET check-in — ELF/XBE vs POSIX ping
4. Same-family System Link — GameOS only
5. XLink Kai — Pi client; console is LAN peer in GameOS
6. Insignia — Xbox GameOS only
7. Your discs — OPL SMB; not PS2 Linux
8. New homebrew — ps2dev/nxdk vs POSIX C
9. Linux night — OtherOS / Cromwell / vmlinuz.elf
10. Pi as another box — same-family emulators only

## How to use this house

1. Same Ethernet switch (or Wi‑Fi for PSP ad-hoc / XLHA).
2. Run BlkSpace on the Pi. Open `/console.html`, pick **box** (`ps2` / `xbox` / `psp` / …), **via** (`lan` / `xlink` / `couch`), and a title you own.
3. Start **LAN / System Link / ad-hoc inside the game**.
4. Optional: install [XLink Kai](https://www.teamxlink.co.uk) on the Pi if roommates are on another subnet. That is Team XLink’s tunnel, not BlkSpace mesh.

Open-source emulators for **your** discs/BIOS: [PCSX2](https://pcsx2.net), [xemu](https://xemu.app), [PPSSPP](https://www.ppsspp.org). Dump only hardware you own. Do not put ISOs in git or `yard-share`.
