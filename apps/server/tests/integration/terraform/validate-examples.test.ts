import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API, type ProjectResponse } from "@bifrost/shared";
import { terraformBin, TerraformValidator, VALIDATE_TIMEOUT_MS, validateEnabled } from "../../terraform-validator.js";

const EXAMPLES = join(import.meta.dir, "../../../../../examples/architectures");

const json = (body: unknown, method: string): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe.skipIf(!terraformBin)("generated Terraform passes terraform validate offline", () => {
  let root = "";
  let validator: TerraformValidator;
  let app: () => { request: (path: string, init: RequestInit) => Response | Promise<Response> } = () => {
    throw new Error("the server is not loaded");
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "bifrost-tf-validate-"));
    validator = new TerraformValidator(root);
    const { createApp } = await import("../../../src/main.js");
    const { FileUnitOfWork } = await import("../../../src/storage/uow.js");
    app = () => createApp(new FileUnitOfWork(join(root, "projects")), { log: false });
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const examples = validateEnabled ? readdirSync(EXAMPLES).filter((f) => f.endsWith(".json")) : [];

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
        expect(await validator.validate(dir)).toContain("Success");
      },
      VALIDATE_TIMEOUT_MS,
    );
});
