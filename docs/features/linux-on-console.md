# Linux on a softmodded console (first class)

BlkSpace does **not** install CFW, OtherOS, Cromwell, or a kernel. After **you** already boot Linux, `homebrew/linux-yard-ping` (POSIX GET) sits in the lobby as `box=linux`.

Sources checked 2026-12: ConsoleMods OtherOS, frno7/linux wiki (boot + models + networking), XboxDev/cromwell, xboxdevwiki RAM notes, PSX-Place Debian 6.4 on CECH-2503, olin000/PS3-Debian (Linux 6.7 + Jupiter Wi-Fi).

## PS3 — OtherOS / Petitboot (best Linux of the three)

| | |
|---|---|
| CPU | Cell Broadband Engine 3.2 GHz, PowerPC PPE + SPEs (`ppc64`) |
| RAM | 256 MB XDR for Linux. 256 MB RSX is **not** extra system RAM |
| Boot | Petitboot via OtherOS++ on CFW you already run (Rebug / Evilnat). Official OtherOS died on OFW 3.21 |
| Which hardware | **Fat:** always CFW-capable. **Slim CECH-20xx / 21xx:** always CFW. **CECH-25xx:** CFW only if minimum firmware ≤ 3.56 (check date / MinVer). **CECH-30xx and Super Slim:** no traditional CFW; qCFW needs extra hardware — out of this yard |
| Distro now | Debian with kernels 6.4–6.7 on slim (internal OtherOS region `/dev/ps3dd`). Red Ribbon is the old live image. FreeBSD 14.3 OtherOS also exists |
| Net | Built-in Gigabit/Fast Ethernet works. Internal “Jupiter” Wi-Fi was dead on CFW until a 6.7 port |
| Lobby | `curl`/`cc` on the PS3. Pi x86_64 binary will not run (wrong CPU) |
| Games | **GameOS only.** OtherOS does not load PS3/PS2/Xbox retail |

## OG Xbox — Cromwell / Xromwell (closest to a PC)

| | |
|---|---|
| CPU | Custom Intel Celeron / Pentium III, **733 MHz**, `i686` |
| RAM | **64 MB** stock. 128 MB RAM upgrade makes Linux usable; stock swaps constantly |
| Boot | **Xromwell.xbe** from a BIOS that already runs unsigned XBEs (softmod you have). **Cromwell** on a modchip can chain the MS BIOS so games still work. Flashing Cromwell **alone** to TSOP **cannot load Xbox games** |
| Distro | Historic: Xebian (Debian), Gentoox, X-DSL. Cromwell itself still CI-builds (XboxDev, 2025-05) |
| Net | On-board 10/100 (`nvnet`). POSIX sockets. VGA possible |
| 1.6 boxes | Later video silicon is picky; fewer distros than 1.0–1.5 |
| Lobby | Compile ping **on the Xbox** or an i686-linux-gnu cross gcc |
| Games | Linux session ≠ System Link. Keep MS BIOS / XBE path for Halo LAN / Insignia |

## PS2 Slim — frno7 Linux 5.4 (real, tiny)

Official **Linux for PlayStation 2** kit (Sony, kernel 2.2) needs the **fat** expansion bay + HDD. Slims have **no** official HDD interface (SCPH-70000+). That kit is not the slim path.

**Current OSS path:** [frno7/linux](https://github.com/frno7/linux) (Linux **5.4**, R5900 o32). Boot:

1. You already have **wLaunchELF** (or uLaunchELF).
2. Drop a prebuilt `vmlinuz` (~4 MB, PAL or NTSC) on USB and **rename it `*.elf`**.
3. Launch that ELF. Video can take **10–20 seconds**.

Wiki **tested slims:** SCPH-70003, 70004, 75004, 77004, **90001**. Expected: 3xxxx–9xxxx + Bravia KDL-22PX300. Need a loader that can start an ELF; that is the same bar as other homebrew.

| | |
|---|---|
| CPU | Emotion Engine **R5900** ~295 MHz fat / ~299 MHz slim, MIPS III + MMI |
| RAM | **32 MB**. Desktop Linux is not realistic |
| Net | **On-board Ethernet is not in the 5.4 kernel yet** ([issue #19](https://github.com/frno7/linux/issues/19)). Use a **USB Ethernet** dongle (AX88179 / D-Link DUB-1312 is documented) or USB Wi-Fi (RT2870, extra RAM patch). Then Dropbear SSH |
| Userland | Gentoo live USB (mipsr5900el). Busybox-class tools. Cross-compile `mipsr5900el-unknown-linux-gnu` |
| Games | Linux is **not** OPL. Discs you own stay in GameOS + OPL/SMB |

For BlkSpace on a slim, **ps2dev ELF** (`ps2-yard-ping`) is still the lighter lobby client. Full PS2 Linux is for Unix on 32 MB, not a second Xbox.

## 10 moves vs GameOS

The yard lists these on `/console.html` as **not Linux | Linux on the box**. Short copy: `docs/features/console-lan.md` §10 moves.

## Pi inside a PS3 Slim?

Mechanical note: [pi-inside-ps3-slim.md](pi-inside-ps3-slim.md). The user HDD bay is a **2.5″ × 9.5 mm** hole. **Zero 2 W** (65×30 mm) is the only official Pi that can close in that bay; **512 MB**, no Ethernet jack, heat. **Pi 5 does not fit the height.** Host BlkSpace on a Pi 5 **next to** the Slim.

## House: Pi hosts BlkSpace

The **broken ASUS Sabertooth PC** is the host: `bun run console:host -- --dev` → `:24442`, lobby, `yard-share`, optional Kai. Other Linux PCs, the Pi (spare), and three Linux consoles are **clients**. Details: [sabertooth-host.md](sabertooth-host.md).

Same Ethernet. Clients check in `box=linux` on the Pi.

| Seats | Together |
|---|---|
| pc1–pc5 + pc6 (Pi host) | Chupathingy with maps you own. Optional xemu/PCSX2 still same-family |
| ps3linux, xboxlinux, ps2linux | Lobby ping + SSH. Not Chupathingy. Not retail System Link until GameOS/BIOS |

`yard-share/house-linux.txt` and `/lan.json` `house`.

## House ping

```bash
cd Code-Companion/artifacts/blkspace/homebrew/linux-yard-ping
make host                          # Pi / x86_64 only
./yard-ping PI 24442 weix homebrew
```

On Cell / i686 / R5900, compile **there**. Same query:

`GET /console.html?who=weix&game=homebrew&box=linux&via=lan`

## What Linux-on-console does not do

- Halo on PS2 or PS3 Linux
- Xbox ↔ PS2 translation
- Replace Kai / Insignia / System Link
- Run the Pi `yard-ping` binary on those CPUs
