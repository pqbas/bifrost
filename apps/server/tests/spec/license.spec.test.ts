import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../../../..");
const read = (file: string) =>
  existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "";
const git = (...args: string[]) => {
  const run = Bun.spawnSync(["git", ...args], { cwd: root });
  return { ok: run.exitCode === 0, out: run.stdout.toString() };
};
const flat = (text: string) => text.replace(/\s+/g, " ").trim();
const missing = (text: string, wanted: Record<string, RegExp>) =>
  Object.entries(wanted)
    .filter(([, pattern]) => !pattern.test(flat(text)))
    .map(([name]) => name);

// sha256 of https://www.gnu.org/licenses/agpl-3.0.txt
const AGPL_SHA256 = "0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0";

const KEPT_NOTICE = {
  awsIcons:
    "Block icons in apps/web/src/canvas/aws-icons/ are the official AWS Architecture Icons, used unmodified under the terms set by Amazon Web Services, Inc. (https://aws.amazon.com/architecture/icons/). AWS and the AWS service names are trademarks of Amazon.com, Inc. or its affiliates. They are not covered by the project license.",
  googleCloudIcons:
    "Block icons in apps/web/src/canvas/gcp-icons/ are the official Google Cloud product icons, used unmodified from the set Google publishes for architecture diagrams (https://cloud.google.com/icons). Google Cloud and the Google Cloud product names are trademarks of Google LLC. They are not covered by the project license.",
  terraform:
    "Bifrost runs the user's own Terraform or OpenTofu binary. Terraform is not bundled or redistributed with Bifrost.",
};

const licenseSection = /^## License[ \t]*\n[\s\S]*?(?=^## |(?![\s\S]))/m;

// Compares with the branch point only while that commit is still Apache licensed,
// so later README edits are not blocked once this change is in main.
function readmeChangedOutsideLicense() {
  const base = git("merge-base", "HEAD", "origin/main");
  if (!base.ok) return false;
  const at = (file: string) => git("show", `${base.out.trim()}:${file}`).out;
  if (!at("LICENSE").includes("Apache License")) return false;
  const rest = (text: string) => text.replace(licenseSection, "").trimEnd();
  return rest(at("README.md")) !== rest(read("README.md"));
}

function manifestLicenses() {
  const files = git("ls-files", "*package.json", "*Cargo.toml", "*tauri.conf.json")
    .out.split("\n")
    .filter(Boolean);
  const declared: Record<string, string> = {};
  for (const file of files) {
    const license = read(file).match(/^\s*"?license"?\s*[:=]\s*"([^"]*)"/m)?.[1];
    if (license !== undefined) declared[file] = license;
  }
  return declared;
}

test("after the relicense every license file says AGPL-3.0-or-later with a commercial option: official AGPL text, only the root package.json declares a license, no missing statements and no file naming Apache as current (all lists empty)", () => {
  const notice = read("NOTICE");
  const section = read("README.md").match(licenseSection)?.[0] ?? "";
  const template = read(".github/pull_request_template.md");
  const commercial = read("LICENSE-COMMERCIAL.md");

  expect({
    licenseSha256: createHash("sha256").update(read("LICENSE")).digest("hex"),
    manifestLicenses: manifestLicenses(),
    noticeMissing: [
      ...missing(notice, { "AGPL-3.0-or-later": /AGPL-3\.0-or-later/ }),
      ...Object.entries(KEPT_NOTICE)
        .filter(([, wording]) => !flat(notice).includes(wording))
        .map(([name]) => `${name} statement with its wording kept`),
    ],
    noticeMentionsApache: /apache/i.test(notice),
    readmeSectionMissing: missing(section, {
      "AGPL-3.0-or-later": /AGPL-3\.0-or-later/,
      "link to LICENSE-COMMERCIAL.md": /\]\((\.\/)?LICENSE-COMMERCIAL\.md\)/,
    }),
    readmeChangedOutsideLicense: readmeChangedOutsideLicense(),
    commercialMissing: missing(commercial, {
      "AGPL-3.0-or-later": /AGPL-3\.0-or-later/,
      "commercial license": /commercial license/i,
      "open an issue": /issue/i,
      'issue title "Commercial license"': /["“`*]Commercial license["”`*]/,
      "maintainer's GitHub profile": /GitHub profile/i,
    }),
    commercialHasPrices: /[$€£]\s?\d|\b\d+\s?(USD|EUR)\b/.test(commercial),
    claMissing: missing(read("CLA.md"), {
      "keep ownership": /\b(own|ownership|copyright)\b/i,
      perpetual: /perpetual/i,
      worldwide: /world-?wide/i,
      irrevocable: /irrevocable/i,
      "royalty-free": /royalty[- ]free/i,
      sublicensable: /sub-?licens/i,
      use: /\buse\b/i,
      modify: /modify/i,
      distribute: /distribute/i,
      "any license": /any (other )?(license|terms)/i,
      commercial: /commercial/i,
      proprietary: /proprietary/i,
    }),
    contributingMissing: missing(read("CONTRIBUTING.md"), {
      "Contributor License Agreement section": /## Contributor License Agreement|^# Contributor License Agreement/i,
      "link to CLA.md": /\]\((\.\/)?CLA\.md\)/,
      "pull request": /pull request/i,
      checkbox: /check ?box/i,
      "maintainer exemption": /maintainer/i,
    }),
    templateHasClaCheckbox: template.split(/\r?\n/).includes("- [ ] I have read CLA.md and agree to it."),
    filesStillNamingApache: git(
      "grep", "--untracked", "-lIiE", "Apache License|Apache-2\\.0|Apache 2\\.0",
      "--", ".", ":!README.md", ":!LICENSE", ":!.features", ":!*.spec.test.ts", ":!bun.lock", ":!*Cargo.lock",
    ).out.split("\n").filter(Boolean),
  }).toEqual({
    licenseSha256: AGPL_SHA256,
    manifestLicenses: { "package.json": "AGPL-3.0-or-later" },
    noticeMissing: [],
    noticeMentionsApache: false,
    readmeSectionMissing: [],
    readmeChangedOutsideLicense: false,
    commercialMissing: [],
    commercialHasPrices: false,
    claMissing: [],
    contributingMissing: [],
    templateHasClaCheckbox: true,
    filesStillNamingApache: [],
  });
});
