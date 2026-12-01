# linux-yard-ping

POSIX GET of the BlkSpace lobby from **Linux already running** on a softmodded box (or the Pi). Same binary as `ps2-yard-ping` `make host`. This folder is the Linux-on-console path.

```
GET /console.html?who=weix&game=homebrew&box=linux&via=lan
```

BlkSpace does not install CFW, OtherOS, Cromwell, or a kernel. You boot Linux with the tools you already have, then run this.

## Build (any Linux with gcc/clang)

```bash
make host
./yard-ping --path weix homebrew
./yard-ping 192.168.1.20 24442 weix homebrew
```

On PS3 OtherOS / Xbox Linux copy the binary (or the `.c`) over Ethernet/USB and compile there if the CPU matches. Cell (PS3) and i386 (OG Xbox) need a **native** compile on that box, or a cross gcc. The Pi/x86_64 host binary will not run on those CPUs.

See `docs/features/linux-on-console.md` for model lists (CECH-20/21/25, SCPH-70xx–90xx, Cromwell vs TSOP).

| Box | Linux | Compile |
|---|---|---|
| Raspberry Pi | Raspberry Pi OS | `make host` here |
| PS3 OtherOS | Debian 6.x / Petitboot, ppc64, 256 MB | `cc` on the PS3 |
| OG Xbox Linux | Cromwell/Xromwell, i686, 64 MB | `cc` on the Xbox |
| PS2 Slim Linux | frno7 5.4 `vmlinuz.elf`, 32 MB; USB Ethernet (on-board NIC not in kernel yet) | mipsr5900el; ELF homebrew is easier |

## After Linux is up

1. Same switch as the Pi (`bun run dev` :24442).
2. `./yard-ping PI_IP 24442 weix homebrew`
3. `/console.html` lists `linux` for 45 minutes.

Retail Halo / System Link still needs GameOS or Xbox BIOS, not this Linux session.
