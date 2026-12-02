/**
 * Open-source YardGroup from Microsoft's published HomeGroup spec [MS-HGRP].
 * Not a decompile of Windows. Win10 has no Homegroup Control Panel.
 *
 * https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-hgrp/
 */
const PIN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type YardGroupInvite = {
  wsdType: "YardGroup_Invitation";
  spec: "MS-HGRP-inspired";
  pin: string;
  guidName: string;
  owner: string;
  networkName: string;
  share: string;
  smb: string[];
  createdAt: number;
};

export function generateHomegroupPin(
  bytes?: Uint8Array | number[],
): string {
  const raw =
    bytes && bytes.length >= 10
      ? bytes
      : crypto.getRandomValues(new Uint8Array(10));
  let pin = "";
  for (let i = 0; i < 10; i++) {
    pin += PIN_ALPHABET[Number(raw[i]) % PIN_ALPHABET.length];
  }
  return pin;
}

export function pinsMatch(a: string, b: string): boolean {
  return a.trim().toUpperCase() === b.trim().toUpperCase() && a.trim().length === 10;
}

function guidName(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type HomegroupBridge = {
  win8Host: string;
  win8Share: string;
  mount: string;
  exportName: string;
  cifs: string;
  samba: string;
  win10Unc: string[];
};

export function homegroupBridge(input: {
  win8Host: string;
  win8Share?: string;
  mount?: string;
  exportName?: string;
  linuxHost?: string;
  user?: string;
}): HomegroupBridge {
  const win8Host = String(input.win8Host || "").replace(/^\\\\/, "").split("\\")[0] || "WIN8-PC";
  const win8Share = input.win8Share || "Users";
  const mount = input.mount || "/mnt/homegroup";
  const exportName = input.exportName || "Homegroup";
  const user = input.user || "GUEST";
  const linuxHost = input.linuxHost || "SABERTOOTH";
  const cifs = [
    `sudo mkdir -p ${mount}`,
    `sudo mount -t cifs //${win8Host}/${win8Share} ${mount} \\`,
    `  -o username=${user},vers=2.1,uid=$(id -u),gid=$(id -g),file_mode=0664,dir_mode=0775`,
  ].join("\n");
  const samba = `[${exportName}]
   path = ${mount}
   comment = Windows 8 Homegroup libraries, bridged
   browseable = yes
   read only = yes
   guest ok = yes
`;
  return {
    win8Host,
    win8Share,
    mount,
    exportName,
    cifs,
    samba,
    win10Unc: [`\\\\${linuxHost}\\${exportName}`],
  };
}

export function renderHomegroupBridgeSheet(bridge: HomegroupBridge): string {
  return [
    "BlkSpace Homegroup bridge  (Windows 8 → this host → Windows 10)",
    "",
    "Win8 still has Homegroup. Win10 does not. This host mounts the Win8",
    "libraries over SMB and re-exports them so Win10 maps one UNC.",
    "",
    "1. On the Windows 8 PC",
    "   Control Panel → Homegroup: leave it running (PIN is for other Win8 boxes).",
    "   Control Panel → Network → Private. File and printer sharing ON.",
    "   Note the PC name or IPv4. Homegroup PIN is not the SMB login.",
    "   SMB login = a local Windows 8 user (or Guest if you enabled it).",
    `   Source share: \\\\${bridge.win8Host}\\${bridge.win8Share}`,
    "",
    "2. On the Linux house host (Sabertooth)",
    "   sudo apt install cifs-utils samba",
    bridge.cifs,
    "   # persist in /etc/fstab:",
    `   //${bridge.win8Host}/${bridge.win8Share}  ${bridge.mount}  cifs  username=${"USER"},vers=2.1,guest  0  0`,
    "",
    "   Append this to smb.conf and restart smbd:",
    bridge.samba,
    "",
    "3. Built-in BlkSpace share (prefer this — no Samba)",
    "   Win8 and Win10 File Explorer → Add a network location:",
    "   http://HOST:24442/dav",
    "   or  \\\\HOST@24442\\DavWWWRoot\\dav",
    "   Copy Win8 Homegroup libraries into that folder.",
    "",
    "4. Optional Samba re-export (only if DAV is blocked):",
    "   File Explorer:",
    ...bridge.win10Unc.map((u) => `   ${u}`),
    "",
    "Win8 ↔ Win8 still uses Homegroup PIN among themselves.",
    "Do not enable SMB1 on Win10 for this.",
    "",
  ].join("\n");
}

export function createYardGroupInvite(input: {
  owner?: string;
  networkName?: string;
  smb?: string[];
  share?: string;
}): YardGroupInvite {
  return {
    wsdType: "YardGroup_Invitation",
    spec: "MS-HGRP-inspired",
    pin: generateHomegroupPin(),
    guidName: guidName(),
    owner: String(input.owner || "yard").slice(0, 40),
    networkName: String(input.networkName || "").slice(0, 64),
    share: input.share || "BlkSpace",
    smb: input.smb || [],
    createdAt: Date.now(),
  };
}
