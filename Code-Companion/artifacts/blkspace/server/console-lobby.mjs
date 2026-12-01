import { parseLobbySeat } from "../src/lib/console-yard.ts";

const TTL_MS = 45 * 60 * 1000;
const MAX_SEATS = 24;

/** In-memory LAN lobby. Not a game host. */
export function createConsoleLobby() {
  const seats = new Map();

  function prune(now = Date.now()) {
    for (const [key, seat] of seats) {
      if (now - seat.at > TTL_MS) seats.delete(key);
    }
  }

  return {
    list() {
      prune();
      return [...seats.values()].sort((a, b) => b.at - a.at);
    },
    checkIn(input) {
      const seat = parseLobbySeat(input);
      if (!seat) return null;
      prune();
      seats.set(`${seat.box}:${seat.who.toLowerCase()}`, seat);
      while (seats.size > MAX_SEATS) {
        const oldest = [...seats.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (oldest) seats.delete(oldest[0]);
        else break;
      }
      return seat;
    },
  };
}
