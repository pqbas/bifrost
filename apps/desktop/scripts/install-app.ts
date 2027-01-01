import { $ } from "bun";
import { existsSync } from "node:fs";
import { join } from "node:path";

const built = join(import.meta.dir, "..", "dist", "app.noindex", "Bifrost.app");
const target = "/Applications/Bifrost.app";

if (!existsSync(built)) {
  console.error(`${built} doesn't exist. Run bun run app:build first.`);
  process.exit(1);
}

console.log("\n▸ Installing Bifrost in /Applications");
await $`osascript -e ${'tell application "Bifrost" to quit'}`.quiet().nothrow();
await Bun.sleep(1500);
await $`rm -rf ${target}`;
await $`cp -R ${built} ${target}`;
await $`xattr -dr com.apple.quarantine ${target}`.quiet().nothrow();
await $`open ${target}`;
console.log(`✓ ${target} installed and opened`);
