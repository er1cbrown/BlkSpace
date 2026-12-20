# Current BlkSpace / WeixNet Topology

**Status:** Current implementation truth sheet, as of `main` `e498890` (2026-12-20).
This document separates shipped paths from architecture targets so release notes
and IEEE materials do not overstate the system.

## One-line description

BlkSpace is a **local-first campus yard**. The machine that serves the yard
holds the shared page. A second laptop reads that page when both use the same
Turso database. Off the yard, text can go to public Nostr relays and a file can
go by a Sendme ticket. Same-LAN Reticulum is an optional node the page can
start. Native Route B is still a spool. WeixNet is the target umbrella. It is
not one deployed network, and WeixBucks are not a replicated economy.

## Paths that exist

```text
Browser or native client
        │
        ├── this machine: SQLite, browser storage, and yard JSON files
        ├── shared yard: Turso, when TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are set
        ├── host channel: one signed stream on the yard process
        ├── hosted sync: bkspc.app → Turso + Cloudflare media targets
        ├── public Nostr relays (signed events and relay-event store)
        ├── Sendme tickets (CLI). Full native build also has Iroh / iroh-blobs
        ├── link desk: the page starts a local Reticulum node and a Sendme watch
        ├── room link: one short note through rncp, if that node is already up
        └── native Route B: probe plus a local spool (nothing is drained)

Location is not a network path. A local bridge serves a gpsd-shaped fix on
127.0.0.1:2948. With no gpsd, that fix is this computer's Windows location.
Boot does not start the bridge.
```

### Yard host

The dev server is the campus for every browser pointed at it. When Turso is
unset or returns HTTP 503, yard state stays in JSON files on that machine
(`artifacts/blkspace/tmp/`, overridable with `YARD_*_FILE`). Posts, replies,
likes, follows, the room, channels, Connect hands, the hub shelf, the heritage
shelf, the resume, Markets 101, the dollar menu, and photo and audio HTTPS
links use that fallback.

`server/yard-remote.mjs` writes one JSON document per kind into Turso. A second
laptop reads those documents only when it has the same `TURSO_DATABASE_URL` and
`TURSO_AUTH_TOKEN`. A missing database throws 503 and the long-lived yard file
is used. Lesson, hub, heritage, and the dollar menu stay file-only. Rooms
created by the desk stay Turso-only.

The dollar menu publishes three prices and an HTTPS payment link. The yard does
not charge a card. The seller confirms that the dollars arrived.

### Link desk user room

`/blkshi` and `/mesh-test` include one isometric room per handle. The owner
places the furniture. A guest walks in through the front door, one tile at a
time. The door can be locked. The file is `tmp/link-space.json` (override
`LINK_SPACE_FILE`). Turso stores the same document when it is configured.
Capacity is 8. This is not the campus room at `/hub/room`, and walking it does
not send a Reticulum note.

### Host channel

`server/host-channel.mjs` is one signed stream on the process that hosts the
yard. Race progress and scroll lines are frames on that stream. The verse text
stays off the stream. Fan-out is in memory for that process. The 1.5 s race
poll and the 5 s scroll poll remain the backup. Anonymous GET returns 401.
This is not a mesh and it does not leave the host process.

### Hosted sync and Nostr

Native posts still default to `https://bkspc.app` and enter a hosted outbox.
Browser writes use hosted acknowledgement. Recovery restores Nostr keys, not
another device's local database or wallet rows.

Outgoing native posts are signed once and committed to a durable `nostr_outbox`
before any relay is contacted. Retries republish that exact event id. The row
clears only after a relay acknowledges it. Incoming events are stored in
relay and signed-event tables. They are not fully materialized into every
canonical feed entity. Lane choice in `server/weixnet.mjs` sends text to the
first accepting relay among the configured public relays, or leaves text
queued when none answer.

NIP-44 direct messages are not shipped. Sealed yard notes are a separate
browser-key path on the yard host. A cleared browser cannot open the old notes.

### Sendme and Iroh

Files between users use Sendme tickets. The sender stays open until the other
side receives. A CID alone is not durable public storage. The yard server calls
the installed `sendme` binary. It does not vendor that binary. The link desk
can start a clipboard watcher that saves into `Downloads/blkspace-receive`.

Full native builds can also create `blkspace1.` tickets with Iroh / iroh-blobs.
Yard builds omit Iroh. Ticket transfer still needs a live sender or provider.

### Reticulum, three different things

These must not be described as one live mesh.

| Path | What it does | What it does not do |
|---|---|---|
| Native Route B | Tauri probe plus `{app_data}/rns/spool.jsonl`. Bounds are 256 KB, 500 records, 7 days. The panel can show spooled, drained, and bytes. | Does not start `rnsd`, drain the spool, or acknowledge delivery. Drained stays 0. Refuses a Python sidecar. PATH is not searched. Optional `rns-t3` reports capability and sends nothing. |
| Link desk | The page on `/blkshi` and `/mesh-test` starts and stops a local node: `py -3.12 -m RNS.Utilities.rnsd` and `rncp`, config `~/.local/share/reticulum/yard-a`, inbox `~/rns-inbox`, TCP listen 4242. Both stay off until the page asks. | Does not change native Route B. Does not bundle `rnsd`. Does not enable transport for other peers. NomadNet stays a separate opt-in lane. |
| Room link | `POST /api/weixnet/room` hands one note of at most 500 characters to `rncp` when `rnsd` and `rncp` are already on PATH and the yard-a config exists. The receipt stores destination and byte count, not the note. Clinical text is refused. Paths inside a `keys` folder are refused. | Does not start `rnsd`. Does not drain the Tauri spool. Anonymous POST returns 401. |

A same-LAN file transfer was proved beside the app: this PC and a Mac on one
Wi-Fi, AutoInterface, no public relay. Those sessions are stopped. That proof
is not a receipt inside native Route B.

The native lane still refuses LXMF and RNode. The opt-in NomadNet lane may use
Python and LXMF for project files, with its own identity directory, and it
does not change Route B.

### Economy

WeixBucks are a local practice ledger. They are not sold for dollars and they
do not auto-convert. BKSPC settlement stays closed: no funded mint, no mainnet
value, no in-app cash-out. BI9 is a separate undeployed Ethereum ERC-20 and
does not settle WeixBucks.

## Safe claims

- A campus yard on the machine that serves it, shared across laptops when they
  use the same Turso database.
- Nostr-key identity with signed relay interoperability.
- Optional Sendme tickets, and optional Full-build Iroh tickets.
- An optional same-LAN Reticulum node the page can start, and one room note
  when `rncp` is already available.
- A practice economy. BKSPC is not for sale.

## Claims still requiring evidence or implementation

- Fully decentralized or federated town-relay operation.
- Durable Iroh availability without an available provider.
- Native Route B draining the spool over a live link.
- A radio hop past the house (LoRa, RNode, or any mesh beyond one Wi-Fi).
- Replicated or auditable WeixBucks settlement.
- NIP-44 encrypted direct messages.
- A proven three-device offline mesh. Two devices on one Wi-Fi were tested
  beside the app.

## Required release language

Use **“practice economy”**, **“signed Nostr interoperability”**, **“optional
content transfer”**, and **“optional same-LAN note”** until the corresponding
evidence gates pass. A page that can start a local node is not a drained
Route B spool. A compiled transport is not an operational network. A simulated
route is labeled simulation.
