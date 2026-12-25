import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API, type ProjectResponse } from "@bifrost/shared";

const EXAMPLES = join(import.meta.dir, "../../../../../examples/architectures");
const enabled = process.env.BIFROST_TF_VALIDATE === "1";
const terraform = enabled ? (process.env.BIFROST_TERRAFORM_BIN ?? Bun.which("terraform") ?? Bun.which("tofu")) : null;
const pluginCache = process.env.TF_PLUGIN_CACHE_DIR ?? join(tmpdir(), "bifrost-tf-plugin-cache");
const TIMEOUT_MS = 300_000;
const LOCK_FILE = ".terraform.lock.hcl";

function offlineEnv(dataDir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("AWS_") && !k.startsWith("TF_")) env[k] = v;
  return {
    ...env,
    AWS_CONFIG_FILE: "/dev/null",
    AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
    AWS_EC2_METADATA_DISABLED: "true",
    TF_PLUGIN_CACHE_DIR: pluginCache,
    TF_DATA_DIR: dataDir,
    TF_IN_AUTOMATION: "1",
    TF_INPUT: "0",
    CHECKPOINT_DISABLE: "1",
  };
}

async function tf(bin: string, cwd: string, args: string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn([bin, ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, out: `${stdout}${stderr}` };
}

const json = (body: unknown, method: string): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe.skipIf(!terraform)("generated Terraform passes terraform validate offline", () => {
  let root = "";
  let app: () => { request: (path: string, init: RequestInit) => Response | Promise<Response> } = () => {
    throw new Error("the server is not loaded");
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "bifrost-tf-validate-"));
    const { createApp } = await import("../../../src/main.js");
    const { FileUnitOfWork } = await import("../../../src/storage/uow.js");
    app = () => createApp(new FileUnitOfWork(join(root, "projects")), { log: false });
    await mkdir(pluginCache, { recursive: true });
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const examples = enabled ? readdirSync(EXAMPLES).filter((f) => f.endsWith(".json")) : [];
  const inits = new Map<string, Promise<{ dataDir: string; lock: string }>>();
  let initQueue: Promise<unknown> = Promise.resolve();

  function providersFor(bin: string, dir: string, versions: string): Promise<{ dataDir: string; lock: string }> {
    const key = new Bun.CryptoHasher("sha256").update(versions).digest("hex").slice(0, 16);
    const known = inits.get(key);
    if (known) return known;
    const dataDir = join(root, `.terraform-${key}`);
    const next = initQueue.then(async () => {
      const init = await tf(bin, dir, ["init", "-backend=false", "-no-color"], offlineEnv(dataDir));
      if (init.code !== 0) throw new Error(`terraform init failed in ${dir}:\n${init.out}`);
      return { dataDir, lock: await Bun.file(join(dir, LOCK_FILE)).text() };
    });
    initQueue = next.catch(() => undefined);
    inits.set(key, next);
    return next;
  }

  for (const name of examples)
    test.concurrent(
      name,
      async () => {
        const server = app();
        const created = await server.request(API.projects, json({ name: name.replace(/\.json$/, "") }, "POST"));
        expect(created.status).toBe(201);
        const project = (await created.json()) as ProjectResponse;
        const diagram: unknown = await Bun.file(join(EXAMPLES, name)).json();
        const saved = await server.request(API.diagram(project.id), json(diagram, "PUT"));
        expect(saved.status).toBe(200);

        const dir = join(project.folder, "terraform");
        expect((await readdir(dir)).filter((f) => f.endsWith(".tf")).length).toBeGreaterThan(0);
        const bin = terraform ?? "terraform";
        const { dataDir, lock } = await providersFor(bin, dir, await Bun.file(join(dir, "versions.tf")).text());
        if (!(await Bun.file(join(dir, LOCK_FILE)).exists())) await Bun.write(join(dir, LOCK_FILE), lock);

        const validate = await tf(bin, dir, ["validate", "-no-color"], offlineEnv(dataDir));
        if (validate.code !== 0) throw new Error(`terraform validate failed for ${name}:\n${validate.out}`);
        expect(validate.out).toContain("Success");
      },
      TIMEOUT_MS,
    );
});
