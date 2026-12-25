import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { StorageError, Unavailable } from "../../../shared/errors.js";
import { writeFileAtomically } from "../../../storage/project-folders.js";
import type { ChangedPath, Divergence, MergeOutcome, RepoLink } from "../domain/model.js";
import type { GitRepo } from "../domain/ports.js";

const REMOTE = "origin";
const LINK_FILE = "bifrost-github.json";
const FALLBACK_NAME = "Bifrost";
const FALLBACK_EMAIL = "bifrost@localhost";
const NETWORK_TIMEOUT_MS = 120_000;
const SYMLINK_MODE = "120000";
const SUBMODULE_MODE = "160000";

export interface GitCliOptions {
  bin?: string;
  env?: Record<string, string>;
  credentialHelper?: string | null;
}

interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

function parseLink(raw: unknown): RepoLink | null {
  if (!isRecord(raw)) return null;
  const owner = text(raw.owner);
  const name = text(raw.name);
  const url = text(raw.url);
  if (!owner || !name || !url) return null;
  return {
    owner,
    name,
    url,
    visibility: raw.visibility === "public" ? "public" : "private",
    branch: text(raw.branch) ?? "main",
    lastPull: text(raw.lastPull),
    lastPush: text(raw.lastPush),
    fetchedAt: text(raw.fetchedAt),
  };
}

function parseStatus(out: string): ChangedPath[] {
  const fields = out.split("\0");
  const changes: ChangedPath[] = [];
  for (let i = 0; i < fields.length; i++) {
    const entry = fields[i] ?? "";
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    changes.push({ path: entry.slice(3), deleted: code.includes("D") });
    if (code.includes("R") || code.includes("C")) i++;
  }
  return changes;
}

const firstLines = (s: string): string =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("hint:"))
    .slice(0, 4)
    .join(" ");

export class GitCli implements GitRepo {
  private readonly bin: string;
  private readonly env: Record<string, string>;
  private readonly helper: string | null;

  constructor(options: GitCliOptions = {}) {
    this.bin = options.bin ?? "git";
    this.env = options.env ?? {};
    this.helper = options.credentialHelper ?? null;
  }

  private async run(folder: string, args: string[], input?: string, timeoutMs = 30_000): Promise<Result> {
    const env: Record<string, string | undefined> = {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes",
      LC_ALL: "C",
      ...this.env,
    };
    let proc: Bun.Subprocess<"pipe", "pipe", "pipe">;
    try {
      proc = Bun.spawn([this.bin, ...args], { cwd: folder, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    } catch {
      throw new Unavailable("no se encontró git en esta computadora: instálalo (por ejemplo con xcode-select --install) y vuelve a intentar");
    }
    if (input !== undefined) proc.stdin.write(input);
    await proc.stdin.end();
    const timer = setTimeout(() => proc.kill(), timeoutMs);
    const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    clearTimeout(timer);
    return { code, stdout, stderr };
  }

  private async ok(folder: string, args: string[], what: string, input?: string, timeoutMs?: number): Promise<string> {
    const r = await this.run(folder, args, input, timeoutMs);
    if (r.code !== 0) throw new StorageError(`git no pudo ${what}: ${firstLines(r.stderr || r.stdout) || `código ${r.code}`}`);
    return r.stdout;
  }

  private async identity(folder: string): Promise<string[]> {
    const email = await this.run(folder, ["config", "user.email"]);
    const name = await this.run(folder, ["config", "user.name"]);
    return [
      ...(email.code === 0 && email.stdout.trim() ? [] : ["-c", `user.email=${FALLBACK_EMAIL}`]),
      ...(name.code === 0 && name.stdout.trim() ? [] : ["-c", `user.name=${FALLBACK_NAME}`]),
    ];
  }

  private credentials(): string[] {
    return this.helper ? ["-c", `credential.https://github.com.helper=${this.helper}`] : [];
  }

  private async hasRef(folder: string, ref: string): Promise<boolean> {
    return (await this.run(folder, ["rev-parse", "--verify", "--quiet", ref])).code === 0;
  }

  async isRepo(folder: string): Promise<boolean> {
    return (await stat(join(folder, ".git")).catch(() => null)) !== null;
  }

  async init(folder: string, branch: string): Promise<void> {
    await this.ok(folder, ["init", "--quiet", "-b", branch], "crear el repositorio local");
  }

  async remote(folder: string): Promise<string | null> {
    const r = await this.run(folder, ["remote", "get-url", REMOTE]);
    return r.code === 0 ? r.stdout.trim() || null : null;
  }

  async setRemote(folder: string, url: string): Promise<void> {
    const current = await this.remote(folder);
    await this.ok(folder, current ? ["remote", "set-url", REMOTE, url] : ["remote", "add", REMOTE, url], "enlazar el repositorio remoto");
  }

  async changes(folder: string): Promise<ChangedPath[]> {
    return parseStatus(await this.ok(folder, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], "leer los cambios locales"));
  }

  async stage(folder: string, paths: readonly string[]): Promise<void> {
    if (!paths.length) return;
    await this.ok(folder, ["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], "preparar los archivos", `${paths.join("\0")}\0`);
  }

  async commit(folder: string, message: string): Promise<boolean> {
    const staged = await this.run(folder, ["diff", "--cached", "--quiet"]);
    if (staged.code === 0 && (await this.head(folder))) return false;
    await this.ok(folder, [...(await this.identity(folder)), "commit", "--quiet", "--allow-empty", "-m", message], "crear el commit");
    return true;
  }

  async head(folder: string): Promise<string | null> {
    const r = await this.run(folder, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    return r.code === 0 ? r.stdout.trim() : null;
  }

  async fetch(folder: string, branch: string): Promise<void> {
    const r = await this.run(folder, [...this.credentials(), "fetch", "--quiet", REMOTE, branch], undefined, NETWORK_TIMEOUT_MS);
    if (r.code === 0) return;
    if (/couldn't find remote ref/i.test(r.stderr)) return;
    throw new Unavailable(`no se pudo leer el repositorio remoto: ${firstLines(r.stderr) || `código ${r.code}`}`);
  }

  async divergence(folder: string, branch: string): Promise<Divergence> {
    const upstream = `refs/remotes/${REMOTE}/${branch}`;
    const head = await this.head(folder);
    if (!head) return { ahead: 0, behind: 0 };
    if (!(await this.hasRef(folder, upstream))) {
      const count = await this.ok(folder, ["rev-list", "--count", "HEAD"], "contar los commits");
      return { ahead: Number(count.trim()) || 0, behind: 0 };
    }
    const out = await this.ok(folder, ["rev-list", "--left-right", "--count", `HEAD...${upstream}`], "comparar con el remoto");
    const [ahead, behind] = out.trim().split(/\s+/).map(Number);
    return { ahead: ahead ?? 0, behind: behind ?? 0 };
  }

  async merge(folder: string, branch: string): Promise<MergeOutcome> {
    const upstream = `refs/remotes/${REMOTE}/${branch}`;
    if (!(await this.hasRef(folder, upstream))) return { kind: "up-to-date" };
    const { behind } = await this.divergence(folder, branch);
    if (behind === 0) return { kind: "up-to-date" };
    const links = await this.linksIn(folder, upstream);
    if (links.length) return { kind: "links", files: links };
    const r = await this.run(folder, [...(await this.identity(folder)), "-c", "core.symlinks=false", "merge", "--no-edit", "--no-verify", upstream]);
    if (r.code === 0) return { kind: "merged" };
    const conflicts = await this.run(folder, ["diff", "--name-only", "--diff-filter=U", "-z"]);
    const files = conflicts.stdout.split("\0").filter(Boolean);
    if (files.length) return { kind: "conflict", files };
    return { kind: "blocked", message: firstLines(r.stderr || r.stdout) };
  }

  private async linksIn(folder: string, ref: string): Promise<string[]> {
    const tree = await this.ok(folder, ["ls-tree", "-r", "-z", "--full-tree", ref], "revisar los archivos del equipo");
    return tree
      .split("\0")
      .filter((entry) => entry.startsWith(`${SYMLINK_MODE} `) || entry.startsWith(`${SUBMODULE_MODE} `))
      .map((entry) => entry.slice(entry.indexOf("\t") + 1));
  }

  async resolveWithOurs(folder: string, paths: readonly string[]): Promise<void> {
    await this.ok(folder, ["checkout", "--ours", "--pathspec-from-file=-", "--pathspec-file-nul"], "resolver los archivos generados", `${paths.join("\0")}\0`);
    await this.stage(folder, paths);
    await this.ok(folder, [...(await this.identity(folder)), "commit", "--quiet", "--no-edit", "--no-verify"], "cerrar la mezcla");
  }

  async abortMerge(folder: string): Promise<void> {
    await this.ok(folder, ["merge", "--abort"], "deshacer la mezcla");
  }

  async changedBetween(folder: string, from: string | null, to: string | null): Promise<string[]> {
    if (!to || from === to) return [];
    const args = from ? ["diff", "--name-only", "-z", from, to] : ["ls-tree", "-r", "--name-only", "-z", to];
    return (await this.ok(folder, args, "listar los archivos traídos")).split("\0").filter(Boolean);
  }

  async push(folder: string, branch: string): Promise<void> {
    const r = await this.run(folder, [...this.credentials(), "push", "--quiet", "-u", REMOTE, `HEAD:refs/heads/${branch}`], undefined, NETWORK_TIMEOUT_MS);
    if (r.code !== 0) throw new Unavailable(`no se pudo subir a GitHub: ${firstLines(r.stderr) || `código ${r.code}`}`);
  }

  async readLink(folder: string): Promise<RepoLink | null> {
    return parseLink(await Bun.file(join(folder, ".git", LINK_FILE)).json().catch(() => null));
  }

  async writeLink(folder: string, link: RepoLink): Promise<void> {
    await mkdir(join(folder, ".git"), { recursive: true });
    await writeFileAtomically(join(folder, ".git", LINK_FILE), `${JSON.stringify(link, null, 2)}\n`);
  }
}
