#!/usr/bin/env bun
/** Write public/console.html and yard-share/ for PS2/PS3/Xbox clients. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SAMPLE_CONSOLE_POSTS,
  lanHttpUrls,
  postsFromRows,
  yardShareFiles,
} from "../src/lib/console-yard.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const share = join(root, "yard-share");

async function loadPosts() {
  const jsonPath =
    process.env.CONSOLE_YARD_JSON || join(root, "data", "console-posts.json");
  if (existsSync(jsonPath)) {
    const rows = JSON.parse(readFileSync(jsonPath, "utf8"));
    const posts = postsFromRows(Array.isArray(rows) ? rows : rows.posts || []);
    if (posts.length) return posts;
  }
  const sqlitePath = process.env.CONSOLE_YARD_SQLITE;
  if (sqlitePath && existsSync(sqlitePath)) {
    const { Database } = await import("bun:sqlite");
    const db = new Database(sqlitePath, { readonly: true });
    const rows = db
      .query(
        `SELECT post_uid, id, author_handle, content, created_at
         FROM portfolio_posts ORDER BY id DESC LIMIT 40`,
      )
      .all();
    const posts = postsFromRows(rows);
    if (posts.length) return posts;
  }
  return SAMPLE_CONSOLE_POSTS;
}

const files = yardShareFiles(
  await loadPosts(),
  lanHttpUrls(networkInterfaces(), Number(process.env.PORT) || 24442),
);

for (const file of files) {
  const dest =
    file.path === "console.html"
      ? join(root, "public", "console.html")
      : join(share, file.path);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, file.body);
  console.log(dest);
}

mkdirSync(join(share, "music"), { recursive: true });
writeFileSync(
  join(share, "music", "README.txt"),
  "Drop mp3s here for DLNA. Do not put copyrighted dumps in git.\n",
);
