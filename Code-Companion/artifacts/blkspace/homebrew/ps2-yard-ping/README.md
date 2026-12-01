# ps2-yard-ping

New software for a **softmodded PS2**, built with [ps2dev/ps2sdk](https://github.com/ps2dev/ps2sdk). It HTTP-GETs BlkSpace’s lobby:

`/console.html?who=NAME&game=GAME&box=ps2&via=lan`

It does **not** play Xbox or retail PS2 discs. Copy the ELF with FTP/uLaunchELF the same way you already copy homebrew.

## Host (no PS2 toolchain)

```bash
make host
./yard-ping --path weix homebrew    # prints the GET path
./yard-ping 192.168.1.20 24442 weix homebrew
```

`make host` is what CI / a laptop can run. Same query string as `yardPingPath()` in `src/lib/console-yard.ts`.

## PS2 ELF (ps2dev Docker)

```bash
docker pull ps2dev/ps2dev:latest
docker run --rm -v "$PWD":/src -w /src ps2dev/ps2dev make elf
```

`yard-ping.elf` is EE homebrew. Put it on mc0/USB/HDD and run it from uLaunchELF. Full `ps2ip` DHCP still needs the sample IRX set from ps2sdk (`samples/network/tcpip-dhcp`). Wire that in before expecting a live GET from the EE.

## Run

1. BlkSpace on the Pi (`bun run dev`, `:24442`).
2. Softmodded PS2 on the same switch.
3. Host binary or ELF pings the Pi.
4. `/console.html` lists `ps2` + the game name for 45 minutes.
