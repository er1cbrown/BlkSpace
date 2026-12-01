# Console yard (PS2 / PS3 / OG Xbox)

Consoles stay **clients**. BlkSpace stays on the laptop.

## What to run

```bash
cd Code-Companion/artifacts/blkspace
bun run console:yard
bun run dev
```

- PS3 browser: `http://LAPTOP:24442/console.html` (live posts when Turso is set; else sample)
- Same HTML: `http://LAPTOP:24442/api/console.html`
- HTTP files: `http://LAPTOP:24442/yard-share/` (posts + music, HTML 4 index)
- Type the IP from `http://LAPTOP:24442/lan.txt` on the PS3 (also printed on `/console.html`)
- PS2 / Xbox: share `yard-share/` over **SMB** or **FTP**
- PS3 media: mp3s in `yard-share/music/` show on `/console.html` and `/yard-share/`; DLNA still works

## What they get

| Console | Path |
|---|---|
| PS3 Slim | Thin HTML yard + DLNA |
| PS2 Slim | FTP / OPL SMB of `yard-share/posts` |
| OG Xbox | FTP / shared folder |

## What they do not get

`/maps`, Nostr, Iroh, Reticulum, BKSPC. Those stay on phone/laptop.

## Live posts

Default export is the sample feed. To dump real yard posts:

```bash
# JSON dump of portfolio_posts rows:
# [{ "post_uid", "author_handle", "content", "created_at" }, ...]
CONSOLE_YARD_JSON=./data/console-posts.json bun run console:yard

# or a local SQLite copy of the hosted DB:
CONSOLE_YARD_SQLITE=./data/yard.sqlite bun run console:yard
```

## Music (DLNA)

Drop your own mp3s in `yard-share/music/`. Do not commit dumps.

## LAN lobby

On `/console.html` type your name, box (`ps3` / `ps2` / `xbox` / `linux` / `pc`), and a System Link title you own. That list is a **sign-in sheet** on the Pi. It expires in 45 minutes. It does **not** host, stream, or bridge the match. Start the game’s own LAN mode on the same switch.

## XLink / System Link

Same Ethernet switch as the Pi is enough for **game** LAN (XLink Kai, PS2/PS3 System Link, OG Xbox). That traffic is not a BlkSpace identity, Nostr pubkey, or mesh hop. Keep it on the LAN. The Pi Linux box plays Linux games on HDMI; it does not join as a PS3.
