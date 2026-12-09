# NomadNet project files (Route B, opt-in lane)

**Status:** Shipped 2026-12-09 — bridge, routes, panel, tests
**Lane:** Route B, separate from the native `rnsd` lane
**Not this lane:** licensed media, RNode serial/BLE, sideloading a scraped playlist

How two machines on the same Wi-Fi move **project files** (docs, source zips,
design exports) with NomadNet/LXMF, without turning BlkSpace into a CDN.

---

## Promise (honest)

| You can say | You cannot say |
|-------------|----------------|
| Start the NomadNet inbox, hand the other machine a 32-hex LXMF address, receive the files it attaches. | "BlkSpace runs a public NomadNet node." |
| Paste a NomadNet node address, browse its `/file/` links, pull one into the inbox. | "BlkSpace streams or mirrors a node's library." |
| Files land under the BlkSpace app-data folder on this machine. | "The files sync to other devices." |

---

## Shapes

```
                 native lane (unchanged)          NomadNet lane (opt-in)
Route B  ──►  bundled rns/rnsd  + rncp     ──►  server/nomadnet_bridge.py
              no Python, no LXMF                Python + rns + lxmf, started by hand
```

- Identity: `{app_data}/blkspace/nomadnet/identity`
- LXMF state: `{app_data}/blkspace/nomadnet/lxmf/`
- Inbox: `{app_data}/blkspace/nomadnet/inbox/`
- Never inside `keys/`, never beside Nostr keys.

`{app_data}` is `~/.local/share/blkspace/nomadnet` on Windows/Linux and the
same path under the user home on macOS, matching `room-link.mjs`.

## Bridge commands

| Command | What it does |
|---------|--------------|
| `--probe` | Confirms `rns` and `lxmf` import; prints root + inbox |
| `--serve` | Runs the LXMF delivery identity, saves attachments, prints `{"event":"ready","address":…}` |
| `--list NODE` | Requests `/page/index.mu`, returns the `/file/` links |
| `--fetch NODE NAME` | Requests `/file/NAME`, writes it into the inbox |

Every line on stdout is JSON. RNS log chatter is ignored by `bridgeRows()`.

## Serve behavior

- Announces on start, then once more at +3 s, +12 s, +30 s so a client that
  just joined learns the identity, then every 30 minutes.
  `BLKSPACE_NOMADNET_ANNOUNCE_SECONDS` overrides the steady interval.
- Saves `FIELD_FILE_ATTACHMENTS` under safe file names; collisions get `.1`, `.2`.
- Writes a `message-<hash>.json` receipt with sender, time, title, text, files.
- Keeps running if one message fails to decode.

## HTTP surface

| Method | Path | Body | Result |
|--------|------|------|--------|
| GET | `/api/weixnet/nomadnet` | — | status, address, inbox, file list |
| POST | `/api/weixnet/nomadnet/serve` | `{}` | `{ ok, address }` |
| POST | `/api/weixnet/nomadnet/stop` | `{}` | `{ ok, stopped }` |
| POST | `/api/weixnet/nomadnet/browse` | `{ node }` | `{ ok, node, files }` |
| POST | `/api/weixnet/nomadnet/fetch` | `{ node, file }` | `{ ok, name, bytes, inbox }` |

All are authenticated like the other `/api/weixnet/*` routes and rate limited.

## Refusals

- A node address that is not 32 hex, or a file name with a path separator or
  `..`, is rejected before any process runs.
- The bridge never writes outside the inbox; `safe_name()` strips directories.
- Python missing / `lxmf` missing → 503 with a plain sentence, not a stack trace.
- The native lane's `RNS_POLICY` still reports `pythonSidecar: false`,
  `lxmfIdentityStore: false` — this lane is additive and opt-in.

## Environment

| Variable | Default |
|----------|---------|
| `BLKSPACE_NOMADNET_DIR` | `~/.local/share/blkspace/nomadnet` |
| `BLKSPACE_RNS_CONFIG` | `~/.local/share/reticulum/yard-a` when a config exists |
| `BLKSPACE_PYTHON` | `python` on PATH |
| `BLKSPACE_NOMADNET_ANNOUNCE_SECONDS` | `1800` |

## Code

- `server/nomadnet_bridge.py`
- `server/nomadnet.mjs`
- `server/tests/nomadnet.test.mjs`
- `server/api.mjs` — routes
- `src/lib/reticulum.ts` — client helpers, `NOMADNET_POLICY`
- `src/components/media/ReticulumPanel.tsx` — NomadNet block

Related: [`../implementation/RETICULUM_INTEGRATION.md`](../implementation/RETICULUM_INTEGRATION.md),
[`secure-connectivity-three-routes.md`](secure-connectivity-three-routes.md)
