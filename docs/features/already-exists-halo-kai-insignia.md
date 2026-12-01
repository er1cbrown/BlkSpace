# Research: Halo on PS2/PS3 Linux, Xbox↔PS2, Kai/Insignia clones

Checked 2026-12. BlkSpace **does not vendor** Halo maps, decomp trees, Live servers, or pcap tunnels. The yard lists these so the house uses the real projects.

## Halo on PS2 / PS3 Linux

| Claim | What actually exists |
|---|---|
| Retail Halo on PS2 | **No SKU.** Bungie never shipped it. Xbox ~2.5× CPU, 2× RAM vs PS2. |
| Halo on PS2 Slim (2026) | [Generalkidd](https://www.youtube.com/watch?v=kdh-HD35_oE) (2026-11-11): **OpenCE proof of concept** video. Slow. Campaign/MP shown. **Not** a public maps drop. Wisevoter: cannot yet play on your own PS2 from a release. |
| Halo on PS3 **Linux** (OtherOS) | **No.** OtherOS is Cell Debian. |
| Halo on PS3 **GameOS** | [Mayo1970/halo-ce-ps3](https://github.com/Mayo1970/halo-ce-ps3): Chupathingy compiled with **PSL1GHT**, `.pkg` on CFW/HEN. **Your** Xbox `maps/` on HDD. Crossplay with PC Chupathingy. Not OtherOS. |
| Halo on Linux (the useful one) | [Chupathingy](https://chupathingy.org) / [OpenCE](https://github.com/OpenCommunityEdition/OpenCE): native CE on **Pi/PC/Android**. Engine is OSS (GPL/AGPL). **You bring maps** from a copy you own. Play on the Pi as `box=linux`. |

OpenCE is a **decomp source port** (Xbox build 2342 → new native binary). It is **not** an Xbox ISO running on the Emotion Engine.

## Xbox ↔ PS2 translate

Does **not** exist as a disc or netcode converter. GitHub trees that claim “Xbox 2 PlayStation full-speed Halo” are fake.

What exists: compile the **same decomp** for another CPU (OpenCE PS4, PS3 PKG, Linux). Each box runs **its** binary plus **your** maps. They are not speaking Xbox System Link to a PS2 Slim OPL session.

Official sixth-gen cross-play remains **Call of Duty 2: Big Red One**. PS4→PS5 is Sony dual-build.

## Kai / Insignia “clones”

| Want | Exists | OSS? | BlkSpace |
|---|---|---|---|
| System Link over internet | [XLink Kai](https://www.teamxlink.co.uk) | **No** (Linux/Pi packages yes) | Run **their** client on the Pi |
| OSS pcap proxy | [XBSlink](https://github.com/seuffert/XBSlink) | Yes, C#, last ~2016 | Clone/install; we do not rewrite pcap |
| Pi + Kai | [xlink-pi](https://github.com/src-dev/xlink-pi) | Scripts | Same job as this Pi |
| OG Xbox Live | [Insignia](https://insignia.live) ~216 titles | **Server closed.** Helpers: [insignia-live](https://github.com/insignia-live) (DNS, setup-assistant) | Register there. Do not clone Live |
| Voice dongle | [hawk](https://github.com/Ryzee119/hawk) | MIT hardware FW | Not a Live server |

System Link still starts **inside the game**.

## House

1. Halo CE you own → Chupathingy on the **Pi** (Linux).
2. Same maps on PS3 CFW → **their** `halo-ce-ps3` PKG (GameOS).
3. Xbox Halo LAN / Live → GameOS + Kai or Insignia.
4. PS2 Slim Halo → watch the POC; do not expect BlkSpace to ship it.

No maps, ISOs, or Live protocol clone in this git.
