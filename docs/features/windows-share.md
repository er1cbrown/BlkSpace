# Windows 10 laptop ↔ BlkSpace (not Homegroup)

**Homegroup is gone on Windows 10.** Use **BlkSpace WebDAV** (`/dav`) so Win8 and Win10 share the same folder without Samba.

This is a **Tier 0** path: 4–8 GB Win10 laptop, no extra apps. File Explorer only.

## Built-in BlkSpace share (use this)

No Samba. Same `yard-share` folder over WebDAV:

1. Start BlkSpace (`bun run console:host -- --dev`).
2. On Windows 8 or 10: File Explorer → Computer → **Add a network location** →

   `http://HOST:24442/dav`

   Or address bar: `\\HOST@24442\DavWWWRoot\dav`

3. Copy Homegroup libraries from the Win8 PC into that folder. Win10 sees the same files.

## On the Win10 laptop (optional Samba)

1. Wi-Fi or Ethernet on the **same switch** as the Sabertooth / Mac running BlkSpace.
2. Settings → Network → set the profile to **Private**.
3. Optional: Control Panel → Network and Sharing Center → turn on **Network discovery** and **File and printer sharing**.
4. File Explorer address bar (not a browser):

   `\\10.0.0.96\BlkSpace`

   Use the IPv4 from `http://HOST:24442/lan.json` → `smb`.

5. Map network drive if you want a letter (Z:).

Same files as `http://HOST:24442/yard-share/`.

## On the house host (Linux)

```bash
sudo apt install samba
# edit path in yard-share/smb-BlkSpace.conf to the real yard-share directory
sudo cp Code-Companion/artifacts/blkspace/yard-share/smb-BlkSpace.conf /etc/samba/smb.conf.d/blkspace.conf
sudo systemctl restart smbd nmbd
```

Workgroup: **WORKGROUP**. Guest share is for this house LAN only.

Do **not** turn on SMB1 (NT1) for Windows 10. Win10 speaks SMB2/3.

## If Explorer cannot see it

- Ping the host IP.
- Windows firewall on the laptop: allow File and Printer Sharing on Private.
- Host firewall: allow TCP **445** (and 139 if you still use NetBIOS).
- Try IP not hostname: `\\192.168.1.20\BlkSpace`.

## BlkSpace app on that laptop

Tier 0 install is the Yard MSI (`bun run tauri:build:tier0` / GitHub Release). That is the social app. The **folder** is still SMB as above. Both can run; Homegroup is neither.
