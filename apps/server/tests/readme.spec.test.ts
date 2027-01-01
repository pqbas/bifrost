import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../../..");
const readme = readFileSync(join(root, "README.md"), "utf8");

const section = (title: string) => readme.split(/^## /m).find((part) => part.startsWith(`${title}\n`)) ?? "";
const flat = (text: string) => text.replace(/[`*]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ");
const bullets = () =>
  section("Features")
    .split(/^- /m)
    .slice(1)
    .map(flat);

describe("README", () => {
  test("the top shows the small logo, a tagline naming AWS and Google Cloud, the demo GIF and its caption, and no broken video link", () => {
    const top = readme.slice(0, readme.indexOf("## Features"));
    const tagline = top.slice(top.indexOf("</h1>")).match(/<p align="center">([^<]*?)<\/p>/)?.[1] ?? "";
    expect({
      taglineNamesAws: /\bAWS\b/.test(tagline),
      taglineNamesGoogleCloud: /Google\s+Cloud/.test(tagline),
      smallLogo: top.includes('<img src="logo.gif" alt="Bifrost logo" width="160">'),
      demoGif: top.includes('<img src="docs/media/demo.gif"') && existsSync(join(root, "docs/media/demo.gif")),
      captionKept: top.includes(
        '<p align="center"><sub>A real run in the Mac app: draw an orders API with API Gateway, Lambda, SQS, DynamoDB, S3 and SNS, then deploy it to AWS with Terraform.</sub></p>',
      ),
      brokenVideoLink: top.includes("user-attachments"),
    }).toEqual({ taglineNamesAws: true, taglineNamesGoogleCloud: true, smallLogo: true, demoGif: true, captionKept: true, brokenVideoLink: false });
  });

  test("Quick start lists Terraform, the AWS CLI (for AWS), the gcloud CLI (for Google Cloud) and the GitHub CLI `gh` (for publishing to GitHub)", () => {
    const text = flat(section("Quick start"));
    const near = (tool: string, use: string) => new RegExp(`(${tool})[^.;]{0,80}(${use})|(${use})[^.;]{0,80}(${tool})`, "i").test(text);
    expect({
      terraform: /Terraform/.test(text),
      awsCliForAws: near("AWS CLI", "\\bAWS\\b"),
      gcloudCliForGoogleCloud: near("gcloud", "Google Cloud"),
      githubCliNamedWithGh: /GitHub CLI/.test(text) && /\bgh\b/.test(text),
      githubCliForPublishing: near("GitHub CLI|\\bgh\\b", "publish"),
    }).toEqual({ terraform: true, awsCliForAws: true, gcloudCliForGoogleCloud: true, githubCliNamedWithGh: true, githubCliForPublishing: true });
  });

  test("Features is only bold-label bullets and covers AWS, Google Cloud, MCP, deploy with a live log, destroy, real state, partial deploys, external services and GitHub", () => {
    const body = section("Features").split("\n").slice(1).filter((line) => line.trim() !== "");
    const text = flat(section("Features"));
    expect({
      onlyBoldLabelBullets: body.length > 0 && body.every((line) => /^(- \*\*[^*]+\*\*|\s+\S)/.test(line)),
      aws: /\bAWS\b/.test(text),
      googleCloud: /Google Cloud/.test(text),
      mcp: /\bMCP\b/.test(text),
      liveLog: /live log/i.test(text),
      destroy: /destroy/i.test(text),
      realState: /(real|actual|live)( cloud)? (state|status)/i.test(text),
      partialDeploy: /partial/i.test(text),
      externalServices: /external service/i.test(text),
      github: /GitHub/.test(text),
    }).toEqual({
      onlyBoldLabelBullets: true, aws: true, googleCloud: true, mcp: true, liveLog: true,
      destroy: true, realState: true, partialDeploy: true, externalServices: true, github: true,
    });
  });

  test("the Features bullet about the AI agent over MCP says that only a person can deploy", () => {
    const agent = bullets().filter((bullet) => /\bMCP\b/.test(bullet)).join(" ");
    expect({
      onlyAPersonDeploys:
        /only (a person|people|you|a human)[^.]{0,40}deploy|(agent|it)\b[^.]{0,30}(can't|cannot|can not|never)[^.]{0,30}deploy|deploy[^.]{0,60}(only (a person|people|you|a human)|(is|are) (yours|up to you))/i.test(agent),
    }).toEqual({ onlyAPersonDeploys: true });
  });

  test("Features says that connections between two clouds are refused", () => {
    const sentences = bullets().flatMap((bullet) => bullet.split(/\.(?:\s|$)/));
    expect({
      crossCloudRefused: sentences.some(
        (s) => /(between|across) (two |the two |different )?clouds|(two|different) clouds|one cloud to (the other|another)/i.test(s) && /refus|reject|block|n't|cannot|never|\bno\b|\bnot\b/i.test(s),
      ),
    }).toEqual({ crossCloudRefused: true });
  });

  test("Supported services has exactly one AWS row (15 services) and one Google Cloud row (13 services)", () => {
    const rows = section("Supported services")
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .slice(2)
      .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()))
      .map(([cloud, services]) => ({ cloud, services: (services ?? "").split(",").map((s) => s.trim()).sort() }))
      .sort((a, b) => (a.cloud ?? "").localeCompare(b.cloud ?? ""));
    const list = (names: string) => names.split(", ").sort();
    expect({ rows }).toEqual({
      rows: [
        { cloud: "AWS", services: list("API Gateway, Lambda, SQS, SNS, EventBridge, Step Functions, DynamoDB, S3, RDS, ElastiCache Redis, EC2, ECS Fargate, Application Load Balancer, Textract, Bedrock") },
        { cloud: "Google Cloud", services: list("API Gateway, Cloud Run, Cloud Functions, Pub/Sub, Eventarc, Workflows, Cloud Scheduler, Firestore, Cloud Storage, Cloud SQL, Memorystore, Cloud Load Balancing, Vertex AI") },
      ],
    });
  });

  test("License names AGPL-3.0-or-later, links LICENSE and LICENSE-COMMERCIAL.md, and no longer mentions Apache-2.0", () => {
    const text = section("License");
    expect({
      agpl: text.includes("AGPL-3.0-or-later"),
      licenseLink: text.includes("](LICENSE)"),
      commercialLink: text.includes("](LICENSE-COMMERCIAL.md)"),
      mentionsApache: /Apache/i.test(readme),
    }).toEqual({ agpl: true, licenseLink: true, commercialLink: true, mentionsApache: false });
  });
});
