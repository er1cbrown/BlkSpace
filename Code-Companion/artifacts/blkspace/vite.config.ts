import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";
import { cloudApiPlugin } from "./scripts/cloud-api-plugin.mjs";

// Defaults for Windows / `tauri dev` (Unix scripts still override via env).
const rawPort = process.env.PORT ?? "24442";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base: basePath,
  plugins: [
    cloudApiPlugin(),
    react(),
    tailwindcss(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          runtimeErrorOverlay(),
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(
        import.meta.dirname,
        "..",
        "..",
        "attached_assets",
      ),
    },
    dedupe: ["react", "react-dom"],
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "wouter",
      "lucide-react",
      "sonner",
      "next-themes",
      "buffer",
      "bip39",
      "@radix-ui/react-tabs",
      "@radix-ui/react-dialog",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-avatar",
      "@radix-ui/react-slot",
    ],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("@solana") || id.includes("@walletconnect")) {
              return "wallet-vendor";
            }
            if (id.includes("@radix-ui")) return "radix";
            if (id.includes("lucide-react")) return "icons";
            if (id.includes("@tanstack/react-query")) return "query";
            if (id.includes("framer-motion")) return "motion";
            if (id.includes("recharts")) return "charts";
          }
          if (
            id.includes("/src/components/feed/") ||
            id.includes("/src/pages/feed")
          ) {
            return "feed";
          }
          if (id.includes("/src/pages/communities")) {
            return "communities";
          }
          if (id.includes("/src/pages/wallet")) return "wallet";
          if (
            id.includes("/src/pages/audio") ||
            id.includes("/src/lib/audio-mixtapes")
          ) {
            return "audio";
          }
          if (
            id.includes("/src/pages/typeverse") ||
            id.includes("/src/lib/typeverse")
          ) {
            return "typeverse";
          }
          if (id.includes("/src/pages/hub")) return "hub";
          if (
            id.includes("/src/pages/ide") ||
            id.includes("/src/lib/homework-notebook")
          ) {
            return "ide";
          }
        },
      },
    },
  },
  server: {
    port,
    strictPort: true,
    host: process.env.BLKSPACE_LAN === "1" ? "0.0.0.0" : "127.0.0.1",
    proxy: {
      "/api": "http://127.0.0.1:3000",
    },
    allowedHosts:
      process.env.BLKSPACE_LAN === "1"
        ? true
        : ["localhost", "127.0.0.1"],
    fs: {
      strict: true,
    },
    warmup: {
      clientFiles: [
        "./src/main.tsx",
        "./src/App.tsx",
        "./src/pages/feed.tsx",
        "./src/components/layout/AppShell.tsx",
        "./src/hooks/use-feed-data.ts",
      ],
    },
  },
  preview: {
    port,
    host: process.env.BLKSPACE_LAN === "1" ? "0.0.0.0" : "127.0.0.1",
    allowedHosts:
      process.env.BLKSPACE_LAN === "1"
        ? true
        : ["localhost", "127.0.0.1"],
  },
});
