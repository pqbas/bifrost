import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API, DEPLOY_API, SYSTEM_API, type DeployRun, type DeployStatusResponse, type Diagram, type GcpIdentity, type ProjectListResponse, type ToolsResponse } from "@bifrost/shared";
import { SimulatedSecrets } from "../../../src/features/deploy/adapters/simulated-secrets.js";
import { DeployStateFootprints } from "../../../src/features/deploy/adapters/project-deployments.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { googleErrors } from "../../../src/features/deploy/google/domain/errors.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { FakeAws, FakeGoogle, ScriptedTerraform } from "../../deploy-fakes.js";
import { MemoryKeyStore } from "../../fakes.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const ACCOUNT = "111111111111";
const GCP: GcpIdentity = { account: "ana@example.com", project: "shop-dev", region: "us-central1" };
const TARGET = { project: GCP.project, region: GCP.region };
const KEY = "sk-live-do-not-leak-1234";

let dir = "";
let folder = "";
let id = "";
let uow: FileUnitOfWork;
let terraform: ScriptedTerraform;
let aws: FakeAws;
let google: FakeGoogle;
let keys: MemoryKeyStore;
let deploy: DeployService;
let app: ReturnType<typeof createApp>;

const googleOnly = (): Diagram => ({ ...emptyWorkspace(), nodes: [node("r", "cloudRun", "Api"), node("q", "pubsub", "Jobs")], edges: [edge("r", "q")] });
const bothClouds = (): Diagram => ({ ...googleOnly(), nodes: [...googleOnly().nodes, node("s", "sqs", "Orders")] });
const sharedKey = (): Diagram => ({
  ...emptyWorkspace(),
  nodes: [node("r", "cloudRun", "Api"), node("f", "lambda", "Fn"), node("x", "externalService")],
  edges: [edge("r", "x"), edge("f", "x")],
});

function wire(secrets = new SimulatedSecrets(), googleSecrets = new SimulatedSecrets()): void {
  const workspace = new FileDeployWorkspace();
  deploy = new DeployService({ uow, workspace, runner: terraform, aws, google, keys, secrets, googleSecrets });
  app = createApp(uow, { log: false, deploy, deployments: new DeployStateFootprints(workspace, (p) => deploy.isBusy(p)) });
}

const draw = (d: Diagram): Promise<void> => uow.run((tx) => tx.diagrams.update(id, d));
const send = (path: string, body: unknown, method = "POST") =>
  app.request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const settings = (extra: Record<string, unknown>) => send(DEPLOY_API.settings(id), { profile: "default", region: "us-east-1", ...extra }, "PUT");
const status = async (): Promise<DeployStatusResponse> => (await (await app.request(DEPLOY_API.status(id))).json()) as DeployStatusResponse;
const start = (body: Record<string, unknown>) => send(DEPLOY_API.start(id), { kind: "deploy", ...body });
const problem = async (res: Response | Promise<Response>): Promise<[number, string]> => {
  const answer = await res;
  return [answer.status, ((await answer.json()) as { error: string }).error];
};

async function ran(body: Record<string, unknown>): Promise<DeployStatusResponse> {
  const res = await start(body);
  if (res.status !== 202) throw new Error(await res.text());
  await deploy.idle(id);
  return status();
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-deploy-google-"));
  uow = new FileUnitOfWork(join(dir, "projects"));
  terraform = new ScriptedTerraform();
  aws = new FakeAws();
  google = new FakeGoogle();
  keys = new MemoryKeyStore();
  wire();
  ({ id, folder } = await createProject(uow, "Shop"));
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

describe("Google Cloud settings", () => {
  test("are kept when omitted, cleared with null and checked field by field", async () => {
    expect((await status()).settings.gcp).toBeNull();
    expect((await settings({ gcp: TARGET })).status).toBe(200);
    await settings({ reviewPlan: true });
    expect((await status()).settings).toEqual({ profile: "default", region: "us-east-1", reviewPlan: true, gcp: TARGET });
    expect(await problem(settings({ gcp: "x" }))).toEqual([400, "gcp must be {project, region} or null"]);
    expect(await problem(settings({ gcp: { ...TARGET, zone: "a" } }))).toEqual([400, "gcp must be {project, region} or null"]);
    expect(await problem(settings({ gcp: { ...TARGET, project: "No" } }))).toEqual([400, "gcp.project must be a Google Cloud project id"]);
    expect(await problem(settings({ gcp: { ...TARGET, region: "us-east-1" } }))).toEqual([400, "gcp.region must look like us-central1"]);
    await settings({ gcp: null });
    expect((await status()).settings.gcp).toBeNull();
    expect(google.asked).toEqual([]);
  });

  test("a wrong section on disk counts as no target, and old records are AWS", async () => {
    await Bun.write(join(folder, "deploy", "settings.json"), JSON.stringify({ profile: "p", region: "eu-west-1", gcp: { project: 1 } }));
    await Bun.write(join(folder, "deploy", "deployment.json"), JSON.stringify({ account: ACCOUNT, region: "eu-west-1", profile: "p", updatedAt: "", resources: [], outputs: [] }));
    await Bun.write(join(folder, "deploy", "runs", "r1", "run.json"), JSON.stringify({ id: "r1", kind: "deploy", status: "succeeded", steps: [], updatedAt: "" }));
    const now = await status();
    expect(now.settings).toEqual({ profile: "p", region: "eu-west-1", gcp: null, reviewPlan: false });
    expect(now.deployment?.gcp).toBeNull();
    expect(now.run).toMatchObject({ clouds: ["aws"], gcp: null });
  });

  test("the identity and the projects report their code", async () => {
    google.failure = googleErrors.loginRequired();
    const res = await app.request(DEPLOY_API.gcpProjects(id));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "gcloud_login_required" });
    google.failure = null;
    expect(await (await app.request(DEPLOY_API.gcpIdentity(id))).json()).toMatchObject({ code: "gcp_target_missing" });
    await settings({ gcp: TARGET });
    expect(await (await app.request(DEPLOY_API.gcpIdentity(id))).json()).toEqual(GCP);
    expect((await app.request(DEPLOY_API.gcpProjects("missing"))).status).toBe(404);
  });
});

describe("starting a run", () => {
  test("the first problem wins and nothing starts", async () => {
    await draw({ ...bothClouds(), nodes: [...bothClouds().nodes, node("lb", "cloudLoadBalancing", "Front"), node("x", "externalService")], edges: [edge("s", "s"), edge("q", "s"), edge("r", "x")] });
    google.failure = googleErrors.loginRequired();
    const shape = "gcp must be the confirmed {account, project, region}";
    expect(await problem(start({ gcp: { ...GCP, region: "" } }))).toEqual([400, shape]);
    expect(await problem(start({ gcp: GCP }))).toEqual([400, "account must be the confirmed 12-digit AWS account id"]);
    expect(await problem(start({ account: ACCOUNT }))).toEqual([400, shape]);

    const both = { account: ACCOUNT, gcp: GCP };
    expect((await problem(start(both)))[1]).toContain("a connection that does not exist in AWS");
    await draw({ ...bothClouds(), nodes: [...bothClouds().nodes, node("lb", "cloudLoadBalancing", "Front"), node("x", "externalService")], edges: [edge("q", "s"), edge("r", "x")] });
    expect((await problem(start(both)))[1]).toStartWith('Cannot deploy: Pub/Sub "Jobs" -> SQS "Orders": ');
    await draw({ ...bothClouds(), nodes: [...bothClouds().nodes, node("lb", "cloudLoadBalancing", "Front"), node("x", "externalService")], edges: [edge("r", "x")] });
    expect((await problem(start(both)))[1]).toBe('Cannot deploy: Cloud Load Balancing "Front": add a domain. Google needs it to issue the HTTPS certificate.');
    await draw({ ...bothClouds(), nodes: [...bothClouds().nodes, node("x", "externalService")], edges: [edge("r", "x")] });
    expect((await problem(start(both)))[1]).toContain("Add the OpenAI API key");
    await draw(bothClouds());
    expect((await start(both)).status).toBe(400);
    google.failure = null;
    expect((await problem(start(both)))[1]).toBe("Choose the Google Cloud project and region first.");
    await settings({ gcp: { ...TARGET, region: "europe-west1" } });
    expect(await problem(start(both))).toEqual([
      409,
      "You confirmed ana@example.com, shop-dev, us-central1, but the current target is ana@example.com, shop-dev, europe-west1. Review it and confirm again.",
    ]);
    expect(terraform.calls).toEqual([]);
    expect(aws.asked).toEqual([]);
    expect((await status()).run).toBeNull();
  });

  test("a cloud that is not a target can't be confirmed", async () => {
    await draw(googleOnly());
    await settings({ gcp: TARGET });
    expect(await problem(start({ account: ACCOUNT, gcp: GCP }))).toEqual([400, "AWS is not a target of this run. Review the target and confirm again."]);
    await draw({ ...emptyWorkspace(), nodes: [node("s", "sqs")] });
    expect(await problem(start({ account: ACCOUNT, gcp: GCP }))).toEqual([400, "Google Cloud is not a target of this run. Review the target and confirm again."]);
    expect(google.asked).toEqual([]);
  });

  test("a Google project never touches AWS, and destroying it clears its target", async () => {
    await draw(googleOnly());
    await settings({ gcp: TARGET });
    const done = await ran({ gcp: GCP });
    expect(done.run).toMatchObject({ status: "succeeded", clouds: ["gcp"], gcp: GCP, account: "", arn: "", profile: "", region: "" });
    expect(done.deployment).toMatchObject({ gcp: GCP, account: "", region: "" });
    expect(done.targets).toEqual({ deploy: ["gcp"], destroy: ["gcp"] });
    expect(aws.asked).toEqual([]);
    expect(terraform.calls.every((c) => c.aws === null && c.gcp?.project === "shop-dev")).toBe(true);
    const log = (await deploy.log(id))?.lines.map((l) => l.text) ?? [];
    expect(log).toContain("Google account ana@example.com, project shop-dev, region us-central1.");
    expect(log.join("\n")).not.toContain("AWS");

    expect(await problem(settings({ gcp: null }))).toEqual([409, "There are resources deployed in shop-dev (us-central1). Destroy them before changing the Google Cloud project or region."]);
    expect((await settings({ region: "eu-west-1" })).status).toBe(200);
    const listed = (await (await app.request(API.projects)).json()) as ProjectListResponse;
    expect(listed.projects[0]?.cloud).toMatchObject({ account: null, region: null, gcp: TARGET });
    expect((await problem(app.request(`${API.projects}/${id}`, { method: "DELETE" })))[1]).toContain("in Google Cloud (project shop-dev, region us-central1)");

    const gone = await ran({ kind: "destroy", confirm: "destroy", gcp: GCP });
    expect(gone.run?.status).toBe("succeeded");
    expect(gone.deployment).toMatchObject({ resources: [], gcp: null });
    expect(gone.targets.destroy).toEqual([]);
  });

  test("API enablements alone let the project and region change without a destroy", async () => {
    await draw({ ...emptyWorkspace(), nodes: [node("v", "vertexAi", "Model")] });
    await settings({ gcp: TARGET });
    const first = await ran({ gcp: GCP });
    expect(first.run?.status).toBe("succeeded");
    expect(new Set(first.deployment?.resources.map((r) => r.type))).toEqual(new Set(["google_project_service"]));

    const moved = { project: "shop-prod", region: "europe-west1" };
    expect((await settings({ gcp: moved })).status).toBe(200);
    expect((await status()).settings.gcp).toEqual(moved);
    const second = await ran({ gcp: { ...GCP, ...moved } });
    expect(second.run?.status).toBe("succeeded");
    expect(second.deployment?.gcp).toEqual({ ...GCP, ...moved });
  });

  test("resources left in a cloud that is no longer drawn are still a target", async () => {
    await draw(bothClouds());
    await settings({ gcp: TARGET });
    const both = await ran({ account: ACCOUNT, gcp: GCP });
    expect(both.run).toMatchObject({ status: "succeeded", clouds: ["aws", "gcp"], account: ACCOUNT });
    await draw({ ...emptyWorkspace(), nodes: [node("s", "sqs", "Orders")] });
    expect((await status()).targets.deploy).toEqual(["aws", "gcp"]);
    const cleaned = await ran({ account: ACCOUNT, gcp: GCP });
    expect(cleaned.deployment).toMatchObject({ gcp: null, account: ACCOUNT });
    expect(terraform.calls.at(-1)?.files["versions.tf"]).toContain("hashicorp/google");
    expect(cleaned.targets).toEqual({ deploy: ["aws"], destroy: ["aws"] });
  });

  test("a partial failure keeps what was created in both clouds", async () => {
    await draw({ ...bothClouds(), nodes: [...bothClouds().nodes, node("bad", "pubsub", "Will fail")] });
    await settings({ gcp: TARGET });
    const failed = await ran({ account: ACCOUNT, gcp: GCP });
    expect(failed.run?.status).toBe("failed");
    expect(failed.targets.destroy).toEqual(["aws", "gcp"]);
    expect(failed.run?.plan?.resources.filter((r) => r.nodeIds.includes("bad")).map((r) => r.status)).toContain("failed");
    expect(failed.run?.plan?.resources.filter((r) => r.nodeIds.includes("s")).every((r) => r.status === "done")).toBe(true);
  });
});

describe("approving a plan", () => {
  test("checks the Google account and target again, and stays in review", async () => {
    await draw(googleOnly());
    await settings({ gcp: TARGET, reviewPlan: true });
    const run = (await ran({ gcp: GCP })).run as DeployRun;
    expect(run.status).toBe("review");
    const approve = () => send(DEPLOY_API.approve(id, run.id), {});

    google.account = "other@example.com";
    expect((await problem(approve()))[0]).toBe(409);
    google.account = GCP.account;
    google.failure = googleErrors.loginRequired();
    expect(await (await approve()).json()).toMatchObject({ code: "gcloud_login_required" });
    google.failure = null;
    await settings({ gcp: { ...TARGET, region: "us-east1" }, reviewPlan: true });
    expect((await approve()).status).toBe(409);
    expect((await status()).run?.status).toBe("review");
    await settings({ gcp: TARGET, reviewPlan: true });
    expect((await approve()).status).toBe(202);
    await deploy.idle(id);
    expect((await status()).run?.status).toBe("succeeded");
  });
});

describe("approving as soon as the plan is ready", () => {
  /** Approves in the same tick the review is announced, before the operation finishes its last writes. */
  async function approveAtOnce(): Promise<Response> {
    await draw(googleOnly());
    await settings({ gcp: TARGET, reviewPlan: true });
    const answer = new Promise<Response>((resolve, reject) => {
      const stop = deploy.subscribe(id, (event) => {
        if (event.name !== "status" || event.data.run?.status !== "review") return;
        stop();
        Promise.resolve(send(DEPLOY_API.approve(id, event.data.run.id), {})).then(resolve, reject);
      });
    });
    expect((await start({ gcp: GCP })).status).toBe(202);
    return answer;
  }

  const expectUntouched = async (): Promise<void> => {
    const now = await status();
    expect(now.run?.status).toBe("review");
    expect(now.deployment?.resources ?? []).toEqual([]);
    expect(terraform.calls.some((c) => c.op === "apply")).toBe(false);
  };

  test("another account is refused with its own message", async () => {
    const identity = google.identity.bind(google);
    google.identity = async (target) => ({ ...(await identity(target)), account: google.asked.length > 1 ? "other@example.com" : GCP.account });
    expect(await problem(approveAtOnce())).toEqual([
      409,
      "You confirmed ana@example.com, shop-dev, us-central1, but the current target is other@example.com, shop-dev, us-central1. Review it and confirm again.",
    ]);
    await expectUntouched();
  });

  test("an expired login is refused with its code", async () => {
    const identity = google.identity.bind(google);
    google.identity = (target) => {
      if (google.asked.length > 0) google.failure = googleErrors.loginRequired();
      return identity(target);
    };
    expect(await (await approveAtOnce()).json()).toMatchObject({ code: "gcloud_login_required" });
    await expectUntouched();
  });

  test("the same account goes ahead", async () => {
    expect((await approveAtOnce()).status).toBe(202);
    await deploy.idle(id);
    expect((await status()).run?.status).toBe("succeeded");
  });
});

describe("busy", () => {
  test("stays on from the start until the approved run ends", async () => {
    await draw(googleOnly());
    await settings({ gcp: TARGET, reviewPlan: true });
    const seen: DeployStatusResponse[] = [];
    const reviewed = new Promise<DeployStatusResponse>((resolve, reject) => {
      const stop = deploy.subscribe(id, (event) => {
        if (event.name !== "status") return;
        seen.push(event.data);
        if (event.data.run?.status !== "review") return;
        stop();
        status().then(resolve, reject);
      });
    });
    expect((await start({ gcp: GCP })).status).toBe(202);
    expect(await reviewed).toMatchObject({ busy: true, run: { status: "review" } });
    expect(new Set(seen.map((s) => s.run?.status))).toEqual(new Set(["running", "review"]));
    expect(seen.every((s) => s.busy)).toBe(true);
    await deploy.idle(id);
    expect(deploy.isBusy(id)).toBe(false);
    expect(await status()).toMatchObject({ busy: true, run: { status: "review" } });

    const approved: DeployStatusResponse[] = [];
    deploy.subscribe(id, (event) => event.name === "status" && approved.push(event.data));
    expect((await send(DEPLOY_API.approve(id, seen.at(-1)?.run?.id ?? ""), {})).status).toBe(202);
    await deploy.idle(id);
    expect(approved[0]).toMatchObject({ busy: true, run: { status: "running" } });
    expect(await status()).toMatchObject({ busy: false, run: { status: "succeeded" } });
  });

  test("stays on after an approval refused for a lost login, until the plan is discarded", async () => {
    await draw(googleOnly());
    await settings({ gcp: TARGET, reviewPlan: true });
    const runId = (await ran({ gcp: GCP })).run?.id ?? "";
    google.failure = googleErrors.loginRequired();
    expect(await (await send(DEPLOY_API.approve(id, runId), {})).json()).toMatchObject({ code: "gcloud_login_required" });
    const refused = await status();
    expect(refused).toMatchObject({ busy: true, run: { id: runId, status: "review" } });
    expect(refused.deployment?.resources ?? []).toEqual([]);

    await deploy.discard(id, runId);
    expect(await status()).toMatchObject({ busy: false, run: { id: runId, status: "discarded" } });
  });
});

describe("keys in each cloud", () => {
  beforeEach(async () => {
    await draw(sharedKey());
    await settings({ gcp: TARGET });
    await keys.write({ projectId: id, nodeId: "x", service: "openai" }, KEY);
  });

  test("the key reaches both clouds and no file or log", async () => {
    const done = await ran({ account: ACCOUNT, gcp: GCP });
    expect(done.run?.status).toBe("succeeded");
    const log = (await deploy.log(id))?.lines.filter((l) => l.step === "keys" && l.text.includes("stored in")).map((l) => l.text) ?? [];
    expect(log).toHaveLength(2);
    expect(log[0]).toBe("OpenAI API key stored in sim-openai_secret_arn.");
    expect(log[1]).toBe("OpenAI API key stored in sim-openai_secret_name (Google Secret Manager).");
    const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
    for (const f of files) expect(await readFile(join(f.parentPath, f.name), "utf8")).not.toContain(KEY);
  });

  test("a cloud that fails doesn't stop the other one", async () => {
    const working = new SimulatedSecrets();
    wire(new SimulatedSecrets("aws"), working);
    const one = await ran({ account: ACCOUNT, gcp: GCP });
    expect(one.run).toMatchObject({ status: "failed", error: "Simulated failure storing the OpenAI API key in AWS." });
    expect(working.stored.size).toBe(1);
    expect(one.targets.destroy).toEqual(["aws", "gcp"]);

    wire(new SimulatedSecrets("aws"), new SimulatedSecrets("gcp"));
    const both = await ran({ account: ACCOUNT, gcp: GCP });
    expect(both.run?.error).toBe("Simulated failure storing the OpenAI API key in AWS. Simulated failure storing the OpenAI API key in Google Cloud.");
  });
});

describe("tools of a project", () => {
  const required = async (project?: string): Promise<string[]> => {
    const res = await app.request(project ? SYSTEM_API.projectTools(project) : SYSTEM_API.tools);
    return ((await res.json()) as ToolsResponse).tools.filter((t) => t.required).map((t) => t.id);
  };

  test("only the tools of its clouds are required", async () => {
    expect(await required()).toEqual(["terraform"]);
    expect(await required(id)).toEqual(["terraform"]);
    await draw(googleOnly());
    expect(await required(id)).toEqual(["terraform", "gcloud"]);
    await draw(sharedKey());
    expect(await required(id)).toEqual(["terraform", "aws", "gcloud"]);
    expect((await app.request(SYSTEM_API.projectTools("missing"))).status).toBe(404);
  });
});
