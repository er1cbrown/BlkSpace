#!/usr/bin/env bun
/** Pi host: write yard-share, print LAN URLs. bun run console:host */

import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { lanHttpUrls, renderPiHostSheet } from "../src/lib/console-yard.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT) || 24442;
const urls = lanHttpUrls(networkInterfaces(), port);
const sheet = renderPiHostSheet(urls);
console.log(sheet);

const yard = spawn("bun", ["scripts/console-yard.mjs"], {
  cwd: root,
  stdio: "inherit",
});
yard.on("exit", (code) => {
  if (code) process.exit(code);
  if (!process.argv.includes("--dev")) {
    console.log("Start the host: bun run dev");
    console.log("Or:            bun run console:host -- --dev");
    return;
  }
  const child = spawn("bun", ["scripts/vite-with-env.mjs", "dev"], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      PORT: String(port),
      BLKSPACE_LAN: process.env.BLKSPACE_LAN || "1",
    },
  });
  child.on("exit", (n) => process.exit(n ?? 1));
});
