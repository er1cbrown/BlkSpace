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

export function renderConsoleHtml(posts: readonly ConsolePost[]): string {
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
  </style>
</head>
<body>
  <h1>BlkSpace console yard</h1>
  <p>PS3 browser: this page. PS2 / Xbox: copy files from yard-share over FTP or SMB. Maps stay on a phone or laptop.</p>
  <table>
${rows}
  </table>
  <p><a href="/">Full yard (needs a modern browser)</a></p>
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

export function yardShareFiles(posts: readonly ConsolePost[]): {
  path: string;
  body: string;
}[] {
  const files = [
    { path: "console.html", body: renderConsoleHtml(posts) },
    {
      path: "README.txt",
      body: [
        "BlkSpace console yard-share",
        "",
        "Host this folder on the laptop that runs BlkSpace.",
        "PS3: DLNA this folder, or open http://LAPTOP:24442/console.html",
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
