import { createHash } from "node:crypto";

/**
 * Content-Security-Policy of the web UI the packaged server serves. Tauri's `app.security.csp` only covers the
 * splash it serves itself, so the UI gets this policy as a `<meta>` in the embedded index.html. Everything is
 * same-origin: scripts, styles, fonts, the API and its SSE streams. Inline scripts are allowed only by the hash of
 * the ones present at build time; React sets inline styles through the CSSOM, which `style-src` does not block,
 * and `'unsafe-inline'` covers style attributes from third-party widgets.
 */
export function webCsp(inlineScriptHashes: string[]): string {
  return [
    "default-src 'self'",
    `script-src 'self'${inlineScriptHashes.map((h) => ` '${h}'`).join("")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}

const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;

/** `sha256-…` of every inline `<script>` body, as the browser hashes it (exact text between the tags). */
export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(INLINE_SCRIPT)].map((m) => `sha256-${createHash("sha256").update(m[1] ?? "", "utf8").digest("base64")}`);
}

/** Puts the CSP `<meta>` first in `<head>`, before any script, so it governs the whole page. */
export function withCsp(html: string): string {
  if (/http-equiv=["']?content-security-policy/i.test(html)) throw new Error("index.html already declares a CSP");
  const meta = `<meta http-equiv="Content-Security-Policy" content="${webCsp(inlineScriptHashes(html))}" />`;
  const at = html.search(/<head[^>]*>/i);
  if (at < 0) throw new Error("index.html has no <head>");
  const end = html.indexOf(">", at) + 1;
  return `${html.slice(0, end)}\n    ${meta}${html.slice(end)}`;
}
