import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject } from "../../src/features/projects/service.js";
import { createApp } from "../../src/main.js";
import { FileUnitOfWork } from "../../src/storage/uow.js";
import { captureLog } from "../captured-log.js";

const QUERY_VALUE = "query-value-1";
const HEADER_VALUE = "header-value-2";
const FILE_VALUE = "file-value-3";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-http-log-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test.each([
  ["not JSON", `{"nodes": "${FILE_VALUE}`, "not valid JSON"],
  ["JSON of another shape", JSON.stringify({ nodes: [{ id: "a", kind: FILE_VALUE }], edges: [] }), "not the expected format"],
])("a diagram that is %s logs the request and its stack without query, header or file values", async (_case, content, cause) => {
  const { log, entries, firstLines } = captureLog();
  const uow = new FileUnitOfWork(join(dir, "projects"), { log });
  const { id } = await createProject(uow, "Orders");
  const file = join(dir, "projects", "Orders", "diagram.json");
  await writeFile(file, content);

  const path = `/api/projects/${id}/diagram`;
  const app = createApp(uow, { log: false, serverLog: log });
  const res = await app.request(`${path}?x=${QUERY_VALUE}`, { headers: { "x-extra": HEADER_VALUE } });

  expect(res.status).toBe(500);
  expect(new Set(firstLines())).toEqual(
    new Set([`warn [diagram] ${file}: ${cause}`, `error [http] GET ${path} failed: stored diagram ${file} is invalid`]),
  );
  const errors = entries.filter((entry) => entry.includes(" error [http] "));
  expect(errors).toHaveLength(1);
  expect(errors[0]).toMatch(/\n {4}at /);
  const output = entries.join("\n");
  for (const value of [QUERY_VALUE, HEADER_VALUE, FILE_VALUE]) expect(output).not.toContain(value);
});
