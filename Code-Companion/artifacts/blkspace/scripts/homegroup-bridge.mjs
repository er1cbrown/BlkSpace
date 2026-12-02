#!/usr/bin/env bun
/** Print Win8 Homegroup → Linux → Win10 SMB bridge. bun run console:homegroup */

import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync, mkdirSync } from "node:fs";
import { lanHttpUrls, lanSmbUnc } from "../src/lib/console-yard.ts";
import {
  homegroupBridge,
  renderHomegroupBridgeSheet,
} from "../src/lib/homegroup-oss.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const urls = lanHttpUrls(networkInterfaces(), Number(process.env.PORT) || 24442);
const linuxHost =
  process.env.BLKSPACE_HOST ||
  (urls[0] ? new URL(urls[0]).hostname : "SABERTOOTH");
const bridge = homegroupBridge({
  win8Host: process.env.HOMEGROUP_WIN8_HOST || "WIN8-PC",
  win8Share: process.env.HOMEGROUP_WIN8_SHARE || "Users",
  user: process.env.HOMEGROUP_WIN8_USER || "Guest",
  linuxHost,
});
const sheet = renderHomegroupBridgeSheet(bridge);
console.log(sheet);
console.log("Win10 also:", ...lanSmbUnc(urls));
const dest = join(root, "yard-share");
mkdirSync(dest, { recursive: true });
writeFileSync(join(dest, "homegroup-bridge.txt"), sheet);
writeFileSync(join(dest, "smb-Homegroup.conf"), bridge.samba);
console.log(join(dest, "homegroup-bridge.txt"));
