import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  LOBBY_TTL_MS,
  lobbySeatKey,
  parseLobbySeat,
} from "../src/lib/console-yard.ts";

const MAX_SEATS = 24;

/** LAN lobby on disk so a Pi restart keeps the sign-in sheet. Not a game host. */
export function createConsoleLobby({ file } = {}) {
  const seats = new Map();

  function load() {
    if (!file || !existsSync(file)) return;
    try {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      const rows = Array.isArray(raw) ? raw : raw.seats;
      if (!Array.isArray(rows)) return;
      for (const row of rows) {
        const seat = parseLobbySeat(row, Number(row.at) || Date.now());
        if (seat) seats.set(lobbySeatKey(seat), seat);
      }
    } catch {
      // Corrupt file: start empty.
    }
  }

  function save() {
    if (!file) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        JSON.stringify({ seats: [...seats.values()] }, null, 2),
      );
    } catch {
      // Disk full or permissions: keep memory.
    }
  }

  function prune(now = Date.now()) {
    let changed = false;
    for (const [key, seat] of seats) {
      if (now - seat.at > LOBBY_TTL_MS) {
        seats.delete(key);
        changed = true;
      }
    }
    return changed;
  }

  load();
  prune();

  return {
    list() {
      if (prune()) save();
      return [...seats.values()].sort((a, b) => b.at - a.at);
    },
    checkIn(input) {
      const seat = parseLobbySeat(input);
      if (!seat) return null;
      prune();
      seats.set(lobbySeatKey(seat), seat);
      while (seats.size > MAX_SEATS) {
        const oldest = [...seats.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (oldest) seats.delete(oldest[0]);
        else break;
      }
      save();
      return seat;
    },
    leave(input) {
      const who = String(input.who || "")
        .trim()
        .replace(/^@/, "");
      const box = String(input.box || "")
        .trim()
        .toLowerCase();
      if (!who || !box) return false;
      prune();
      const ok = seats.delete(lobbySeatKey({ who, box }));
      if (ok) save();
      return ok;
    },
  };
}
