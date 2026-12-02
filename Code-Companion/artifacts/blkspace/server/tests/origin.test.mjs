import { describe, expect, test } from "bun:test";
import { originAllowed } from "../auth.mjs";

describe("NIP-98 origin", () => {
  test("localhost and 127.0.0.1 on the same port match", () => {
    expect(
      originAllowed("http://localhost:24442", ["http://127.0.0.1:24442"]),
    ).toBe(true);
    expect(
      originAllowed("http://127.0.0.1:24442", ["http://localhost:24442"]),
    ).toBe(true);
  });

  test("a different port does not match", () => {
    expect(
      originAllowed("http://localhost:24442", ["http://127.0.0.1:3000"]),
    ).toBe(false);
  });
});
