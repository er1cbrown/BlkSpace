# Open-source Homegroup (YardGroup)

Your old PC still showing **Homegroup** is Windows 7/8. That UI is gone on **Windows 10**. We do **not** reverse-engineer `homegroup.dll` or dump that box.

Microsoft already published the protocol: **[MS-HGRP](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-hgrp/)**. Ars (2010) noted that grant is under the Open Specification Promise. Implement from the PDF, not from decompiling.

## What Homegroup actually was

| Layer | Spec / standard | What it did |
|---|---|---|
| Invitation on the subnet | [MS-HGRP] + DPWS / WSD | `HomeGroup_Invitation` XML, PIN, owner, GUID |
| Trust / membership | [MS-PPSEC] PeerGroup | Graph of members |
| Name find | [MS-PNRP] | Peer names → IPv6 |
| Files | SMB | Shared libraries |

Full wire-compat with a Win7 Homegroup is that whole stack. Nobody ships a complete OSS PeerGroup clone. The useful open pieces already exist:

- **SMB** — Samba (`yard-share/smb-BlkSpace.conf`)
- **Show up in Win10 Explorer → Network** — [wsdd](https://github.com/christgau/wsdd) / [wsdd-native](https://github.com/gershnik/wsdd-native) (WS-Discovery)

## What BlkSpace ships

PIN + invite + UNC, Homegroup-shaped, house LAN:

```
POST /api/homegroup           → create (returns 10-char PIN)
GET  /api/homegroup           → public invite (no PIN)
POST /api/homegroup/join      → { "pin": "…" }
```

Then on the Win10 laptop: File Explorer `\\HOST\BlkSpace`.

## Bridge: Windows 8 Homegroup → Win10

The old box still runs Homegroup. Win10 cannot join it. The house host **mounts** `\\WIN8\Users` and **re-exports** `\\HOST\Homegroup`.

```bash
# set the Win8 name or IP
HOMEGROUP_WIN8_HOST=192.168.1.50 HOMEGROUP_WIN8_USER=YourWin8Login \
  bun run console:homegroup
```

Then on the host run the printed `mount -t cifs` and append `smb-Homegroup.conf`. Win10 Explorer: `\\SABERTOOTH\Homegroup`.

Win8 ↔ other Win8 PCs still use the Homegroup PIN among themselves. This bridge is SMB only.

## What we will not do

- Decompile Homegroup / PeerGrouping binaries from the old PC
- Turn SMB1 back on for Win10
- Recreate Control Panel → Homegroup on Windows 10 (Microsoft deleted it)
