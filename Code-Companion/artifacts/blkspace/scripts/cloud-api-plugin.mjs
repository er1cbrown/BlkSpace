import { loadEnv } from "vite";
import { createApiHandler } from "../server/api.mjs";

/** Same API in development, preview, and the standalone cloud server. */
export function cloudApiPlugin() {
  function install(server) {
    const env = {
      ...process.env,
      ...loadEnv(server.config.mode, server.config.envDir, ""),
    };
    const api = createApiHandler(env, { development: true });
    server.middlewares.use((req, res, next) => {
      const path = req.url?.split("?")[0];
      if (
        path?.startsWith("/api/") ||
        path === "/console.html" ||
        path === "/lan.txt" ||
        path === "/lan.json" ||
        path === "/yard-share" ||
        path?.startsWith("/yard-share/") ||
        path === "/dav" ||
        path?.startsWith("/dav/")
      )
        return api(req, res);
      next();
    });
  }
  return {
    name: "blkspace-cloud-api",
    configureServer: install,
    configurePreviewServer: install,
  };
}
