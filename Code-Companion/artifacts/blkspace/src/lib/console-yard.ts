/** Thin yard for PS2/PS3/OG Xbox. No React, Nostr, or maps. */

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

export function renderLanTxt(
  urls: readonly string[],
  seats: readonly LobbySeat[] = [],
): string {
  return [
    "BlkSpace LAN",
    ...urls.map((url) => `${url}/console.html`),
    ...urls.map((url) => `${url}/yard-share/`),
    "Phone maps: /maps on a modern browser.",
    "Lobby (System Link stays in the game):",
    ...seats.map((seat) => `${seat.who} ${seat.box} ${seat.game}`),
    "",
  ].join("\n");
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
  at: number;
};

export const LOBBY_BOXES = ["ps3", "ps2", "xbox", "linux", "pc"] as const;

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
  if (!/^[A-Za-z0-9_]{1,20}$/.test(who)) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9 :._-]{0,39}$/.test(game)) return null;
  if (!LOBBY_BOXES.includes(box as (typeof LOBBY_BOXES)[number])) return null;
  return { who, game, box, at };
}

export function renderConsoleHtml(
  posts: readonly ConsolePost[],
  urls: readonly string[] = [],
  music: readonly string[] = [],
  seats: readonly LobbySeat[] = [],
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
    .map(
      (seat) => `    <tr>
      <td>${escapeHtml(seat.who)}</td>
      <td>${escapeHtml(seat.box)}</td>
      <td>${escapeHtml(seat.game)}</td>
    </tr>`,
    )
    .join("\n");
  return `<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd">
<html>
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
  <title>BlkSpace console yard</title>
  <style type="text/css">
    body { background: #111; color: #eee; font-family: Arial, sans-serif; margin: 12px; }
    h1 { color: #f97316; font-size: 22px; }
    table { width: 100%; border-collapse: collapse; }
    td { border-bottom: 1px solid #333; padding: 8px; }
    a { color: #38bdf8; }
    h2 { font-size: 16px; color: #fdba74; }
    input, select { background: #222; color: #eee; border: 1px solid #555; }
  </style>
</head>
<body>
  <h1>BlkSpace console yard</h1>
  <p>PS3 browser: this page. Files: <a href="/yard-share/">/yard-share/</a>. PS2 / Xbox: FTP or SMB the same folder. Maps stay on a phone or laptop.</p>
  <p>This page is a lobby. System Link / XLink still runs in the game. BlkSpace does not host or stream the match.</p>
${lan}
  <h2>On the switch</h2>
  <form action="/console.html" method="get">
    <p>
      Name <input type="text" name="who" size="12" maxlength="20">
      Game <input type="text" name="game" size="18" maxlength="40">
      <select name="box">
        <option value="ps3">ps3</option>
        <option value="ps2">ps2</option>
        <option value="xbox">xbox</option>
        <option value="linux">linux (Pi)</option>
        <option value="pc">pc</option>
      </select>
      <input type="submit" value="On the switch">
    </p>
  </form>
  <table>
    <tr><td><b>who</b></td><td><b>box</b></td><td><b>game</b></td></tr>
${lobbyRows || "    <tr><td colspan=\"3\">Nobody listed. Type a System Link title you own.</td></tr>"}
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
        "",
      ].join("\n"),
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
