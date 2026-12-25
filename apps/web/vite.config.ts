import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiPort = process.env.BIFROST_PORT ?? "4000";
const apiOrigin = `http://127.0.0.1:${apiPort}`;

function supportDir(env: NodeJS.ProcessEnv, home: string): string {
  if (env.BIFROST_APP_SUPPORT_DIR?.trim()) return env.BIFROST_APP_SUPPORT_DIR.trim();
  if (process.platform === "darwin") return `${home}/Library/Application Support/com.bifrost.desktop`;
  if (process.platform === "win32") return `${env.APPDATA ?? `${home}/AppData/Roaming`}/com.bifrost.desktop`;
  return `${env.XDG_STATE_HOME?.trim() || `${home}/.local/state`}/bifrost`;
}

const apiTokenFile = (): string => process.env.BIFROST_TOKEN_FILE?.trim() || `${supportDir(process.env, homedir())}/tokens/api-${apiPort}.token`;

function readApiTokenOnEveryRequest(): string | null {
  try {
    return readFileSync(apiTokenFile(), "utf8").trim() || null;
  } catch {
    return null;
  }
}

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      onLog(level, log, handler) {
        if (log.code === "MODULE_LEVEL_DIRECTIVE" && log.message.includes("use no memo")) return;
        handler(level, log);
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: apiOrigin,
        changeOrigin: true,
        xfwd: true,
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq, req) => {
            const token = readApiTokenOnEveryRequest();
            if (token) proxyReq.setHeader("x-bifrost-token", token);
            if (req.headers.origin === `http://${req.headers.host}`) proxyReq.setHeader("origin", apiOrigin);
          });
        },
      },
    },
  },
});
