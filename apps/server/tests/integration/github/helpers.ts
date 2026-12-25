import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { GITHUB_API, type GitHubStatusResponse, type SyncResultResponse } from "@bifrost/shared";
import { saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { GitCli } from "../../../src/features/github/adapters/git-cli.js";
import { SimulatedGitHub } from "../../../src/features/github/adapters/simulated-github.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { orderPipeline } from "../../fixtures.js";

export async function isolatedGitEnv(dir: string): Promise<Record<string, string>> {
  const config = join(dir, "gitconfig");
  await writeFile(config, "[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n");
  return { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1", HOME: dir };
}

export async function git(env: Record<string, string>, cwd: string, ...args: string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
  return out;
}

export const json = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export async function setup(dir: string) {
  const env = await isolatedGitEnv(dir);
  const uow = new FileUnitOfWork(join(dir, "projects"));
  const host = new SimulatedGitHub({ root: join(dir, "remotes"), login: "maria-dev", orgs: ["acme-labs"] });
  const app = createApp(uow, { log: false, github: { git: new GitCli({ env }), host } });
  const project = await createProject(uow, "Orders");
  await saveDiagram(uow, project.id, orderPipeline());
  const api = GITHUB_API;
  const publish = (body: unknown = { owner: "maria-dev", name: "orders", visibility: "private" }) => app.request(api.publish(project.id), json(body));
  const status = async (fetch = true) => (await (await app.request(`${api.status(project.id)}${fetch ? "?fetch=1" : ""}`)).json()) as GitHubStatusResponse;
  const pull = () => app.request(api.pull(project.id), { method: "POST" });
  const push = () => app.request(api.push(project.id), { method: "POST" });
  const engineerClone = async (name = "engineer"): Promise<string> => {
    const target = join(dir, name);
    await git(env, dir, "clone", "--quiet", host.remotePath("maria-dev", "orders"), target);
    return target;
  };
  const engineerPush = async (clone: string, file: string, content: string): Promise<void> => {
    await mkdir(join(clone, file, ".."), { recursive: true });
    await writeFile(join(clone, file), content);
    await git(env, clone, "add", "-A");
    await git(env, clone, "commit", "--quiet", "-m", `edit ${file}`);
    await git(env, clone, "push", "--quiet", "origin", "HEAD:main");
  };
  return { env, uow, host, app, project, publish, status, pull, push, engineerClone, engineerPush };
}

export type SyncBody = SyncResultResponse & { error?: string };
