# Documentation — read this if the repo feels overwhelming

BlkSpace has **50+ docs**. Most people only need **one file** from each column:

---

## Pick your path

### I just want to use the app
| Doc | Why |
|-----|-----|
| [`../TIER0_USER.md`](../TIER0_USER.md) | Install on an old laptop — no coding |
| [`../FIRST_RUN.md`](../FIRST_RUN.md) | Recovery phrase & security |
| [`../INSTALL.md`](../INSTALL.md) | Per-OS install steps |

### I'm building or testing
| Doc | Why |
|-----|-----|
| [`../STARTUP.md`](../STARTUP.md) | 3-minute orientation |
| [`TIER0_DEV.md`](TIER0_DEV.md) | Slow laptop dev tips (`dev:tier0`) |
| [`../DEVOPS.md`](../DEVOPS.md) | CI, releases, workflows |
| [`../AGENTS.md`](../AGENTS.md) | AI agent / contributor rules |

### I need the big picture
| Doc | Why |
|-----|-----|
| [`IEEE_PREVIEW_2026-08-27.md`](IEEE_PREVIEW_2026-08-27.md) | **IEEE preview briefing (2026-08-27)** — whole-project packet |
| [`ROADMAP.md`](ROADMAP.md) | **What's done, what's next** (plain English) |
| [`phase-0-status.md`](phase-0-status.md) | Living checklist & M0 progress |
| [`features/use-case-capability-log.md`](features/use-case-capability-log.md) | Campus use cases: Done / Partial / Out of scope |
| [`features/brand-trademark-and-bkspc-rights.md`](features/brand-trademark-and-bkspc-rights.md) | **BlkSpace** mark vs **BKSPC** coin ticker |
| [`features/scale-matrix-complexity-compare.md`](features/scale-matrix-complexity-compare.md) | **Theory of computing + linear algebra scale model** vs competitors |
| [`features/bkspc-university-vision.md`](features/bkspc-university-vision.md) | **BKSPC University** — feed IA, discipline tracks, anti-extraction claim |
| [`theory-of-computing-scale.md`](theory-of-computing-scale.md) | Short entry → scale / space / matrix model |
| [`../FLESHTHEORY.md`](../FLESHTHEORY.md) | Full product theory |
| [`codebase-overview.md`](codebase-overview.md) | Where code lives |
| [`amalgamation-honest-competitive-review.md`](amalgamation-honest-competitive-review.md) | Honest review vs TikTok / IG / Discord / campus apps |

### I'm working on a specific feature
| Topic | Doc |
|-------|-----|
| UI / pages | [`blkspace-ui-system-plan.md`](blkspace-ui-system-plan.md) |
| Tier 0 performance | [`tier0-load-optimization.md`](tier0-load-optimization.md) |
| Hosted native post sync | [`implementation/HOSTED_NATIVE_SYNC.md`](implementation/HOSTED_NATIVE_SYNC.md) |
| Nostr + mesh testing | [`implementation/DEVICE_MESH_TESTING.md`](implementation/DEVICE_MESH_TESTING.md) |
| Reticulum Route B | [`implementation/RETICULUM_INTEGRATION.md`](implementation/RETICULUM_INTEGRATION.md) — bundled native rns/rnsd; no Python sidecar / LXMF / RNode |
| Current topology | [`implementation/CURRENT_TOPOLOGY.md`](implementation/CURRENT_TOPOLOGY.md) — local, hosted, Nostr, Iroh, and Reticulum truth sheet |
| Remediation order | [`implementation/WEIXNET_REMEDIATION.md`](implementation/WEIXNET_REMEDIATION.md) — P0 truth/security fixes before feature expansion |
| WeixNet DevOps simulation | [`implementation/WEIXNET_ROUTE_SIMULATION.md`](implementation/WEIXNET_ROUTE_SIMULATION.md) — deterministic A/B/S scenarios |
| Yard room watch | [`features/yard-room-watch.md`](features/yard-room-watch.md) — Jellyfin / Iroh tickets in Live rooms; no scrape CDNs |
| Hostinger Jellyfin | [`implementation/jellyfin-hostinger/README.md`](implementation/jellyfin-hostinger/README.md) — VPS compose scaffold |
| Mesh skeleton (intra → internet) | [`mesh-perfect-skeleton.md`](mesh-perfect-skeleton.md) |
| Economy / WeixBucks | [`reward-formulas.md`](reward-formulas.md) · [`economy-student-terms.md`](economy-student-terms.md) · [`features/four-pillar-economy.md`](features/four-pillar-economy.md) · [`features/wb-progression-v2.md`](features/wb-progression-v2.md) · [`economy-fast-transparent.md`](economy-fast-transparent.md) |
| IEEE campus use cases | [`IEEE_CONFERENCE_PACK.md`](IEEE_CONFERENCE_PACK.md) (start) · [`features/use-case-beta-yard.md`](features/use-case-beta-yard.md) · [`features/use-case-fisk-finance-ieee.md`](features/use-case-fisk-finance-ieee.md) · [`features/use-case-jimmy-tsu-fashion-ieee.md`](features/use-case-jimmy-tsu-fashion-ieee.md) |
| Finance layer (Solana) | [`tokenomics.md`](tokenomics.md) (**canonical = BKSPC Token-2022 on Solana**) · [`canonical-chain-decision.md`](canonical-chain-decision.md) (**decision record**) · [`finance-l1-strategy.md`](finance-l1-strategy.md) (*superseded in part*) · [`blkbridge.md`](blkbridge.md) · [`blkshi.md`](blkshi.md) |
| Dual-chain notes (optional) | [`features/comparative-multi-chain-prototyping-study.md`](features/comparative-multi-chain-prototyping-study.md) — ERC-20 is canonical; Solana is a prototype |
| Solana / BKSPC (optional prototype) | [`bkspc-tokenomics-policy.md`](bkspc-tokenomics-policy.md) (historical Design 1) · [`bkspc-phase0-phase1-tickets.md`](bkspc-phase0-phase1-tickets.md) · [`bkspc-devnet-mint.md`](bkspc-devnet-mint.md) · [`bkspc-devnet-runbook.md`](bkspc-devnet-runbook.md) · [`solana-blueprint.md`](solana-blueprint.md) |
| Security | [`security-considerations.md`](security-considerations.md) |
| Amalgamation / competitors | [`blkspace-hybrid.md`](blkspace-hybrid.md) (Facebook+IG+Threads · Myspace/Newgrounds) · [`amalgamation-honest-competitive-review.md`](amalgamation-honest-competitive-review.md) · [`amalgamation-use-case-testing.md`](amalgamation-use-case-testing.md) · [`amalgamation-feature-gap-and-mobile-roadmap.md`](amalgamation-feature-gap-and-mobile-roadmap.md) |
| Account recovery | [`campus-account-recovery.md`](campus-account-recovery.md) · [`../FIRST_RUN.md`](../FIRST_RUN.md) |
| Console yard (PS2/PS3/Xbox) | [`features/console-yard.md`](features/console-yard.md) — thin HTML + SMB/FTP/DLNA; maps stay on phone |
| Console LAN (same-family only) | [`features/console-lan.md`](features/console-lan.md) — System Link / XLink / PSP ad-hoc; no Xbox↔PS2 game convert |
| Linux on softmodded boxes | [`features/linux-on-console.md`](features/linux-on-console.md) — PS3 OtherOS, OG Xbox Cromwell, PS2 Slim frno7; 10 GameOS vs Linux moves |
| Pi inside PS3 Slim | [`features/pi-inside-ps3-slim.md`](features/pi-inside-ps3-slim.md) — 2.5″ × 9.5 mm bay; Zero 2 W only; Pi 5 stays outside |
| Sabertooth host | [`features/sabertooth-host.md`](features/sabertooth-host.md) — broken ASUS Sabertooth PC hosts BlkSpace headless |
| Windows 10 share | [`features/windows-share.md`](features/windows-share.md) — no Homegroup; map `\\HOST\BlkSpace` |
| OSS Homegroup | [`features/homegroup-oss.md`](features/homegroup-oss.md) — [MS-HGRP] PIN + SMB, not a Windows decompile |
| Bridge / gap hypotheses | [`features/bridge-gap-hypotheses.md`](features/bridge-gap-hypotheses.md) — Homegroup, /dav, sendme, A1c, quantum |
| Halo / Kai / Insignia research | [`features/already-exists-halo-kai-insignia.md`](features/already-exists-halo-kai-insignia.md) — OpenCE/Chupathingy, PS3 GameOS port, XBSlink, closed Insignia |

### Yard release to students
| Doc | Why |
|-----|-----|
| [`YARD_RELEASE_CHECKLIST.md`](YARD_RELEASE_CHECKLIST.md) | Device B test + `v0.1.0-yard` tag steps |
| [`device-b-m0-results.md`](device-b-m0-results.md) | Full M0 test results template |

---

## What to ignore (unless you need it)

| Folder / file | What it is |
|---------------|------------|
| `weixinfo/` | 98 research exports — background reading, not install docs |
| `docs/archive/` | Old reviews and exports |
| `docs/pitch-*`, `beta-*` | Launch strategy — not for students |
| `THEORY.md` | Investor pitch summary |

---

## Phases (one line each)

| Phase | Meaning |
|-------|---------|
| **0–1** | App boots, auth, feed, SQLite — **done** |
| **2** | Nostr relays, Iroh blobs, and offline paths — **partial; see current topology and Device B sign-off** |
| **3** | Yards, MySpace, rewards polish — **~55–75%** |
| **4** | On-chain finance (**BKSPC on Solana** — settlement, staking, governance; BlkBridge / BLKSHI later) |
| **5** | Scripture NLP, anti-abuse ML, LogosDecks — **not started** |

Details: [`ROADMAP.md`](ROADMAP.md)

---

## Full index

Power users: [`INDEX.md`](INDEX.md) (complete categorized list).