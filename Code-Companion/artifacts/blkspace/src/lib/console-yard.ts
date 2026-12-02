/** Thin yard for PS2/PS3/OG Xbox. No React, Nostr, or maps. */

import {
  homegroupBridge,
  renderHomegroupBridgeSheet,
} from "./homegroup-oss";

export type ConsolePost = {
  id: string;
  author: string;
  body: string;
  at: number;
};

export const SAMPLE_CONSOLE_POSTS: ConsolePost[] = [
  {
    id: "p1",
    author: "yard",
    body: "BlkSpace is on the laptop. Consoles pull this folder.",
    at: 1_700_000_000_000,
  },
  {
    id: "p2",
    author: "tsu",
    body: "PS3: open the browser to /console.html or play music from DLNA.",
    at: 1_700_000_100_000,
  },
  {
    id: "p3",
    author: "xbox",
    body: "OG Xbox and PS2: FTP or SMB this yard-share folder.",
    at: 1_700_000_200_000,
  },
];

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderPostTxt(post: ConsolePost): string {
  const when = new Date(post.at).toISOString();
  return `${post.author} ${when}\n\n${post.body}\n`;
}

type NetIface = { family: string | number; address: string; internal?: boolean };

/** IPv4 LAN URLs a PS3 can type. Skips loopback and IPv6. */
export function lanHttpUrls(
  ifaces: Record<string, NetIface[] | undefined>,
  port = 24442,
): string[] {
  const urls: string[] = [];
  for (const list of Object.values(ifaces)) {
    for (const row of list || []) {
      const family = String(row.family);
      if (row.internal) continue;
      if (family !== "IPv4" && family !== "4") continue;
      if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(row.address)) continue;
      if (row.address.startsWith("127.")) continue;
      urls.push(`http://${row.address}:${port}`);
    }
  }
  return [...new Set(urls)].sort();
}

/** Windows Explorer UNC for the yard-share. Homegroup is gone; this is SMB. */
export function lanSmbUnc(urls: readonly string[], share = "BlkSpace"): string[] {
  const out: string[] = [];
  for (const url of urls) {
    try {
      const host = new URL(url).hostname;
      if (!host) continue;
      out.push(`\\\\${host}\\${share}`);
    } catch {
      /* skip */
    }
  }
  return [...new Set(out)];
}

export function renderSambaConf(sharePath: string): string {
  return `[global]
   workgroup = WORKGROUP
   server string = BlkSpace yard
   map to guest = Bad User
   # XP / old Win7: uncomment the next two lines (SMB1 is weak; house LAN only)
   # server min protocol = NT1
   # ntlm auth = yes

[BlkSpace]
   path = ${sharePath}
   comment = BlkSpace yard-share (SMB, not Homegroup)
   browseable = yes
   read only = no
   guest ok = yes
   force user = ${process.env.USER || "blkspace"}
   create mask = 0664
   directory mask = 0775
`;
}

export function renderWindowsShareSheet(
  urls: readonly string[],
  sharePath = "yard-share",
): string {
  const unc = lanSmbUnc(urls);
  return [
    "BlkSpace Windows share — built-in WebDAV (no Samba required)",
    "Windows 8 and Windows 10: File Explorer → Add a network location:",
    ...(urls.length
      ? urls.map((url) => `  ${url.replace(/\/$/, "")}/dav`)
      : ["  http://HOST:24442/dav"]),
    "  or Explorer UNC:",
    ...(urls.length
      ? urls.map((url) => {
          try {
            const u = new URL(url);
            return `  \\\\${u.hostname}@${u.port || "80"}\\DavWWWRoot\\dav`;
          } catch {
            return "";
          }
        }).filter(Boolean)
      : ["  \\\\HOST@24442\\DavWWWRoot\\dav"]),
    "",
    "Same folder as /yard-share/. Win8 Homegroup PIN stays on that PC;",
    "copy libraries into this DAV share to bridge Win10.",
    "",
    "Optional Samba (only if you still want \\\\HOST\\BlkSpace):",
    "",
    "Old laptop (XP / Vista / 7) — File Explorer or My Computer address bar:",
    ...(unc.length ? unc.map((row) => `  ${row}`) : ["  \\\\SABERTOOTH\\BlkSpace"]),
    "  XP: Start → Run → that UNC. Map Network Drive if you want a letter.",
    "  Workgroup name: WORKGROUP (not a Homegroup password).",
    "  If XP cannot see it: on the host enable SMB1 (NT1) in smb-BlkSpace.conf.",
    "",
    "Win10 laptop: Settings → Network → Private. File Explorer address bar → UNC.",
    "  Do not look for Homegroup in Control Panel. It is gone.",
    "",
    "This Linux/Mac host (Samba):",
    "  sudo apt install samba",
    "  sudo cp yard-share/smb-BlkSpace.conf /etc/samba/smb.conf.d/",
    "  sudo systemctl restart smbd nmbd",
    `  share path: ${sharePath}`,
    "",
    "Mount a Windows PC share on this host:",
    "  sudo mkdir -p /mnt/windows",
    "  sudo mount -t cifs //WINDOWS-PC/Users /mnt/windows -o guest,vers=3.0",
    "  or: -o username=YOU,vers=3.0",
    "",
    "House LAN only. Guest SMB is not for the public internet.",
    "",
  ].join("\n");
}

export function renderLanTxt(
  urls: readonly string[],
  seats: readonly LobbySeat[] = [],
): string {
  return [
    "BlkSpace LAN",
    ...urls.map((url) => `${url}/console.html`),
    ...urls.map((url) => `${url}/yard-share/`),
    ...lanSmbUnc(urls),
    "Phone maps: /maps on a modern browser.",
    "Old Windows: \\\\HOST\\BlkSpace  (Homegroup does not join Linux)",
    "Lobby (System Link stays in the game):",
    ...seats.map(
      (seat) => `${seat.who} ${seat.box} ${seat.via || "lan"} ${seat.game}`,
    ),
    "Linux on a softmodded box:",
    ...LINUX_ON_BOX.map((row) => `${row.box} ${row.name} ${row.href}`),
    "10 moves (GameOS vs Linux):",
    ...YARD_MOVES.map(
      (row) => `${row.n}. ${row.name} | gameos: ${row.gameos} | linux: ${row.linux}`,
    ),
    `House: ${HOUSE_LINUX.pcs} Linux PCs + ${HOUSE_LINUX.consoles} Linux consoles`,
    ...HOUSE_LINUX.seats.map((s) => `${s.who} ${s.role}`),
    ...HOUSE_LINUX.together,
    "Already exists (outside this repo):",
    ...ALREADY_EXISTS.map((row) => `${row.ask} ${row.href}`),
    "Cannot (we still do not vendor):",
    ...LAN_CANNOT.map((row) => `- ${row.ask}`),
    "",
  ].join("\n");
}

export function renderLanJson(
  urls: readonly string[],
  seats: readonly LobbySeat[] = [],
): string {
  return `${JSON.stringify(
    {
      urls,
      seats,
      stacks: LAN_STACKS.map((stack) => ({
        name: stack.name,
        href: stack.href,
      })),
      smb: lanSmbUnc(urls),
      dav: urls.map((url) => `${url.replace(/\/$/, "")}/dav`),
      ping: "/console.html?who=NAME&game=GAME&box=linux&via=lan",
      linux: LINUX_ON_BOX.map((row) => ({
        box: row.box,
        name: row.name,
        href: row.href,
        cpu: row.cpu,
        ram: row.ram,
        boot: row.boot,
        net: row.net,
        ping: row.ping,
      })),
      cannot: LAN_CANNOT.map((row) => ({ ask: row.ask, why: row.why })),
      house: {
        pcs: HOUSE_LINUX.pcs,
        consoles: HOUSE_LINUX.consoles,
        os: HOUSE_LINUX.os,
        host: HOUSE_LINUX.host,
        seats: HOUSE_LINUX.seats,
        together: HOUSE_LINUX.together,
      },
      already: ALREADY_EXISTS.map((row) => ({
        ask: row.ask,
        what: row.what,
        href: row.href,
        blkspace: row.blkspace,
      })),
      moves: YARD_MOVES.map((row) => ({
        n: row.n,
        name: row.name,
        gameos: row.gameos,
        linux: row.linux,
      })),
    },
    null,
    2,
  )}\n`;
}

export function musicSharePaths(paths: readonly string[]): string[] {
  return paths.filter(
    (rel) =>
      isSafeSharePath(rel) &&
      rel.startsWith("music/") &&
      /\.(mp3|ogg)$/i.test(rel),
  );
}

export type LobbySeat = {
  who: string;
  game: string;
  box: string;
  via: string;
  at: number;
};

export const LOBBY_BOXES = [
  "ps3",
  "ps2",
  "xbox",
  "psp",
  "linux",
  "pc",
] as const;
export const LOBBY_VIAS = ["lan", "xlink", "couch"] as const;

/** Outside stacks we can point at. BlkSpace does not reimplement them. */
export const LAN_STACKS: {
  name: string;
  href: string;
  run: string;
}[] = [
  {
    name: "XLink Kai",
    href: "https://www.teamxlink.co.uk",
    run: "Pi client. Same-family System Link / PSP ad-hoc over LAN or internet. Not OSS.",
  },
  {
    name: "XBSlink",
    href: "https://github.com/seuffert/XBSlink",
    run: "OSS System Link proxy (pcap). PS2/PS3/360 LAN packets. Last release ~2016.",
  },
  {
    name: "xlink-pi",
    href: "https://github.com/src-dev/xlink-pi",
    run: "Pi Wi-Fi bridge + Kai for OG Xbox. Same job as this Pi.",
  },
  {
    name: "Insignia",
    href: "https://insignia.live",
    run: "OG Xbox Live revival. Xbox only. Register the console; we do not host Live.",
  },
  {
    name: "OpenSpy",
    href: "https://openspy.net",
    run: "OSS GameSpy clone. Games that already spoke GameSpy (mostly PC; some consoles).",
  },
  {
    name: "nxdk",
    href: "https://github.com/XboxDev/nxdk",
    run: "OSS Xbox homebrew SDK (sockets). New games, not Halo-on-PS2.",
  },
  {
    name: "ps2dev",
    href: "https://github.com/ps2dev/ps2sdk",
    run: "OSS PS2 homebrew SDK. Same: new games, not Xbox discs.",
  },
  {
    name: "OpenCE / Chupathingy",
    href: "https://github.com/ChupathingyCE/chupathingyce",
    run: "Halo CE decomp port. YOUR maps. Linux/Pi/PC. Not an Xbox ISO→PS2 translator.",
  },
  {
    name: "halo-ce-ps3",
    href: "https://github.com/Mayo1970/halo-ce-ps3",
    run: "Chupathingy on PS3 GameOS (PSL1GHT PKG). Not OtherOS Linux. YOUR Xbox maps.",
  },
];

/** Linux after the box is already softmodded. We ship a POSIX ping, not a jailbreak. */
export const LINUX_ON_BOX: {
  box: string;
  name: string;
  href: string;
  cpu: string;
  ram: string;
  boot: string;
  net: string;
  ping: string;
  games: string;
  run: string;
}[] = [
  {
    box: "ps3",
    name: "PS3 OtherOS / Petitboot",
    href: "https://consolemods.org/wiki/PS3:OtherOS",
    cpu: "Cell 3.2 GHz, PPE + SPEs, ppc64",
    ram: "256 MB XDR for Linux (RSX 256 MB is not system RAM)",
    boot: "CFW you already have (Rebug/Evilnat OtherOS++). Fat always. Slim CECH-20xx/21xx always CFW; CECH-25xx only if minver ≤3.56; CECH-30xx/super-slim need extra hardware (qCFW), not this yard.",
    net: "Built-in Ethernet. Internal Wi-Fi needs Jupiter driver (ported to Linux 6.7). curl/wget exist on Debian.",
    ping: "Native cc on the PS3, or curl the GET. box=linux",
    games: "Retail PS3 stays in GameOS. OtherOS does not load games.",
    run: "2024–2026: Debian 6.4–6.7 on slim (e.g. CECH-2503). Dual-boot Petitboot. Compile linux-yard-ping on Cell.",
  },
  {
    box: "xbox",
    name: "OG Xbox Linux (Cromwell)",
    href: "https://github.com/XboxDev/cromwell",
    cpu: "Intel Celeron / PIII 733 MHz i686",
    ram: "64 MB stock (128 MB helps; stock swaps hard)",
    boot: "Xromwell.xbe from a BIOS that already runs unsigned XBEs, or Cromwell on a modchip (keeps MS BIOS). TSOP-only Cromwell cannot load Xbox games.",
    net: "Built-in 10/100 (nvnet). POSIX sockets. Distros: historic Xebian/Gentoox; Cromwell still built 2025.",
    ping: "Native cc on the Xbox i686, or a 32-bit i686 cross build. box=linux",
    games: "Cromwell does not load Xbox games. Keep MS BIOS / XBE path for System Link / Insignia.",
    run: "Closest to a PC. 1.6 video silicon is picky. Linux session is a 2001 desktop, not Halo.",
  },
  {
    box: "ps2",
    name: "PS2 Slim Linux (frno7 5.4)",
    href: "https://github.com/frno7/linux/wiki/PlayStation-2-Linux-hardware-model-compatibility",
    cpu: "Emotion Engine R5900 ~295–299 MHz, mips o32",
    ram: "32 MB",
    boot: "Official Sony kit is fat + HDD bay only. Slim: rename vmlinuz to .elf and launch from wLaunchELF/USB. Tested SCPH-70003/04, 75004, 77004, 90001.",
    net: "On-board Ethernet driver is not in the 5.4 kernel yet (issue #19). Use a USB Ethernet dongle (e.g. AX88179) or USB Wi-Fi. Then Dropbear SSH / busybox wget.",
    ping: "Cross mipsr5900el or cc on the box. 32 MB: keep the binary tiny. box=linux. ELF homebrew is easier than a full distro.",
    games: "Linux is not OPL. Boot GameOS + OPL/SMB for discs you own.",
    run: "WIP kernel. Gentoo live USB exists. 10–20 s before video. Not a browser/desktop.",
  },
  {
    box: "linux",
    name: "Pi / PC Linux (house host)",
    href: "https://www.raspberrypi.com",
    cpu: "ARM/x86_64",
    ram: "enough",
    boot: "Normal Linux. Hosts :24442.",
    net: "This switch. SMB/FTP/Kai.",
    ping: "make -C homebrew/linux-yard-ping host",
    games: "PCSX2 / xemu / PPSSPP as same-family LAN peers only.",
    run: "Host BlkSpace, Kai, SMB. Check in box=linux.",
  },
];

/** Ten house moves. GameOS/XBE vs Linux-on-the-box. */
export const YARD_MOVES: {
  n: number;
  name: string;
  gameos: string;
  linux: string;
}[] = [
  {
    n: 1,
    name: "Open the lobby",
    gameos: "PS3 browser /console.html. Xbox LinksBoks ?plain=1. Phone if the box has no browser.",
    linux: "Same URL in lynx/curl. Seat box=linux.",
  },
  {
    n: 2,
    name: "FTP / SMB yard-share",
    gameos: "PS3 webMAN FTP. PS2 wLaunchELF/OPL SMB. Xbox FTP. Music in music/.",
    linux: "mount cifs or ftp the Pi. Same folder.",
  },
  {
    n: 3,
    name: "GET check-in",
    gameos: "HTML form or ps2-yard-ping.elf / nxdk XBE. who=weix box=ps2|xbox|ps3",
    linux: "linux-yard-ping compiled on Cell/i686/R5900. box=linux",
  },
  {
    n: 4,
    name: "Same-family System Link",
    gameos: "PS2+PS2, Xbox+Xbox, PSP+PSP. Start LAN in the game you own.",
    linux: "Off. Reboot GameOS/BIOS first.",
  },
  {
    n: 5,
    name: "XLink Kai",
    gameos: "Console is a normal LAN client. Run Kai on the Pi.",
    linux: "Kai still on the Pi. Linux session is not a System Link peer.",
  },
  {
    n: 6,
    name: "Insignia",
    gameos: "OG Xbox only, GameOS, DNS they publish. Register at insignia.live.",
    linux: "Off. Cromwell does not load Xbox Live titles.",
  },
  {
    n: 7,
    name: "Your discs on the Pi share",
    gameos: "OPL SMB (PS2). Do not put ISOs in git.",
    linux: "PS2 Linux is not OPL. Stay in GameOS for discs.",
  },
  {
    n: 8,
    name: "New homebrew",
    gameos: "ps2dev ELF, nxdk XBE. New software, not retail converters.",
    linux: "POSIX C on that CPU. Same GET as yardPingPath.",
  },
  {
    n: 9,
    name: "Linux night",
    gameos: "N/A. Boot OtherOS / Xromwell / vmlinuz.elf with tools you have.",
    linux: "SSH, curl, compile. 32 MB PS2 / 64 MB Xbox / 256 MB PS3.",
  },
  {
    n: 10,
    name: "Pi as another box",
    gameos: "PCSX2 / xemu / PPSSPP join the same family only.",
    linux: "Pi already is Linux. It hosts :24442. It is not an Xbox↔PS2 translator.",
  },
];

/** Asks we will not implement. The yard lists them so roommates stop hunting fake repos. */
export const LAN_CANNOT: { ask: string; why: string }[] = [
  {
    ask: "Play Halo on a PS2 or on PS3 Linux",
    why: "No retail Halo SKU on PS2. PS3 OtherOS is Cell Linux, not GameOS. What exists: OpenCE/Chupathingy on Pi Linux with YOUR maps; Mayo1970 halo-ce-ps3 is GameOS PKG not OtherOS; Generalkidd Nov 2026 PS2 video is an OpenCE proof of concept, not a public engine we vendor.",
  },
  {
    ask: "Translate Xbox ↔ PS2",
    why: "OpenCE recompiles the CE decomp for a new CPU. That is a native port, not an Xbox ISO→Emotion Engine translator. Separate netcodes. Official sixth-gen cross remains CoD 2 Big Red One. PS4→PS5 is Sony dual-build.",
  },
  {
    ask: "Replace Kai / Insignia / System Link",
    why: "OSS stand-in for Kai is XBSlink (pcap, 2016), not a new BlkSpace tunnel. Insignia Live server is closed-source; GitHub only has helpers (insigniaDNS, setup-assistant). We point at them. We do not clone Xbox Live.",
  },
];

/** What already exists outside this repo. We host the directory, not the game files or Live. */
export const ALREADY_EXISTS: {
  ask: string;
  what: string;
  href: string;
  blkspace: string;
}[] = [
  {
    ask: "Halo on Linux",
    what: "Chupathingy / OpenCE: native CE on Windows/Mac/Linux/Android. GPL/AGPL engine. Bring your own maps from a copy you own.",
    href: "https://chupathingy.org",
    blkspace: "Run it on the Pi as box=linux. Do not commit maps.",
  },
  {
    ask: "Halo on PS3",
    what: "Mayo1970/halo-ce-ps3: PSL1GHT GameOS PKG from Chupathingy. Crossplay with PC Chupathingy. Maps from YOUR Xbox disc.",
    href: "https://github.com/Mayo1970/halo-ce-ps3",
    blkspace: "Install their PKG on CFW you have. OtherOS Linux is a different OS and does not run this PKG.",
  },
  {
    ask: "Halo on PS2 Slim",
    what: "Generalkidd Nov 2026 video: OpenCE proof of concept, slow, not a public release of maps. Xbox is ~2.5× CPU and 2× RAM vs PS2.",
    href: "https://www.youtube.com/watch?v=kdh-HD35_oE",
    blkspace: "Watch. We do not vendor that port or Halo data.",
  },
  {
    ask: "Xbox ↔ PS2",
    what: "Does not exist as a disc/netcode translator. OpenCE is a new native binary per CPU. CoD 2 Big Red One is the old official cross.",
    href: "https://github.com/OpenCommunityEdition/OpenCE",
    blkspace: "Same-family LAN only.",
  },
  {
    ask: "Kai clone",
    what: "XBSlink (OSS C# pcap, last ~2016). Kai itself is closed; Linux/Pi packages from Team XLink.",
    href: "https://github.com/seuffert/XBSlink",
    blkspace: "Install on the Pi. via=xlink. We do not reimplement pcap.",
  },
  {
    ask: "Insignia / Live clone",
    what: "insignia.live is the revival (~216 titles). Server closed-source. OSS: insigniaDNS, setup-assistant-release. hawk is an OSS communicator dongle, not Live.",
    href: "https://github.com/insignia-live",
    blkspace: "Register there. Xbox GameOS only.",
  },
];

/** House: broken ASUS Sabertooth PC hosts BlkSpace; others are clients. */
export const HOUSE_LINUX = {
  pcs: 6,
  consoles: 3,
  os: "linux",
  host: {
    who: "sabertooth",
    box: "linux",
    role: "Broken ASUS Sabertooth PC: headless Linux hosts BlkSpace (:24442), yard-share, lobby, optional Kai",
    bind: "127.0.0.1:24442 (BLKSPACE_LAN=1 → 0.0.0.0:24442)",
    board: "ASUS Sabertooth (990FX AM3+ or Z77 LGA1155). Realtek RTL8111 gigabit. No iGPU on 990FX.",
  },
  seats: [
    { who: "sabertooth", box: "linux", role: "HOST: broken Sabertooth + BlkSpace :24442 + yard-share + Kai" },
    { who: "pc1", box: "linux", role: "client: Chupathingy" },
    { who: "pc2", box: "linux", role: "client: Chupathingy" },
    { who: "pc3", box: "linux", role: "client: Chupathingy" },
    { who: "pc4", box: "linux", role: "client: Chupathingy / xemu" },
    { who: "pc5", box: "linux", role: "client: Chupathingy / PCSX2" },
    { who: "pc6", box: "linux", role: "client/spare: Pi (not the host)" },
    { who: "ps3linux", box: "linux", role: "client: OtherOS ping/SSH to Sabertooth" },
    { who: "xboxlinux", box: "linux", role: "client: Cromwell ping/SSH to Sabertooth" },
    { who: "ps2linux", box: "linux", role: "client: frno7 ping to Sabertooth (USB Ethernet)" },
  ] as { who: string; box: string; role: string }[],
  together: [
    "Host is the Sabertooth: bun run console:host -- --dev → http://SABERTOOTH:24442/",
    "Phones open /maps on that URL. Routes and cop pins share this box.",
    "Clients GET /console.html?who=NAME&game=homebrew&box=linux&via=lan on the Sabertooth",
    "FTP/SMB/SSH to the Sabertooth yard-share  (Windows: \\\\SABERTOOTH\\BlkSpace)",
    "Chupathingy on pc1–pc5: YOUR Halo maps",
    "3 console Linux: lobby clients only. Reboot GameOS/BIOS for retail LAN",
    "Pi (pc6) is spare, not required inside the PS3 Slim",
  ],
};

export function renderPiHostSheet(urls: readonly string[]): string {
  const primary = urls[0] || "http://PI:24442";
  return [
    "BlkSpace Sabertooth host",
    `bind ${HOUSE_LINUX.host.bind}`,
    HOUSE_LINUX.host.role,
    "",
    ...urls.flatMap((url) => [
      `${url}/console.html`,
      `${url}/console.html?plain=1`,
      `${url}/lan.json`,
      `${url}/yard-share/`,
    ]),
    ...lanSmbUnc(urls),
    "",
    `Clients: ${primary}/console.html?who=weix&game=homebrew&box=linux&via=lan`,
    ...HOUSE_LINUX.together,
    "",
  ].join("\n");
}
export const LOBBY_TTL_MS = 45 * 60 * 1000;

export function lobbySeatKey(seat: { who: string; box: string }): string {
  return `${seat.box}:${seat.who.toLowerCase()}`;
}

export function parseLobbySeat(
  input: Record<string, string | null | undefined>,
  at = Date.now(),
): LobbySeat | null {
  const who = String(input.who || "")
    .trim()
    .replace(/^@/, "")
    .slice(0, 20);
  const game = String(input.game || "")
    .trim()
    .slice(0, 40);
  const box = String(input.box || "ps3")
    .trim()
    .toLowerCase();
  const via = String(input.via || "lan")
    .trim()
    .toLowerCase();
  if (!/^[A-Za-z0-9_]{1,20}$/.test(who)) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9 :._-]{0,39}$/.test(game)) return null;
  if (!LOBBY_BOXES.includes(box as (typeof LOBBY_BOXES)[number])) return null;
  if (!LOBBY_VIAS.includes(via as (typeof LOBBY_VIAS)[number])) return null;
  return { who, game, box, via, at };
}

/** GET path a PS2/Xbox homebrew can fetch to sit in the lobby. Empty if invalid. */
export function yardPingPath(
  who: string,
  game: string,
  box = "linux",
  via = "lan",
): string {
  const seat = parseLobbySeat({ who, game, box, via });
  if (!seat) return "";
  const q = new URLSearchParams({
    who: seat.who,
    game: seat.game,
    box: seat.box,
    via: seat.via,
  });
  return `/console.html?${q.toString()}`;
}

export function renderConsoleHtml(
  posts: readonly ConsolePost[],
  urls: readonly string[] = [],
  music: readonly string[] = [],
  seats: readonly LobbySeat[] = [],
  plain = false,
): string {
  const rows = posts
    .slice()
    .sort((a, b) => b.at - a.at)
    .map(
      (post) => `    <tr>
      <td valign="top"><b>${escapeHtml(post.author)}</b></td>
      <td>${escapeHtml(post.body)}</td>
    </tr>`,
    )
    .join("\n");
  const lan =
    urls.length === 0
      ? "    <p>Open this page from the laptop LAN. Phone maps stay on /maps.</p>"
      : urls
          .map(
            (url) =>
              `    <p>${escapeHtml(url)}/console.html &nbsp; ${escapeHtml(url)}/yard-share/</p>`,
          )
          .join("\n");
  const tracks = musicSharePaths(music)
    .map(
      (rel) =>
        `    <p><a href="/yard-share/${escapeHtml(rel)}">${escapeHtml(rel.slice("music/".length))}</a></p>`,
    )
    .join("\n");
  const lobbyRows = seats
    .slice()
    .sort((a, b) => b.at - a.at)
    .map((seat) => {
      const leave = `/console.html?leave=1&who=${encodeURIComponent(seat.who)}&box=${encodeURIComponent(seat.box)}`;
      return `    <tr>
      <td>${escapeHtml(seat.who)}</td>
      <td>${escapeHtml(seat.box)}</td>
      <td>${escapeHtml(seat.via || "lan")}</td>
      <td>${escapeHtml(seat.game)}</td>
      <td><a href="${escapeHtml(leave)}">leave</a></td>
    </tr>`;
    })
    .join("\n");
  return `<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd">
<html>
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
${plain ? "" : `  <meta http-equiv="refresh" content="60;url=/console.html">\n`}  <title>BlkSpace console yard</title>
${
  plain
    ? ""
    : `  <style type="text/css">
    body { background: #111; color: #eee; font-family: Arial, sans-serif; margin: 12px; }
    h1 { color: #f97316; font-size: 22px; }
    table { width: 100%; border-collapse: collapse; }
    td { border-bottom: 1px solid #333; padding: 8px; }
    a { color: #38bdf8; }
    h2 { font-size: 16px; color: #fdba74; }
    input, select { background: #222; color: #eee; border: 1px solid #555; }
  </style>
`
}
</head>
<body>
  <h1>BlkSpace console yard</h1>
  <p>PS3 browser: this page. Files: <a href="/yard-share/">/yard-share/</a>. PS2 / Xbox / Windows: FTP or SMB the same folder (Windows Explorer \\\\HOST\\BlkSpace). Homegroup is gone. Maps stay on a phone or laptop.</p>
  <p>This page is a lobby. Same-family LAN only: PS2 with PS2, Xbox with Xbox, PSP ad-hoc with PSP. BlkSpace hosts this directory. The match still runs in XLink, XBSlink, Insignia, or the game.</p>
${lan}
  <h2>On the switch</h2>
  <form action="/console.html" method="get">
    <p>
      Name <input type="text" name="who" size="12" maxlength="20">
      Game <input type="text" name="game" size="18" maxlength="40">
      <select name="box">
        <option value="linux">linux (Pi or OtherOS)</option>
        <option value="ps3">ps3 GameOS</option>
        <option value="ps2">ps2</option>
        <option value="xbox">xbox</option>
        <option value="psp">psp</option>
        <option value="pc">pc</option>
      </select>
      <select name="via">
        <option value="lan">lan (same switch)</option>
        <option value="xlink">xlink (tunnel)</option>
        <option value="couch">couch (one TV)</option>
      </select>
      <input type="submit" value="On the switch">
    </p>
  </form>
  <table>
    <tr><td><b>who</b></td><td><b>box</b></td><td><b>via</b></td><td><b>game</b></td><td></td></tr>
${lobbyRows || "    <tr><td colspan=\"5\">Nobody listed. Type a System Link title you own. Same box family only.</td></tr>"}
  </table>
  <h2>What we can actually run</h2>
  <table>
    <tr><td><b>stack</b></td><td><b>on this house</b></td></tr>
${LAN_STACKS.map(
  (stack) => `    <tr>
      <td><a href="${escapeHtml(stack.href)}">${escapeHtml(stack.name)}</a></td>
      <td>${escapeHtml(stack.run)}</td>
    </tr>`,
).join("\n")}
  </table>
  <h2>House: Sabertooth hosts BlkSpace</h2>
  <p>The broken ASUS Sabertooth PC runs BlkSpace (<code>:24442</code>) headless. Other Linux PCs, the Pi (spare), and three Linux consoles are clients. Halo CE together is Chupathingy on the working PCs.</p>
  <table>
    <tr><td><b>who</b></td><td><b>role</b></td></tr>
${HOUSE_LINUX.seats
  .map(
    (s) =>
      `    <tr><td>${escapeHtml(s.who)}</td><td>${escapeHtml(s.role)}</td></tr>`,
  )
  .join("\n")}
  </table>
  <ul>
${HOUSE_LINUX.together
  .map((line) => `    <li>${escapeHtml(line)}</li>`)
  .join("\n")}
  </ul>
  <h2>10 moves: GameOS vs Linux</h2>
  <p>Softmod talks to the Pi either way. Linux vs GameOS is which OS is running that hour.</p>
  <table>
    <tr><td><b>#</b></td><td><b>move</b></td><td><b>not Linux</b></td><td><b>Linux on the box</b></td></tr>
${YARD_MOVES.map(
  (row) => `    <tr>
      <td>${row.n}</td>
      <td>${escapeHtml(row.name)}</td>
      <td>${escapeHtml(row.gameos)}</td>
      <td>${escapeHtml(row.linux)}</td>
    </tr>`,
).join("\n")}
  </table>
  <h2>Linux on a softmodded box</h2>
  <p>First class: PS3 OtherOS, OG Xbox Cromwell, PS2 Slim vmlinuz.elf. Boot Linux with tools you already have. Then POSIX ping. Retail games stay in GameOS / Xbox BIOS. Notes: <a href="https://github.com/er1cbrown/BlkSpace/blob/main/docs/features/linux-on-console.md">linux-on-console.md</a></p>
  <table>
    <tr><td><b>box</b></td><td><b>linux</b></td><td><b>cpu / ram</b></td><td><b>net / ping</b></td></tr>
${LINUX_ON_BOX.map(
  (row) => `    <tr>
      <td>${escapeHtml(row.box)}</td>
      <td><a href="${escapeHtml(row.href)}">${escapeHtml(row.name)}</a></td>
      <td>${escapeHtml(row.cpu)}; ${escapeHtml(row.ram)}</td>
      <td>${escapeHtml(row.net)} ${escapeHtml(row.ping)}</td>
    </tr>`,
).join("\n")}
  </table>
  <h2>Already exists (research 2026-12)</h2>
  <p>Halo CE decomp ports, XBSlink, and Insignia already exist. BlkSpace hosts this directory. Bring your own maps. No ISO translator.</p>
  <table>
    <tr><td><b>ask</b></td><td><b>what already exists</b></td><td><b>this house</b></td></tr>
${ALREADY_EXISTS.map(
  (row) => `    <tr>
      <td><a href="${escapeHtml(row.href)}">${escapeHtml(row.ask)}</a></td>
      <td>${escapeHtml(row.what)}</td>
      <td>${escapeHtml(row.blkspace)}</td>
    </tr>`,
).join("\n")}
  </table>
  <h2>What this yard does not build</h2>
  <table>
    <tr><td><b>ask</b></td><td><b>why</b></td></tr>
${LAN_CANNOT.map(
  (row) => `    <tr>
      <td>${escapeHtml(row.ask)}</td>
      <td>${escapeHtml(row.why)}</td>
    </tr>`,
).join("\n")}
  </table>
${tracks ? `  <h2>Music</h2>\n${tracks}` : ""}
  <h2>Yard posts</h2>
  <table>
${rows}
  </table>
  <p><a href="/lan.txt">lan.txt</a> &nbsp; <a href="/">Full yard (needs a modern browser)</a></p>
</body>
</html>
`;
}

/** Map hosted `portfolio_posts` rows (or a JSON dump) into console posts. */
export function postsFromRows(
  rows: readonly Record<string, unknown>[],
): ConsolePost[] {
  const posts: ConsolePost[] = [];
  for (const row of rows) {
    const id = String(row.post_uid || row.id || "").trim();
    const author = String(row.author_handle || row.author || "yard").trim();
    const body = String(row.content || row.body || "").trim();
    if (!id || !body) continue;
    const rawAt = row.created_at ?? row.at;
    const at =
      typeof rawAt === "number"
        ? rawAt
        : Date.parse(String(rawAt || "")) || 0;
    posts.push({
      id: id.replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 64),
      author: author.slice(0, 30) || "yard",
      body: body.slice(0, 2000),
      at,
    });
  }
  return posts.sort((a, b) => b.at - a.at).slice(0, 40);
}

export function isSafeSharePath(rel: string): boolean {
  if (!rel || rel.includes("..") || rel.includes("\\") || rel.startsWith("/"))
    return false;
  return (
    /^[A-Za-z0-9._/-]+$/.test(rel) &&
    !rel.split("/").some((part) => !part || part.startsWith("."))
  );
}

export function renderShareIndex(paths: readonly string[]): string {
  const rows = paths
    .filter(isSafeSharePath)
    .sort()
    .map(
      (rel) =>
        `    <tr><td><a href="/yard-share/${escapeHtml(rel)}">${escapeHtml(rel)}</a></td></tr>`,
    )
    .join("\n");
  return `<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd">
<html>
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
  <title>BlkSpace yard-share</title>
  <style type="text/css">
    body { background: #111; color: #eee; font-family: Arial, sans-serif; margin: 12px; }
    h1 { color: #f97316; font-size: 22px; }
    a { color: #38bdf8; }
    td { padding: 6px 0; border-bottom: 1px solid #333; }
  </style>
</head>
<body>
  <h1>yard-share</h1>
  <p><a href="/console.html">Console yard</a>. Drop mp3s in music/. FTP/SMB still work on this folder.</p>
  <table>
${rows || "    <tr><td>Empty. Run bun run console:yard</td></tr>"}
  </table>
</body>
</html>
`;
}

export function yardShareFiles(
  posts: readonly ConsolePost[],
  urls: readonly string[] = [],
): {
  path: string;
  body: string;
}[] {
  const files = [
    { path: "console.html", body: renderConsoleHtml(posts, urls) },
    { path: "lan.txt", body: renderLanTxt(urls) },
    {
      path: "README.txt",
      body: [
        "BlkSpace console yard-share",
        "",
        "Host this folder on the laptop that runs BlkSpace.",
        "PS3: DLNA this folder, or open http://LAPTOP:24442/console.html",
        ...urls.map((url) => `LAN: ${url}/console.html`),
        "PS2 Slim: SMB/UDPFS or FTP (OPL).",
        "OG Xbox: FTP or shared folder.",
        "Do not expect /maps, Nostr, or Iroh on the consoles.",
        "Linux vs GameOS: see linux-vs-gameos.txt and /console.html",
        "House 6 PC + 3 console Linux: see house-linux.txt",
        "MSBD 515 study desk: /ide?program=msbd515  msbd515-outreach.txt",
        "Class files: emp.txt patients.csv visits.csv increased.txt",
        "Windows laptop: windows-homegroup.txt  \\\\HOST\\BlkSpace",
        "Bridge/gap hypotheses: /ide?program=gaps  bridge-gap-hypotheses.txt",
        "",
      ].join("\n"),
    },
    {
      path: "linux-vs-gameos.txt",
      body: [
        "BlkSpace: 10 moves, GameOS vs Linux-on-the-box",
        "",
        ...YARD_MOVES.map(
          (row) =>
            `${row.n}. ${row.name}\n  GameOS: ${row.gameos}\n  Linux:  ${row.linux}\n`,
        ),
        "Cannot: Halo on PS2/PS3 Linux; Xbox↔PS2 translate; replace Kai/Insignia.",
        "",
      ].join("\n"),
    },
    {
      path: "house-linux.txt",
      body: [
        `BlkSpace house: ${HOUSE_LINUX.pcs} Linux PCs + ${HOUSE_LINUX.consoles} Linux consoles`,
        "",
        ...HOUSE_LINUX.seats.map((s) => `${s.who}\t${s.role}`),
        "",
        ...HOUSE_LINUX.together,
        "",
      ].join("\n"),
    },
    {
      path: "emp.txt",
      body: [
        "Alice Smith New-York 75000",
        "Bob Johnson Chicago 120000",
        "Charlie Williams Los-Angeles 95000",
        "Diana Brown Houston 180000",
        "Ethan Jones Phoenix 62000",
        "Fiona Garcia Philadelphia 145000",
        "George Miller San-Diego 88000",
        "Hannah Davis Dallas 210000",
        "Ian Rodriguez Austin 115000",
        "Jessica Martinez San-Jose 165000",
        "",
      ].join("\n"),
    },
    {
      path: "increased.txt",
      body: [
        "Alice Smith New-York 76125.00",
        "Bob Johnson Chicago 121800.00",
        "Charlie Williams Los-Angeles 96425.00",
        "Diana Brown Houston 182700.00",
        "Ethan Jones Phoenix 62930.00",
        "Fiona Garcia Philadelphia 147175.00",
        "George Miller San-Diego 89320.00",
        "Hannah Davis Dallas 213150.00",
        "Ian Rodriguez Austin 116725.00",
        "Jessica Martinez San-Jose 167475.00",
        "",
      ].join("\n"),
    },
    {
      path: "msbd515-outreach.txt",
      body: [
        "Class desk: salaries + diabetes — BlkSpace Homework / ClinYard",
        "/ide?program=msbd515",
        "/clinyard",
        "yard-share/emp.txt + increased.txt",
        "yard-share/patients.csv + visits.csv (class files)",
        "Homework Run cwd is this folder.",
        "Saved run: msbd515-run.txt",
        "",
      ].join("\n"),
    },
    {
      path: "msbd515-run.txt",
      body: [
        "BlkSpace Homework Run — yard-share",
        "emp.txt True lines 10",
        "patients 438 visits 1047",
        "last real A1c, share >= 9 (complete cases)",
        "Medicaid: 14/65 = 22%  missing A1c 3",
        "Medicare: 20/177 = 11%  missing A1c 16",
        "Private: 9/98 = 9%  missing A1c 7",
        "Uninsured: 10/37 = 27%  missing A1c 14",
        "Unknown: 1/8 = 12%  missing A1c 1",
        "",
        "Help Uninsured and Medicaid first. Missing A1c is highest for Uninsured.",
        "This is the house save, not the Canvas upload.",
        "",
      ].join("\n"),
    },
    {
      path: "windows-homegroup.txt",
      body: renderWindowsShareSheet(urls),
    },
    {
      path: "bridge-gap-hypotheses.txt",
      body: [
        "Merged hypotheses from project files (/ide?program=gaps)",
        "H1 windows-share.md + yard-dav.mjs  /dav",
        "H2 sendme-iroh-transfer.md + ieee-features-review.md  Yard no hole-punch",
        "H3 amalgamation-feature-gap…md  WB earn, no cash-out",
        "H4 same doc  stories mock, live not started",
        "H5 msbd515-run.txt  A1c table; no quantum in repo",
        "",
      ].join("\n"),
    },
    {
      path: "homegroup-bridge.txt",
      body: renderHomegroupBridgeSheet(
        homegroupBridge({
          win8Host: "WIN8-PC",
          linuxHost: urls[0] ? new URL(urls[0]).hostname : "SABERTOOTH",
        }),
      ),
    },
    {
      path: "homegroup-oss.txt",
      body: [
        "YardGroup — OSS Homegroup from [MS-HGRP], not a Windows decompile.",
        "Win10 has no Homegroup Control Panel. PIN + SMB is the replacement.",
        "POST /api/homegroup  → create PIN",
        "GET  /api/homegroup  → public invite (no PIN)",
        "POST /api/homegroup/join { pin }",
        "Then File Explorer: \\\\HOST\\BlkSpace",
        "Win8 Homegroup bridge: bun run console:homegroup",
        "  mounts //WIN8/Users → \\\\HOST\\Homegroup for the Win10 laptop.",
        "Explorer Network list: install wsdd (WS-Discovery), not Homegroup.",
        "https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-hgrp/",
        "",
      ].join("\n"),
    },
    {
      path: "smb-BlkSpace.conf",
      body: renderSambaConf(
        process.env.BLKSPACE_SHARE || "/var/lib/blkspace/yard-share",
      ),
    },
  ];
  for (const post of posts) {
    files.push({
      path: `posts/${post.id}.txt`,
      body: renderPostTxt(post),
    });
  }
  return files;
}
