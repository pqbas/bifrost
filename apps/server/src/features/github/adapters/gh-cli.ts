import {
  COLLABORATOR_PERMISSIONS,
  type CollaboratorPermission,
  type GitHubAccount,
  type GitHubCollaborator,
  type GitHubInvitation,
  type GitHubOwner,
} from "@bifrost/shared";
import { InvalidInput, NotFound, Unavailable } from "../../../shared/errors.js";
import type { CreatedRepo, InviteOutcome, NewRepo } from "../domain/model.js";
import type { GitHubHost } from "../domain/ports.js";

const HOST = "github.com";
const ACCOUNT_TTL_MS = 30_000;
const TIMEOUT_MS = 60_000;

interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

const ROLE_TO_PERMISSION: Record<string, CollaboratorPermission> = { read: "pull", write: "push" };

export function permissionOf(role: unknown): CollaboratorPermission {
  const value = text(role);
  const mapped = ROLE_TO_PERMISSION[value] ?? value;
  return (COLLABORATOR_PERMISSIONS as readonly string[]).includes(mapped) ? (mapped as CollaboratorPermission) : "pull";
}

const TOKEN_LIKE = /\b(gh[opsur]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,})\b/g;
const scrub = (s: string): string => s.replace(TOKEN_LIKE, "***").trim();

function apiMessage(r: Result): string {
  let body: unknown = null;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    body = null;
  }
  const parts: string[] = [];
  if (isRecord(body)) {
    if (body.message) parts.push(text(body.message));
    if (Array.isArray(body.errors)) for (const e of body.errors) parts.push(isRecord(e) ? text(e.message) || text(e.code) : text(e));
  }
  if (!parts.filter(Boolean).length) parts.push(r.stderr.replace(/^gh:\s*/m, ""));
  return scrub(parts.filter(Boolean).join(". "));
}

function apiError(r: Result, what: string): Error {
  const status = Number(/HTTP (\d{3})/.exec(r.stderr)?.[1] ?? 0);
  const message = `GitHub refused to ${what}: ${apiMessage(r)}`;
  if (status === 404) return new NotFound(message);
  if (status === 422) return new InvalidInput(message);
  return new Unavailable(message);
}

export class GhCli implements GitHubHost {
  readonly simulated = false;
  private cached: { at: number; account: GitHubAccount } | null = null;

  constructor(private readonly bin = "gh") {}

  get credentialHelper(): string {
    return `!${this.bin} auth git-credential`;
  }

  private async run(args: string[]): Promise<Result | null> {
    let proc: Bun.Subprocess<"ignore", "pipe", "pipe">;
    try {
      proc = Bun.spawn([this.bin, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" } });
    } catch {
      return null;
    }
    const timer = setTimeout(() => proc.kill(), TIMEOUT_MS);
    const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    clearTimeout(timer);
    return { code, stdout, stderr };
  }

  private async api(args: string[], what: string): Promise<string> {
    const r = await this.run(["api", "--hostname", HOST, ...args]);
    if (!r) throw new Unavailable("the GitHub CLI (gh) was not found");
    if (r.code !== 0) throw apiError(r, what);
    return r.stdout;
  }

  private async json(args: string[], what: string): Promise<unknown> {
    const out = await this.api(args, what);
    try {
      return JSON.parse(out);
    } catch {
      throw new Unavailable(`GitHub returned something unexpected when trying to ${what}`);
    }
  }

  private async detect(): Promise<GitHubAccount> {
    const version = await this.run(["--version"]);
    if (!version || version.code !== 0) return { state: "missing", login: null, detail: "the GitHub CLI (gh) was not found" };
    const auth = await this.run(["auth", "status", "--hostname", HOST]);
    if (!auth || auth.code !== 0) return { state: "logged-out", login: null, detail: "gh is installed but has no active session on github.com" };
    const user = await this.run(["api", "--hostname", HOST, "user", "--jq", ".login"]);
    const login = user?.code === 0 ? user.stdout.trim() : "";
    if (!login) return { state: "error", login: null, detail: scrub(user?.stderr.split("\n")[0] ?? "") || "gh could not read your GitHub user" };
    return { state: "ready", login, detail: null };
  }

  async account(refresh = false): Promise<GitHubAccount> {
    if (!refresh && this.cached && Date.now() - this.cached.at < ACCOUNT_TTL_MS) return this.cached.account;
    const account = await this.detect();
    this.cached = account.state === "ready" ? { at: Date.now(), account } : null;
    return account;
  }

  async owners(): Promise<GitHubOwner[]> {
    const account = await this.account();
    if (!account.login) return [];
    const orgs = await this.json(["user/orgs?per_page=100"], "list your organizations").catch(() => []);
    const logins = Array.isArray(orgs) ? orgs.map((o) => (isRecord(o) ? text(o.login) : "")).filter(Boolean) : [];
    return [{ login: account.login, kind: "user" }, ...logins.map((login): GitHubOwner => ({ login, kind: "org" }))];
  }

  private async protocol(): Promise<"ssh" | "https"> {
    const r = await this.run(["config", "get", "git_protocol", "--host", HOST]);
    return r?.stdout.trim() === "ssh" ? "ssh" : "https";
  }

  async createRepo(repo: NewRepo): Promise<CreatedRepo> {
    const account = await this.account();
    const personal = account.login?.toLowerCase() === repo.owner.toLowerCase();
    const path = personal ? "user/repos" : `orgs/${repo.owner}/repos`;
    const fields = ["-f", `name=${repo.name}`, "-F", `private=${repo.visibility === "private"}`, ...(repo.description ? ["-f", `description=${repo.description}`] : [])];
    const created = await this.json(["-X", "POST", path, ...fields], "create the repository").catch((err: unknown) => {
      if (err instanceof InvalidInput && /already exists/i.test(err.message)) throw new InvalidInput(`${repo.owner}/${repo.name} already exists on GitHub. Choose another name.`);
      throw err;
    });
    if (!isRecord(created) || !isRecord(created.owner)) throw new Unavailable("GitHub returned something unexpected when trying to create the repository");
    const ssh = (await this.protocol()) === "ssh";
    return {
      owner: text(created.owner.login) || repo.owner,
      name: text(created.name) || repo.name,
      url: text(created.html_url),
      cloneUrl: text(ssh ? created.ssh_url : created.clone_url),
      visibility: created.private === false ? "public" : "private",
    };
  }

  async collaborators(owner: string, name: string): Promise<GitHubCollaborator[]> {
    const list = await this.json([`repos/${owner}/${name}/collaborators?affiliation=direct&per_page=100`], "list the collaborators");
    return (Array.isArray(list) ? list : []).filter(isRecord).map((c) => ({ login: text(c.login), permission: permissionOf(c.role_name) }));
  }

  async invitations(owner: string, name: string): Promise<GitHubInvitation[]> {
    const list = await this.json([`repos/${owner}/${name}/invitations?per_page=100`], "list the invitations");
    return (Array.isArray(list) ? list : []).filter(isRecord).map((i) => ({
      id: String(i.id ?? ""),
      login: isRecord(i.invitee) ? text(i.invitee.login) : "",
      permission: permissionOf(i.permissions),
      createdAt: text(i.created_at),
    }));
  }

  async invite(owner: string, name: string, login: string, permission: CollaboratorPermission): Promise<InviteOutcome> {
    const out = await this.api(["-X", "PUT", `repos/${owner}/${name}/collaborators/${login}`, "-f", `permission=${permission}`], `invite ${login}`);
    return out.trim() ? "invited" : "updated";
  }

  async removeCollaborator(owner: string, name: string, login: string): Promise<void> {
    await this.api(["-X", "DELETE", `repos/${owner}/${name}/collaborators/${login}`], `remove ${login}`);
  }

  async cancelInvitation(owner: string, name: string, invitationId: string): Promise<void> {
    await this.api(["-X", "DELETE", `repos/${owner}/${name}/invitations/${invitationId}`], "cancel the invitation");
  }
}
