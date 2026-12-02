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
