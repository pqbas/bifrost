import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, DEPLOY_API, type Diagram, type DiagramNode } from "@bifrost/shared";
import { edge, emptyWorkspace, node } from "../fixtures.js";

const AWS_ACCOUNT = "123456789012";
const GCP = { account: "simulated@example.com", project: "sandbox-project", region: "us-central1" };
const TARGET = { project: GCP.project, region: GCP.region };
const TIMEOUT = 60_000;

interface Run {
  id: string;
  status: string;
  error: string | null;
  adoption?: {
    status: string;
    message: string;
    resources: { address: string; name: string | null; outcome: string; reason: string | null }[];
  } | null;
  plan?: { resources: { address: string; action: string }[] } | null;
}
interface Status {
  run: Run | null;
  deployment: { resources: { address: string }[] } | null;
  busy: boolean;
  sync: { checking: boolean; blocks: { state: string | null }[]; others: unknown[] };
}
interface Entry {
  type: string;
  name: string;
  tags?: Record<string, string>;
}
interface Cloud {
  projects: Record<string, Entry[]>;
  [key: string]: unknown;
}
interface Project {
  id: string;
  folder: string;
  cloud: "aws" | "gcp";
}

let root = "";
let cloudFile = "";
let base = "";
let token = "";
let child: Bun.Subprocess;

async function until<T>(what: string, attempt: () => Promise<T | null>): Promise<T> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const value = await attempt();
    if (value !== null) return value;
    await Bun.sleep(20);
  }
  throw new Error(`timed out waiting for ${what}`);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-adopt-"));
  cloudFile = join(root, "cloud.json");
  const tokenFile = join(root, "api.token");
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = probe;
  await probe.stop(true);
  child = Bun.spawn([process.execPath, resolve(import.meta.dir, "../../src/main.ts")], {
    cwd: root,
    env: {
      PATH: process.env.PATH ?? "",
      HOME: root,
      BIFROST_PORT: String(port),
      BIFROST_PROJECTS_DIR: join(root, "projects"),
      BIFROST_DATA_DIR: join(root, "data"),
      BIFROST_APP_SUPPORT_DIR: join(root, "support"),
      BIFROST_TOKEN_FILE: tokenFile,
      BIFROST_SIMULATED_GITHUB: "1",
      BIFROST_SIMULATED_GITHUB_DIR: join(root, "github"),
      BIFROST_SIMULATED_CLOUD: "1",
      BIFROST_SIMULATED_CLOUD_FILE: cloudFile,
    },
    stdout: "ignore",
    stderr: "inherit",
  });
  base = `http://127.0.0.1:${port}`;
  await until("the server", async () => {
    token = (await Bun.file(tokenFile).text().catch(() => "")).trim();
    if (!token) return null;
    const health = await fetch(`${base}${API.health}`, { headers: { [API_TOKEN_HEADER]: token } }).catch(() => null);
    return health?.ok ? true : null;
  });
}, TIMEOUT);

afterAll(async () => {
  child?.kill("SIGKILL");
  await child?.exited;
  await rm(root, { recursive: true, force: true });
});

async function call<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { [API_TOKEN_HEADER]: token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

const statusOf = (p: Project): Promise<Status> => call(DEPLOY_API.status(p.id));
const stopped = (p: Project): Promise<Status> =>
  until("the run to stop", async () => {
    const status = await statusOf(p);
    return status.run?.status === "running" ? null : status;
  });

const readCloud = async (): Promise<Cloud> => {
  const text = await readFile(cloudFile, "utf8").catch(() => "{}");
  return { projects: {}, ...(JSON.parse(text) as Partial<Cloud>) };
};
const writeCloud = (cloud: Cloud): Promise<void> => writeFile(cloudFile, JSON.stringify(cloud));
const resetSwitches = async (switches: Record<string, unknown> = {}): Promise<void> => writeCloud({ projects: (await readCloud()).projects, ...switches });

const nameOf = (address: string): string => address.split(".")[1]!.replaceAll("_", "-");
const sameResource = (entry: Entry, address: string): boolean => entry.type === address.split(".")[0] && entry.name === nameOf(address);
const entriesOf = async (address: string): Promise<Entry[]> =>
  Object.values((await readCloud()).projects)
    .flat()
    .filter((entry) => sameResource(entry, address));

async function editTags(address: string, edit: (tags: Record<string, string>) => void): Promise<void> {
  const cloud = await readCloud();
  for (const entry of Object.values(cloud.projects).flat()) {
    if (sameResource(entry, address) && entry.tags) edit(entry.tags);
  }
  await writeCloud(cloud);
}

const tracks = (status: Status, address: string): boolean => status.deployment?.resources.some((r) => r.address === address) ?? false;

async function settings(p: Project, reviewPlan: boolean): Promise<void> {
  await call(DEPLOY_API.settings(p.id), "PUT", { profile: "default", region: "us-east-1", reviewPlan, gcp: p.cloud === "gcp" ? TARGET : null });
}

const confirmation = (p: Project) => (p.cloud === "gcp" ? { gcp: GCP } : { account: AWS_ACCOUNT });
const start = (p: Project, body: object = { kind: "deploy" }) => call(DEPLOY_API.start(p.id), "POST", { ...body, ...confirmation(p) });
const approve = (p: Project, runId: string) => call(DEPLOY_API.approve(p.id, runId), "POST", {});

async function deploy(p: Project): Promise<Status & { run: Run }> {
  await start(p);
  return (await stopped(p)) as Status & { run: Run };
}

async function project(name: string, cloud: "aws" | "gcp", nodes: Diagram["nodes"], edges: Diagram["edges"] = []) {
  await resetSwitches();
  const created = await call<{ id: string; folder: string }>(API.projects, "POST", { name });
  const p: Project = { ...created, cloud };
  await call(API.diagram(p.id), "PUT", { ...emptyWorkspace(), nodes, edges });
  await settings(p, true);
  const { run } = await deploy(p);
  const planned = run.plan?.resources.map((r) => r.address) ?? [];
  await call(DEPLOY_API.discard(p.id, run.id), "POST", {});
  await settings(p, false);
  const address = (type: string): string => {
    const found = planned.find((a) => a.startsWith(`${type}.`));
    if (!found) throw new Error(`the plan has no ${type}: ${planned.join(", ")}`);
    return found;
  };
  return { ...p, address };
}

async function leaveOrphans(p: Project, addresses: string[]): Promise<void> {
  await resetSwitches({ loseCreate: addresses });
  const { run } = await deploy(p);
  expect({ earlierRun: run.status }).toEqual({ earlierRun: "failed" });
  await resetSwitches();
}

const adoptedLines = async (p: Project, runId: string): Promise<string[]> =>
  (await call<{ lines: { text: string }[] }>(DEPLOY_API.runLog(p.id, runId))).lines.map((l) => l.text).filter((t) => t.startsWith("Bifrost: adopted "));

test(
  'a Google Cloud API Gateway API left by an earlier run is adopted: the next deploy is "succeeded", adoption.status is "adopted" and the log says it adopted 1 resource and names it',
  async () => {
    const shop = await project("Gcp adopt", "gcp", [node("gw", "gcpApiGateway", "Orders api"), node("be", "cloudRun", "Orders backend")], [edge("gw", "be")]);
    const api = shop.address("google_api_gateway_api");
    await leaveOrphans(shop, [api]);

    const { run } = await deploy(shop);
    const resource = `API Gateway API "${nameOf(api)}"`;
    expect({ status: run.status, error: run.error, adoption: run.adoption?.status, message: run.adoption?.message }).toEqual({
      status: "succeeded",
      error: null,
      adoption: "adopted",
      message: `Bifrost adopted 1 resource left by an earlier run: ${resource}.`,
    });
    expect({ log: await adoptedLines(shop, run.id) }).toEqual({ log: [`Bifrost: adopted 1 resource left by an earlier run: ${resource}.`] });
  },
  TIMEOUT,
);

test(
  "an adopted AWS IAM role is tracked like any other: in deployment.resources, no orphan in the cloud check, no import block in the shown Terraform or code/, no adoption on redeploy and removed by destroy",
  async () => {
    const shop = await project("Aws adopt", "aws", [node("adoptfn", "lambda", "Adopt worker")]);
    const role = shop.address("aws_iam_role");
    await leaveOrphans(shop, [role]);

    const adopted = await deploy(shop);
    expect({ status: adopted.run.status, adoption: adopted.run.adoption?.status }).toEqual({ status: "succeeded", adoption: "adopted" });
    expect({ roleInDeployment: tracks(adopted, role) }).toEqual({ roleInDeployment: true });

    await call(`/api/projects/${shop.id}/deploy/check`, "POST");
    const { sync } = await until("the cloud check", async () => {
      const status = await statusOf(shop);
      return status.sync.checking ? null : status;
    });
    expect({ orphanBlocks: sync.blocks.filter((b) => b.state === "outside_state").length, others: sync.others }).toEqual({ orphanBlocks: 0, others: [] });

    const shown = JSON.stringify(await call(API.terraform(shop.id)));
    const files = (await readdir(join(shop.folder, "code"), { recursive: true, withFileTypes: true }).catch(() => [])).filter((f) => f.isFile());
    const texts = await Promise.all(files.map((f) => readFile(join(f.parentPath, f.name), "utf8")));
    const importBlock = /import\s*\{(\\n|\s)*(to|id)\s*=/;
    expect({ shownTerraform: importBlock.test(shown), code: texts.some((t) => importBlock.test(t)) }).toEqual({ shownTerraform: false, code: false });

    const again = await deploy(shop);
    expect({ redeploy: again.run.status, redeployAdoption: again.run.adoption ?? null }).toEqual({ redeploy: "succeeded", redeployAdoption: null });

    await start(shop, { kind: "destroy", confirm: "destroy" });
    const destroyed = await stopped(shop);
    expect({ destroy: destroyed.run?.status, roleInCloud: (await entriesOf(role)).length }).toEqual({ destroy: "succeeded", roleInCloud: 0 });
  },
  TIMEOUT,
);

test(
  'an older IAM role with the project slug and no BifrostProjectId, created by a kept failed run, is adopted (adoption.status "adopted")',
  async () => {
    const shop = await project("Older adopt", "aws", [node("olderfn", "lambda", "Older worker")]);
    const role = shop.address("aws_iam_role");
    await leaveOrphans(shop, [role]);
    await editTags(role, (tags) => delete tags.BifrostProjectId);

    const { run } = await deploy(shop);
    expect({ status: run.status, error: run.error, adoption: run.adoption?.status }).toEqual({ status: "succeeded", error: null, adoption: "adopted" });
  },
  TIMEOUT,
);

test(
  'an IAM role with another project\'s id is rejected as "other_project" and one without tags as "not_proven", each with its exact run.error and left out of the state',
  async () => {
    const shop = await project("Foreign role", "aws", [node("foreignfn", "lambda", "Foreign worker")]);
    const role = shop.address("aws_iam_role");
    await leaveOrphans(shop, [role]);
    const advice = "If you don't need it, delete it in AWS. If you do, change its name in the diagram. Then deploy again.";
    const resource = `IAM role "${nameOf(role)}"`;
    const cases: [string, (tags: Record<string, string>) => void, string][] = [
      [
        "other_project",
        (tags) => (tags.BifrostProjectId = "another-project"),
        `${resource} already exists in AWS and belongs to another Bifrost project, so Bifrost didn't adopt it. ${advice} Nothing was adopted.`,
      ],
      [
        "not_proven",
        (tags) => Object.keys(tags).forEach((key) => delete tags[key]),
        `${resource} already exists in AWS, and Bifrost can't prove that it created it. ${advice} Nothing was adopted.`,
      ],
    ];
    for (const [reason, edit, error] of cases) {
      await editTags(role, edit);
      const after = await deploy(shop);
      expect({
        status: after.run.status,
        error: after.run.error,
        adoption: after.run.adoption?.status,
        reason: after.run.adoption?.resources[0]?.reason,
        tracked: tracks(after, role),
      }).toEqual({ status: "failed", error, adoption: "rejected", reason, tracked: false });
    }
  },
  TIMEOUT,
);

test(
  'an IAM role that could be adopted plus an S3 bucket with a fixed bucketName: nothing is adopted (outcomes "not_adopted") and run.error names only the bucket as an unsupported type',
  async () => {
    const bucket = { ...node("fixedbucket", "s3", "Fixed files"), properties: { kind: "s3", bucketName: "adopt-fixed-bucket" } } as DiagramNode;
    const shop = await project("All or nothing", "aws", [node("mixfn", "lambda", "Mixed worker"), bucket]);
    const role = shop.address("aws_iam_role");
    await leaveOrphans(shop, [role, shop.address("aws_s3_bucket")]);

    const after = await deploy(shop);
    expect({ status: after.run.status, error: after.run.error }).toEqual({
      status: "failed",
      error:
        "S3 bucket \"adopt-fixed-bucket\" already exists in AWS, and Bifrost can't adopt that type of resource yet. If you don't need it, delete it in AWS. If you do, change its name in the diagram. Then deploy again. Nothing was adopted.",
    });
    expect({ resources: after.run.adoption?.resources.map((r) => [r.name, r.outcome, r.reason]), roleTracked: tracks(after, role) }).toEqual({
      resources: [
        [nameOf(role), "not_adopted", null],
        ["adopt-fixed-bucket", "not_adopted", "unsupported_type"],
      ],
      roleTracked: false,
    });
  },
  TIMEOUT,
);

test(
  'with plan review, the adoption plan waits in "review" with action "adopt" on the role, and is "adopted" only after approval',
  async () => {
    const shop = await project("Review adopt", "aws", [node("reviewfn", "lambda", "Review worker")]);
    const role = shop.address("aws_iam_role");
    await leaveOrphans(shop, [role]);
    await settings(shop, true);

    const first = await deploy(shop);
    await approve(shop, first.run.id);
    const review = await stopped(shop);
    expect({
      status: review.run?.status,
      adoption: review.run?.adoption?.status,
      message: review.run?.adoption?.message,
      roleAction: review.run?.plan?.resources.find((r) => r.address === role)?.action,
      roleTracked: tracks(review, role),
    }).toEqual({
      status: "review",
      adoption: "waiting",
      message: `Bifrost will adopt 1 resource left by an earlier run: IAM role "${nameOf(role)}". Approve the plan to continue.`,
      roleAction: "adopt",
      roleTracked: false,
    });

    await approve(shop, first.run.id);
    const done = await stopped(shop);
    expect({ status: done.run?.status, adoption: done.run?.adoption?.status }).toEqual({ status: "succeeded", adoption: "adopted" });
  },
  TIMEOUT,
);

test(
  'cancelling while Bifrost checks the tags ends the run as "cancelled" with adoption message "The adoption was cancelled. Nothing was adopted."',
  async () => {
    const shop = await project("Cancel adopt", "aws", [node("cancelfn", "lambda", "Cancel worker")]);
    const role = shop.address("aws_iam_role");
    await leaveOrphans(shop, [role]);
    await resetSwitches({ readTags: { [role]: "wait" } });

    await start(shop);
    const checking = await until("the adoption to start", async () => {
      const { run } = await statusOf(shop);
      return run && (run.adoption?.status === "checking" || run.status !== "running") ? run : null;
    });
    expect({ status: checking.status, adoption: checking.adoption?.status }).toEqual({ status: "running", adoption: "checking" });

    await call(DEPLOY_API.cancel(shop.id, checking.id), "POST", {});
    const { run } = await stopped(shop);
    expect({ status: run?.status, error: run?.error, message: run?.adoption?.message }).toEqual({
      status: "cancelled",
      error: "Cancelled by the user.",
      message: "The adoption was cancelled. Nothing was adopted.",
    });
  },
  TIMEOUT,
);

test(
  'a conflict plus another failure in the same apply starts no adoption: the run is "failed" with the other error and adoption is null',
  async () => {
    const shop = await project("Mixed failure", "aws", [node("otherfn", "lambda", "Other worker"), node("otherqueue", "sqs", "Other jobs")]);
    const role = shop.address("aws_iam_role");
    const queue = shop.address("aws_sqs_queue");
    await leaveOrphans(shop, [role]);
    await start(shop, { kind: "destroy", confirm: "destroy" });
    await stopped(shop);
    await resetSwitches({ failCreate: [queue] });

    const { run } = await deploy(shop);
    expect({ status: run.status, error: run.error, adoption: run.adoption ?? null }).toEqual({
      status: "failed",
      error: `simulated failure creating ${queue}`,
      adoption: null,
    });
  },
  TIMEOUT,
);
