import { describe, expect, it } from "vitest";
import {
  isSafeSharePath,
  lanHttpUrls,
  musicSharePaths,
  parseLobbySeat,
  postsFromRows,
  renderConsoleHtml,
  renderLanTxt,
  renderPostTxt,
  renderShareIndex,
  SAMPLE_CONSOLE_POSTS,
  yardShareFiles,
} from "@/lib/console-yard";

describe("console yard", () => {
  it("renders HTML 4 a PS3 browser can read, with no module scripts", () => {
    const html = renderConsoleHtml(SAMPLE_CONSOLE_POSTS);
    expect(html).toContain("HTML 4.01");
    expect(html).toContain("BlkSpace console yard");
    expect(html).toContain("PS3");
    expect(html).toContain("FTP or SMB");
    expect(html).not.toContain("type=\"module\"");
    expect(html).not.toContain("maplibre");
  });

  it("writes txt posts and a README for SMB/FTP/DLNA", () => {
    const files = yardShareFiles(SAMPLE_CONSOLE_POSTS);
    expect(files.some((file) => file.path === "console.html")).toBe(true);
    expect(files.some((file) => file.path === "README.txt")).toBe(true);
    expect(files.some((file) => file.path === "posts/p1.txt")).toBe(true);
    expect(files.some((file) => file.path === "lan.txt")).toBe(true);
    expect(renderPostTxt(SAMPLE_CONSOLE_POSTS[0]!)).toContain("laptop");
  });

  it("maps portfolio_posts rows into console posts", () => {
    const posts = postsFromRows([
      {
        post_uid: "legacy:9",
        author_handle: "tsu",
        content: "On the yard.",
        created_at: "2024-01-02T00:00:00.000Z",
      },
      { id: "", content: "" },
    ]);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.id).toBe("legacy:9");
    expect(posts[0]!.author).toBe("tsu");
    expect(posts[0]!.body).toBe("On the yard.");
  });

  it("indexes share files and rejects path escape", () => {
    expect(isSafeSharePath("posts/p1.txt")).toBe(true);
    expect(isSafeSharePath("../secret")).toBe(false);
    const html = renderShareIndex(["posts/p1.txt", "music/x.mp3"]);
    expect(html).toContain("HTML 4.01");
    expect(html).toContain("/yard-share/posts/p1.txt");
    expect(html).not.toContain("type=\"module\"");
  });

  it("lists IPv4 LAN URLs and skips loopback", () => {
    const urls = lanHttpUrls(
      {
        lo0: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
        en0: [{ family: "IPv4", address: "192.168.1.20", internal: false }],
        utun: [{ family: "IPv6", address: "fe80::1", internal: false }],
      },
      24442,
    );
    expect(urls).toEqual(["http://192.168.1.20:24442"]);
    const html = renderConsoleHtml(SAMPLE_CONSOLE_POSTS, urls);
    expect(html).toContain("http://192.168.1.20:24442/console.html");
    expect(renderLanTxt(urls)).toContain(
      "http://192.168.1.20:24442/yard-share/",
    );
  });

  it("links mp3s from music/ on the console page", () => {
    expect(musicSharePaths(["music/loop.mp3", "posts/p1.txt", "../x.mp3"])).toEqual([
      "music/loop.mp3",
    ]);
    const html = renderConsoleHtml(SAMPLE_CONSOLE_POSTS, [], [
      "music/loop.mp3",
    ]);
    expect(html).toContain("/yard-share/music/loop.mp3");
    expect(html).toContain("loop.mp3");
  });

  it("parses a System Link lobby seat for HTML 4 forms", () => {
    expect(parseLobbySeat({ who: "eric", game: "COD 4", box: "ps3" })).toMatchObject(
      { who: "eric", game: "COD 4", box: "ps3" },
    );
    expect(parseLobbySeat({ who: "nope!", game: "x", box: "ps3" })).toBeNull();
    const html = renderConsoleHtml(
      SAMPLE_CONSOLE_POSTS,
      [],
      [],
      [{ who: "eric", game: "COD 4", box: "ps3", at: 1 }],
    );
    expect(html).toContain("On the switch");
    expect(html).toContain("COD 4");
    expect(html).toContain('method="get"');
    expect(html).toContain("does not host or stream");
  });
});
