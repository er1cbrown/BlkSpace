# Research: Raspberry Pi that fits inside a PS3 Slim

Checked 2026-12. This is **mechanical packaging** for a Linux host next to GameOS. It is not a jailbreak guide. Do not tap the PS3 PSU unless you already know that supply. Keep the **2.5″ HDD** if you still want GameOS / OtherOS on disk.

Sources: iFixit PS3 Slim HDD guide (drive **&lt; 9.5 mm**), psdevwiki (all retail HDDs are 2.5″), JEDEC 2.5″ (100.0 × 69.85 × 9.5 mm), Raspberry Pi mechanicals (Zero 2 W 65×30, Pi 5 85×56, CM4 55×40×4.7, 3A+ 65×56), PartEGG Slim caddy ~100×85×12 mm.

## The hole that exists without a full teardown

Slim **CECH-20xx / 21xx / 25xx / 30xx**: bottom-front **user HDD bay**. Slide the caddy out (one hidden Phillips). Super Slim (CECH-40xx) is a different side bay; this note is **Slim**.

| Envelope | Size |
|---|---|
| Drive Sony accepts | 2.5″ SATA, **height &lt; 9.5 mm** |
| JEDEC 2.5″ | **100.0 × 69.85 × 9.5 mm** |
| Metal caddy (aftermarket) | ~**100 × 85 × 12 mm** including tray |

That is the only **easy** cavity. Interior air under the Blu-ray drive exists after a full open (people hide **Pico-class** boards there). That is not a BlkSpace host.

## Board vs bay (XY × height)

| Board | Board size | XY in 100×70? | Height vs 9.5 mm | Linux host? | Notes |
|---|---|---|---|---|---|
| **Pi Zero 2 W** | **65 × 30 mm**, ~5 mm PCB | **Yes** (~35 mm spare length, ~40 mm spare width) | **Maybe.** mini-HDMI + micro-USB stick up. Right-angle adapters, **no GPIO header**, sand PCB under 7 mm. Cover may not close with stock plugs | Lite Linux. **512 MB** — weak for full `bun run dev` | **Only official Pi that is a realistic bay candidate** |
| Zero 2 WH (header) | same + 8.5 mm pins | Yes | **No** with header | same | Buy W, not WH, if you try the bay |
| **CM4 / CM4Lite** | **55 × 40 × 4.7 mm** | **Yes** | **Yes** as a bare module | Yes, with RAM SKU | Needs a **thin custom carrier** (USB + 5 V). Official CM4 IO board is **far too big** |
| Pi 3A+ | 65 × 56 × ~8.5–12 mm | XY yes (56 &lt; 70) | **Likely no** — full-size HDMI + USB stack | 512 MB | Same RAM as Zero 2, bigger connectors |
| Pi 4 / Pi 5 | **85 × 56 mm**, USB/Eth ~17 mm+ | XY yes (85 &lt; 100) | **No** — too tall for 9.5 mm, cooler worse | Best host | **Sit beside the Slim** |
| Pico / Pico W / RP2040 Zero | 51 × 21 mm (Pico) | Yes | Yes | **No Linux** | Microcontroller. Used by others as a **modchip**; not BlkSpace. We do not document that |

Zero-shaped clones (Orange Pi Zero 2W, Radxa Zero 3W): same **65 × 30** envelope as Zero 2 W. More RAM on some SKUs; check 2026 stock vs Pi Zero scarcity.

## Power, net, heat (inside)

| | |
|---|---|
| Power | Zero 2 W ~**1.2 W**. Use a **separate 5 V USB** (rear USB or a grommet). Do **not** assume a random 5 V tap on the PS3 PSU is safe |
| Ethernet | Zero 2 W: **no RJ45**. 2.4 GHz Wi-Fi or a **USB Ethernet** dongle (adds height — usually kills the 9.5 mm lid) |
| Heat | Slim already dumps Cell/RSX heat into a 65 mm-tall box. A Pi in the **sealed HDD tunnel** has almost no airflow. Throttle or SD corruption |
| GameOS | Bay Pi **replaces the HDD**. OtherOS + GameOS need that disk. Keep the HDD; put the host **outside** |

## What this house should buy

| Goal | Fit | Buy |
|---|---|---|
| **BlkSpace host for 6 PCs + 3 consoles** | **Outside** the Slim, same switch | **Pi 5 2 GB (~$77.50) or 4 GB (~$110)** + PSU + SD ≈ **$110–160** |
| Something that **closes in the HDD bay** | Zero 2 W, no header, right-angle USB, Wi-Fi only | **$15 list / $25–55 street**, often sold out. **512 MB** = ping/Kai helper, not Vite |
| Thin Linux with more RAM in the bay | **CM4** + custom 2.5″-thin carrier (DIY) | CM4 1–2 GB list has risen with DRAM; plus carrier. Harder than a Pi 5 on the desk |
| Hide a board after full teardown | Pico-class only | Not a BlkSpace host |

**Practical:** Ethernet from the **Slim’s own NIC** (GameOS/OtherOS) plus a **Pi 5 beside it**. Putting Linux *inside* the Slim does not make Halo or Xbox↔PS2 work; it only hides a weak board in a hot 9.5 mm slot.
