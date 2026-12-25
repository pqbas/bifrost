import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { inlineScriptHashes, webCsp, withCsp } from "../scripts/csp.js";

const page = `<!doctype html>
<html><head>
<meta charset="utf-8" />
<script>
  document.documentElement.dataset.theme = "dark";
</script>
<script type="module" crossorigin src="/assets/index-abc.js"></script>
</head><body></body></html>`;

describe("web UI CSP", () => {
  test("hashes only inline scripts, exactly as the browser does", () => {
    const body = `\n  document.documentElement.dataset.theme = "dark";\n`;
    expect(inlineScriptHashes(page)).toEqual([`sha256-${createHash("sha256").update(body).digest("base64")}`]);
  });

  test("the meta comes first in <head> and keeps everything same-origin", () => {
    const html = withCsp(page);
    const head = html.slice(html.indexOf("<head>"));
    expect(head.indexOf("Content-Security-Policy")).toBeLessThan(head.indexOf("<script"));
    const csp = webCsp(inlineScriptHashes(page));
    expect(html).toContain(csp);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
    expect(csp).not.toMatch(/\*|https?:/);
  });

  test("refuses a page that already has a CSP or no head", () => {
    expect(() => withCsp(withCsp(page))).toThrow();
    expect(() => withCsp("<html><body></body></html>")).toThrow();
  });
});
