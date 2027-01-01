import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolveApiTokenFile } from "@bifrost/shared";

export interface McpConfig {
  bifrostUrl: string;
  webUrl: string;
  token?: () => string | null;
}

function url(value: string | undefined, fallback: string, name: string): string {
  const raw = value?.trim() || fallback;
  try {
    return new URL(raw).href;
  } catch {
    throw new Error(`${name} must be a URL, got ${raw}`);
  }
}

const defaultPort = (u: URL): string => u.port || (u.protocol === "https:" ? "443" : "80");

export function tokenReader(file: string): () => string | null {
  return () => {
    try {
      return readFileSync(file, "utf8").trim() || null;
    } catch {
      return null;
    }
  };
}

export function loadConfig(env: Record<string, string | undefined> = process.env): McpConfig {
  const bifrostUrl = url(env.BIFROST_URL, "http://127.0.0.1:4000", "BIFROST_URL");
  const explicit = env.BIFROST_TOKEN?.trim();
  const file = resolveApiTokenFile({ env, platform: process.platform, home: homedir() }, defaultPort(new URL(bifrostUrl)));
  return {
    bifrostUrl,
    webUrl: url(env.BIFROST_WEB_URL, "http://127.0.0.1:5173", "BIFROST_WEB_URL"),
    token: explicit ? () => explicit : tokenReader(file),
  };
}
