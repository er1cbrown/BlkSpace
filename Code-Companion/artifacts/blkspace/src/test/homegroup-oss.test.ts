import { describe, expect, it } from "vitest";
import {
  createYardGroupInvite,
  generateHomegroupPin,
  pinsMatch,
} from "@/lib/homegroup-oss";

describe("YardGroup PIN", () => {
  it("makes a 10-character Homegroup-style PIN", () => {
    const pin = generateHomegroupPin(new Uint8Array(10).fill(3));
    expect(pin).toHaveLength(10);
    expect(pin).toMatch(/^[A-HJ-NP-Z2-9]+$/);
    expect(pinsMatch(pin, pin.toLowerCase())).toBe(true);
    expect(pinsMatch(pin, "WRONGPIN12")).toBe(false);
  });

  it("builds an MS-HGRP-inspired invite, not a Windows dump", () => {
    const invite = createYardGroupInvite({
      owner: "weix",
      smb: ["\\\\192.168.1.20\\BlkSpace"],
    });
    expect(invite.wsdType).toBe("YardGroup_Invitation");
    expect(invite.spec).toBe("MS-HGRP-inspired");
    expect(invite.pin).toHaveLength(10);
    expect(invite.smb[0]).toBe("\\\\192.168.1.20\\BlkSpace");
  });
});
