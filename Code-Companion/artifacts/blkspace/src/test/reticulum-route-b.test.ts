import { describe, expect, it } from "vitest";
import { CONNECTIVITY_ROUTES } from "@/lib/secure-connectivity-routes";
import {
  RNS_INSTALL_HINT,
  RNS_POLICY,
  SPOOL_MAX_BYTES,
  spoolQueueLine,
} from "@/lib/reticulum";
import { skeletonRoutes } from "@/lib/mesh-skeleton";

describe("Route B RNS policy", () => {
  const routeB = CONNECTIVITY_ROUTES.find((r) => r.id === "B");

  it("uses bundled native rns/rnsd, not a Python bridge", () => {
    expect(routeB?.transport.toLowerCase()).toContain("bundled native");
    expect(routeB?.transport.toLowerCase()).not.toContain("python");
    expect(RNS_INSTALL_HINT.toLowerCase()).toContain("do not pip");
    expect(RNS_INSTALL_HINT.toLowerCase()).not.toMatch(/^pip install rns/);
  });

  it("keeps RNS spool off Nostr keys and forbids LXMF / RNode", () => {
    expect(routeB?.localStore.toLowerCase()).toContain(
      "never next to nostr keys",
    );
    expect(routeB?.neverUseFor).toMatch(/Python sidecar/);
    expect(routeB?.neverUseFor).toMatch(/LXMF identity store/);
    expect(routeB?.neverUseFor).toMatch(/RNode serial\/BLE/);
    expect(routeB?.neverUseFor).toMatch(/dest hashes beside keys/);
    expect(RNS_POLICY).toEqual({
      pythonSidecar: false,
      lxmfIdentityStore: false,
      rnodeSerialBle: false,
      destHashesNextToNostrKeys: false,
    });
  });

  it("shows the spool cap on the panel line", () => {
    expect(
      spoolQueueLine({
        spoolRecords: 1,
        spoolDrained: 0,
        spoolBytes: 120,
        spoolMaxBytes: SPOOL_MAX_BYTES,
      }),
    ).toBe(`1 spooled · 0 drained · 120 / ${SPOOL_MAX_BYTES} bytes`);
    expect(spoolQueueLine({})).toBe(
      `0 spooled · 0 drained · 0 / ${SPOOL_MAX_BYTES} bytes`,
    );
  });

  it("stays a parallel route in the mesh skeleton", () => {
    expect(skeletonRoutes().map((r) => r.id)).toEqual(["A", "B", "C"]);
    expect(skeletonRoutes()[1].transport.toLowerCase()).not.toContain("python");
  });
});
