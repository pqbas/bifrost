import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { API, API_TOKEN_HEADER, DEPLOY_API, DIAGRAM_VERSION, type DeployRun, type DeployRunLogResponse, type DeployStatusResponse } from "@bifrost/shared";

const GCP = { account: "simulated@example.com", project: "sandbox-project", region: "us-central1" };
const FORMAT = /^[A-Za-z0-9]{32}$/;
const TIMEOUT = 120_000;

interface Server {
  root: string;
  projects: string;
  sqlFile: string;
  call: (path: string, method?: string, body?: unknown) => Promise<Response>;
  stop: () => Promise<void>;
}
interface Project {
  id: string;
  folder: string;
}
interface Version {
  state: string;
  value?: string;
}
interface Sql {
  secrets: Record<string, Version[]>;
  users: Record<string, Record<string, string>>;
}

const roots: string[] = [];
const servers: Server[] = [];

afterAll(async () => {
  await Promise.all(servers.map((s) => s.stop()));
  await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true })));
});

const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

async function filesUnder(root: string): Promise<{ path: string; text: string }[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
  return Promise.all(
    entries
      .filter((e) => e.isFile())
      .map(async (e) => ({ path: join(e.parentPath, e.name), text: await readFile(join(e.parentPath, e.name), "utf8").catch(() => "") })),
  );
}

async function startServer(extra: Record<string, string> = {}, reuse?: string): Promise<Server> {
  const root = reuse ?? (await mkdtemp(join(tmpdir(), "bifrost-sql-")));
  if (!reuse) roots.push(root);
  const projects = join(root, "projects");
  const sqlFile = join(root, "google", "sql.json");
  await Promise.all([projects, join(root, "home"), dirname(sqlFile)].map((d) => mkdir(d, { recursive: true })));
  const port = await freePort();
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    TMPDIR: tmpdir(),
    HOME: join(root, "home"),
    PORT: String(port),
    BIFROST_PORT: String(port),
    BIFROST_PROJECTS_DIR: projects,
    BIFROST_DATA_DIR: join(root, "data"),
    BIFROST_SIMULATED_CLOUD: "1",
    BIFROST_SIMULATED_GITHUB: "1",
    BIFROST_SIMULATED_SQL_FILE: sqlFile,
    ...extra,
  };
  const proc = Bun.spawn([process.execPath, join(import.meta.dir, "../../../src/main.ts")], { env, cwd: join(root, "home"), stdout: "ignore", stderr: "ignore" });

  let token = "";
  const call = (path: string, method = "GET", body?: unknown): Promise<Response> =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { [API_TOKEN_HEADER]: token, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const server: Server = {
    root,
    projects,
    sqlFile,
    call,
    stop: async () => {
      proc.kill();
      await proc.exited;
    },
  };
  servers.push(server);

  for (let i = 0; i < 200; i++) {
    const file = (await filesUnder(root)).find((f) => f.path.endsWith(`api-${port}.token`));
    if (file) {
      token = file.text.trim();
      const ok = await call(API.projects).then((r) => r.ok, () => false);
      if (ok) return server;
    }
    await Bun.sleep(50);
  }
  throw new Error(`the simulated server did not answer on port ${port}`);
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

async function newProjectWithDatabases(server: Server, databases: string[]): Promise<Project> {
  const before = new Set(await readdir(server.projects));
  const { id } = await json<{ id: string }>(await server.call(API.projects, "POST", { name: `Shop ${crypto.randomUUID().slice(0, 8)}` }));
  const created = (await readdir(server.projects, { withFileTypes: true })).find((e) => e.isDirectory() && !before.has(e.name));
  if (!created) throw new Error("the new project has no folder");
  const nodes = [
    { id: "run", kind: "cloudRun", name: "Api", position: { x: 0, y: 0 } },
    ...databases.map((name, i) => ({ id: `db${i}`, kind: "cloudSql", name, position: { x: 300, y: i * 200 } })),
  ];
  const edges = databases.map((_, i) => ({ id: `run-db${i}`, source: "run", target: `db${i}` }));
  await json(await server.call(`${API.projects}/${id}/diagram`, "PUT", { version: DIAGRAM_VERSION, name: "Shop", nodes, edges, zones: [] }));
  await json(await server.call(DEPLOY_API.settings(id), "PUT", { profile: "default", region: "us-east-1", gcp: { project: GCP.project, region: GCP.region } }));
  return { id, folder: join(server.projects, created.name) };
}

async function run(server: Server, project: Project, kind: "deploy" | "destroy" = "deploy"): Promise<DeployRun> {
  const started = await json<DeployRun>(
    await server.call(DEPLOY_API.start(project.id), "POST", { kind, gcp: GCP, ...(kind === "destroy" ? { confirm: "destroy" } : {}) }),
  );
  for (let i = 0; i < 400; i++) {
    const status = await json<DeployStatusResponse>(await server.call(DEPLOY_API.status(project.id)));
    if (status.run?.id === started.id && !status.busy && status.run.status !== "running") return status.run;
    await Bun.sleep(50);
  }
  throw new Error(`the ${kind} run did not end`);
}

const logOf = async (server: Server, project: Project, runId: string): Promise<DeployRunLogResponse> =>
  json<DeployRunLogResponse>(await server.call(DEPLOY_API.runLog(project.id, runId)));

async function simulatedGoogle(server: Server, project: Project): Promise<Sql> {
  const text = await readFile(server.sqlFile, "utf8").catch(() => "{}");
  const all = JSON.parse(text || "{}") as Record<string, Partial<Sql>>;
  return { secrets: all[project.id]?.secrets ?? {}, users: all[project.id]?.users ?? {} };
}

function passwords(sql: Sql): { secret: string; instance: string; stored: string; user: string; versions: number }[] {
  return Object.entries(sql.secrets)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([secret, versions]) => {
      const instance = secret.replace(/_password_secret_name$/, "_connection_name");
      const latest = versions.at(-1);
      return { secret, instance, stored: latest?.state === "enabled" ? (latest.value ?? "") : "", user: sql.users[instance]?.app_user ?? "", versions: versions.length };
    });
}

let shared: Promise<{ server: Server; project: Project; first: DeployRun; after: ReturnType<typeof passwords> }> | undefined;
const deployed = () =>
  (shared ??= (async () => {
    const server = await startServer();
    const project = await newProjectWithDatabases(server, ["Orders", "Users"]);
    const first = await run(server, project);
    return { server, project, first, after: passwords(await simulatedGoogle(server, project)) };
  })());

describe("Cloud SQL password", () => {
  test(
    "after deploying two Cloud SQL blocks, each user app_user has its own 32-character A-Za-z0-9 password equal to the latest secret version",
    async () => {
      const { first, after } = await deployed();
      expect({ status: first.status, error: first.error ?? null }).toEqual({ status: "succeeded", error: null });
      expect({
        blocks: after.length,
        userMatchesSecret: after.map((p) => p.user === p.stored),
        format32: after.map((p) => FORMAT.test(p.stored)),
        distinct: new Set(after.map((p) => p.stored)).size,
      }).toEqual({ blocks: 2, userMatchesSecret: [true, true], format32: [true, true], distinct: 2 });
    },
    TIMEOUT,
  );

  test(
    "after a successful deploy, the password is in 0 files of the project folder, 0 run log lines and 0 status responses",
    async () => {
      const { server, project, first, after } = await deployed();
      const values = after.map((p) => p.stored).filter((v) => FORMAT.test(v));
      expect({ passwordsInGoogle: values.length }).toEqual({ passwordsInGoogle: 2 });
      const leaks = (text: string) => values.some((v) => text.includes(v));
      const log = JSON.stringify(await logOf(server, project, first.id));
      const status = await (await server.call(DEPLOY_API.status(project.id))).text();
      expect({
        files: (await filesUnder(project.folder)).filter((f) => leaks(f.text)).map((f) => f.path),
        log: leaks(log),
        status: leaks(status),
      }).toEqual({ files: [], log: false, status: false });
    },
    TIMEOUT,
  );

  test(
    "the generated .tf files of a Cloud SQL diagram contain none of google_sql_user, random_password, google_secret_manager_secret_version, password or secret_data arguments",
    async () => {
      const { project } = await deployed();
      const tf = (await filesUnder(project.folder)).filter((f) => f.path.endsWith(".tf")).map((f) => f.text).join("\n");
      expect({ hasInstance: tf.includes('resource "google_sql_database_instance"') }).toEqual({ hasInstance: true });
      const found = [
        /resource\s+"google_sql_user"/,
        /"random_password"/,
        /resource\s+"google_secret_manager_secret_version"/,
        /^\s*(password|password_wo|secret_data)\s*=/m,
      ]
        .filter((pattern) => pattern.test(tf))
        .map(String);
      expect({ forbidden: found }).toEqual({ forbidden: [] });
    },
    TIMEOUT,
  );

  test(
    "deploying again without changes succeeds, keeps each password, adds no secret version (1 each) and the user still matches",
    async () => {
      const { server, project, after } = await deployed();
      const again = await run(server, project);
      const now = passwords(await simulatedGoogle(server, project));
      expect({ status: again.status, blocks: now.length, versions: now.map((p) => p.versions) }).toEqual({ status: "succeeded", blocks: 2, versions: [1, 1] });
      expect({ samePassword: now.map((p, i) => p.stored !== "" && p.stored === after[i]?.stored && p.user === p.stored) }).toEqual({ samePassword: [true, true] });
    },
    TIMEOUT,
  );

  test(
    'when setting the user fails, the run is failed at step keys with "Could not set the Cloud SQL "Orders" password for user app_user: simulated failure.", and the next deploy sets the already stored password',
    async () => {
      const broken = await startServer({ BIFROST_SIMULATED_SQL_PASSWORD_FAIL: "user" });
      const project = await newProjectWithDatabases(broken, ["Orders"]);
      const failed = await run(broken, project);
      expect({ status: failed.status, keys: failed.steps.find((s) => s.id === "keys")?.status }).toEqual({ status: "failed", keys: "failed" });
      expect(failed.error ?? "").toContain('Could not set the Cloud SQL "Orders" password for user app_user: simulated failure.');
      const [stored] = passwords(await simulatedGoogle(broken, project));
      await broken.stop();

      const fixed = await startServer({}, broken.root);
      const retried = await run(fixed, project);
      const [now] = passwords(await simulatedGoogle(fixed, project));
      expect({
        status: retried.status,
        versions: now?.versions,
        userHasStoredPassword: !!stored?.stored && now?.user === stored.stored,
      }).toEqual({ status: "succeeded", versions: 1, userHasStoredPassword: true });
    },
    TIMEOUT,
  );

  let migration: Promise<{ project: Project; old: string; next: DeployRun; log: DeployRunLogResponse; now: ReturnType<typeof passwords> }> | undefined;
  const migratedFromEarlierVersion = () =>
    (migration ??= (async () => {
      const { server } = await deployed();
      const project = await newProjectWithDatabases(server, ["Orders"]);
      await run(server, project);
      const old = "OldPasswordFromTerraformState123";
      const [block] = passwords(await simulatedGoogle(server, project));
      if (!block) throw new Error("the first deploy stored no Cloud SQL secret in BIFROST_SIMULATED_SQL_FILE");
      const id = block.secret.replace(/^sim-/, "").replace(/_password_secret_name$/, "");

      const stateFile = join(project.folder, "deploy", "simulated-state.json");
      const state = JSON.parse(await readFile(stateFile, "utf8")) as { resources: unknown[] };
      for (const [type, name] of [
        ["random_password", `${id}__password`],
        ["google_sql_user", id],
        ["google_secret_manager_secret_version", `${id}__password`],
      ]) state.resources.push({ address: `${type}.${name}`, type, password: old });
      await writeFile(stateFile, JSON.stringify(state));
      await writeFile(`${stateFile}.backup`, JSON.stringify(state));

      const all = JSON.parse(await readFile(server.sqlFile, "utf8")) as Record<string, Sql>;
      all[project.id] = { secrets: { [block.secret]: [{ state: "enabled", value: old }] }, users: { [block.instance]: { app_user: old } } };
      await writeFile(server.sqlFile, JSON.stringify(all));

      const next = await run(server, project);
      return { project, old, next, log: await logOf(server, project, next.id), now: passwords(await simulatedGoogle(server, project)) };
    })());

  test(
    "deploying a project of an earlier version succeeds, gives the user a new password and leaves the old one in 0 project files (state, backup and plans)",
    async () => {
      const { project, old, next, now } = await migratedFromEarlierVersion();
      expect({ status: next.status, error: next.error ?? null }).toEqual({ status: "succeeded", error: null });
      const [block] = now;
      expect({
        newPassword: FORMAT.test(block?.stored ?? "") && block?.stored !== old,
        userMatchesSecret: block?.user === block?.stored,
        filesWithOldPassword: (await filesUnder(project.folder)).filter((f) => f.text.includes(old)).map((f) => f.path),
      }).toEqual({ newPassword: true, userMatchesSecret: true, filesWithOldPassword: [] });
    },
    TIMEOUT,
  );

  test(
    'the migrating deploy logs at level warn in step plan "Cloud SQL "Orders": this deploy changes its password and keeps the database and its data. …"',
    async () => {
      const { log } = await migratedFromEarlierVersion();
      const notice =
        'Cloud SQL "Orders": this deploy changes its password and keeps the database and its data. The app can\'t open new connections until the deploy ends, and code that keeps the password in memory must be restarted.';
      expect(log.lines.filter((l) => l.text === notice).map((l) => ({ step: l.step, level: l.level }))).toEqual([{ step: "plan", level: "warn" }]);
    },
    TIMEOUT,
  );

  test(
    "destroying a project with Cloud SQL succeeds and leaves 0 password secrets",
    async () => {
      const { server } = await deployed();
      const project = await newProjectWithDatabases(server, ["Orders"]);
      await run(server, project);
      expect({ secretsBefore: passwords(await simulatedGoogle(server, project)).length }).toEqual({ secretsBefore: 1 });
      const gone = await run(server, project, "destroy");
      expect({ status: gone.status, secrets: Object.keys((await simulatedGoogle(server, project)).secrets) }).toEqual({ status: "succeeded", secrets: [] });
    },
    TIMEOUT,
  );
});
