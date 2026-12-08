import { describe, expect, it } from "vitest";
import {
  isSafeSharePath,
  lanHttpUrls,
  lanSmbUnc,
  musicSharePaths,
  parseLobbySeat,
  yardPingPath,
  renderPiHostSheet,
  postsFromRows,
  renderConsoleHtml,
  renderLanJson,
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
    expect(files.some((file) => file.path === "linux-vs-gameos.txt")).toBe(true);
    expect(files.some((file) => file.path === "house-linux.txt")).toBe(true);
    expect(files.some((file) => file.path === "msbd515-outreach.txt")).toBe(
      true,
    );
    expect(files.some((file) => file.path === "emp.txt")).toBe(true);
    expect(files.some((file) => file.path === "increased.txt")).toBe(true);
    expect(files.some((file) => file.path === "msbd515-run.txt")).toBe(true);
    expect(files.some((file) => file.path === "h1bac-run.txt")).toBe(true);
    expect(files.some((file) => file.path === "windows-homegroup.txt")).toBe(
      true,
    );
    expect(files.some((file) => file.path === "smb-BlkSpace.conf")).toBe(true);
    expect(files.some((file) => file.path === "homegroup-oss.txt")).toBe(true);
    expect(files.some((file) => file.path === "homegroup-bridge.txt")).toBe(
      true,
    );
    expect(
      files.some((file) => file.path === "bridge-gap-hypotheses.txt"),
    ).toBe(true);
    expect(
      files.find((file) => file.path === "emp.txt")?.body,
    ).toContain("Jessica Martinez San-Jose 165000");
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
    expect(lanSmbUnc(urls)).toEqual(["\\\\192.168.1.20\\BlkSpace"]);
    const html = renderConsoleHtml(SAMPLE_CONSOLE_POSTS, urls);
    expect(html).toContain("http://192.168.1.20:24442/console.html");
    expect(html).toContain("Homegroup is gone");
    expect(renderLanTxt(urls)).toContain(
      "http://192.168.1.20:24442/yard-share/",
    );
    expect(renderLanTxt(urls)).toContain("\\\\192.168.1.20\\BlkSpace");
    expect(JSON.parse(renderLanJson(urls)).smb).toEqual([
      "\\\\192.168.1.20\\BlkSpace",
    ]);
    expect(JSON.parse(renderLanJson(urls)).dav).toEqual([
      "http://192.168.1.20:24442/dav",
    ]);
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
    expect(
      parseLobbySeat({ who: "weix", game: "COD 4", box: "ps3", via: "xlink" }),
    ).toMatchObject({ who: "weix", game: "COD 4", box: "ps3", via: "xlink" });
    expect(parseLobbySeat({ who: "nope!", game: "x", box: "ps3" })).toBeNull();
    const html = renderConsoleHtml(
      SAMPLE_CONSOLE_POSTS,
      [],
      [],
      [{ who: "weix", game: "COD 4", box: "ps3", via: "lan", at: 1 }],
    );
    expect(html).toContain("On the switch");
    expect(html).toContain("COD 4");
    expect(html).toContain('method="get"');
    expect(html).toContain('http-equiv="refresh"');
    expect(html).toContain("leave=1");
    expect(html).toContain("psp");
    expect(html).toContain("xlink");
    expect(html).toContain("hosts this directory");
    expect(html).toContain("Insignia");
    expect(html).toContain("XBSlink");
    expect(html).toContain("nxdk");
    expect(html).toContain("OpenSpy");
    const json = JSON.parse(renderLanJson(["http://192.168.1.20:24442"], []));
    expect(json.stacks.some((s: { name: string }) => s.name === "XBSlink")).toBe(
      true,
    );
    expect(json.cannot.some((row: { ask: string }) => /Halo/i.test(row.ask))).toBe(
      true,
    );
    expect(json.already.some((row: { ask: string }) => /Chupathingy|Halo on Linux/i.test(row.ask))).toBe(
      true,
    );
    expect(html).toContain("Already exists");
    expect(html).toContain("Chupathingy");
    expect(html).toContain("halo-ce-ps3");
    expect(html).toContain("Linux on a softmodded box");
    expect(html).toContain("OtherOS");
    expect(html).toContain("Cromwell");
    expect(html).toContain("32 MB");
    expect(html).toContain("AX88179");
    expect(json.linux.some((row: { name: string }) => /OtherOS/i.test(row.name))).toBe(
      true,
    );
    const ps2linux = json.linux.find((row: { box: string }) => row.box === "ps2");
    expect(ps2linux.net).toMatch(/issue #19|USB Ethernet/i);
    const xboxlinux = json.linux.find((row: { box: string }) => row.box === "xbox");
    expect(xboxlinux.cpu).toMatch(/733/);
    const ps3linux = json.linux.find((row: { box: string }) => row.box === "ps3");
    expect(ps3linux.ram).toMatch(/256 MB/);
    expect(json.moves).toHaveLength(10);
    expect(json.house.pcs).toBe(6);
    expect(json.house.consoles).toBe(3);
    expect(json.house.host.who).toBe("sabertooth");
    expect(json.house.seats).toHaveLength(10);
    expect(html).toContain("Sabertooth hosts BlkSpace");
    expect(html).toContain("10 moves: GameOS vs Linux");
    expect(html).toContain("Insignia");
    expect(html).toContain("What this yard does not build");
    expect(html).toContain("Translate Xbox");
    expect(renderLanTxt(["http://192.168.1.20:24442"])).toContain(
      "Cannot (we still do not vendor):",
    );
    expect(renderConsoleHtml(SAMPLE_CONSOLE_POSTS, [], [], [], true)).not.toContain(
      "<style",
    );
  });

  it("builds a GET path PS2 homebrew can ping", () => {
    expect(yardPingPath("weix", "homebrew")).toBe(
      "/console.html?who=weix&game=homebrew&box=linux&via=lan",
    );
    expect(yardPingPath("weix", "homebrew", "ps2", "lan")).toBe(
      "/console.html?who=weix&game=homebrew&box=ps2&via=lan",
    );
    expect(yardPingPath("nope!", "x")).toBe("");
  });

  it("prints the Pi as the BlkSpace host", () => {
    const sheet = renderPiHostSheet(["http://192.168.1.20:24442"]);
    expect(sheet).toContain("BlkSpace Sabertooth host");
    expect(sheet).toContain("BLKSPACE_LAN=1");
    expect(sheet).toContain("http://192.168.1.20:24442/console.html");
    expect(sheet).toContain("/maps");
    expect(sheet).toContain("box=linux");
  });
});
