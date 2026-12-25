import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { CollaboratorPermission, GhState, GitHubAccount, GitHubCollaborator, GitHubInvitation, GitHubOwner } from "@bifrost/shared";
import { InvalidInput, NotFound, Unavailable } from "../../../shared/errors.js";
import { writeFileAtomically } from "../../../storage/project-folders.js";
import type { CreatedRepo, InviteOutcome, NewRepo } from "../domain/model.js";
import type { GitHubHost } from "../domain/ports.js";

export interface SimulatedGitHubOptions {
  root: string;
  state?: GhState;
  login?: string;
  orgs?: string[];
  gitBin?: string;
}

interface RepoRecord {
  visibility: "private" | "public";
  collaborators: GitHubCollaborator[];
  invitations: GitHubInvitation[];
  nextInvitation: number;
}

const DETAILS: Record<GhState, string | null> = {
  ready: null,
  missing: "no se encontró la CLI de GitHub (gh)",
  "logged-out": "gh está instalado pero no tiene una sesión activa en github.com",
  error: "gh no pudo leer tu usuario de GitHub",
};

export class SimulatedGitHub implements GitHubHost {
  readonly simulated = true;
  state: GhState;
  readonly login: string;
  readonly orgs: string[];
  readonly root: string;
  private readonly gitBin: string;

  constructor(options: SimulatedGitHubOptions) {
    this.root = options.root;
    this.state = options.state ?? "ready";
    this.login = options.login ?? "bifrost-dev";
    this.orgs = options.orgs ?? ["acme-labs"];
    this.gitBin = options.gitBin ?? "git";
  }

  remotePath(owner: string, name: string): string {
    return join(this.root, owner.toLowerCase(), `${name}.git`);
  }

  private recordFile(owner: string, name: string): string {
    return join(this.root, owner.toLowerCase(), `${name}.json`);
  }

  private ensureReady(): void {
    if (this.state !== "ready") throw new Unavailable(DETAILS[this.state] ?? "gh no está listo");
  }

  private async record(owner: string, name: string): Promise<RepoRecord> {
    this.ensureReady();
    const raw = (await Bun.file(this.recordFile(owner, name)).json().catch(() => null)) as RepoRecord | null;
    if (!raw) throw new NotFound(`GitHub no permitió leer el repositorio: ${owner}/${name} no existe`);
    return raw;
  }

  private async save(owner: string, name: string, record: RepoRecord): Promise<void> {
    await writeFileAtomically(this.recordFile(owner, name), `${JSON.stringify(record, null, 2)}\n`);
  }

  async account(): Promise<GitHubAccount> {
    return { state: this.state, login: this.state === "ready" ? this.login : null, detail: DETAILS[this.state] };
  }

  async owners(): Promise<GitHubOwner[]> {
    this.ensureReady();
    return [{ login: this.login, kind: "user" }, ...this.orgs.map((login): GitHubOwner => ({ login, kind: "org" }))];
  }

  async createRepo(repo: NewRepo): Promise<CreatedRepo> {
    this.ensureReady();
    const known = [this.login, ...this.orgs].map((o) => o.toLowerCase());
    if (!known.includes(repo.owner.toLowerCase())) throw new NotFound(`GitHub no permitió crear el repositorio: no tienes acceso a ${repo.owner}`);
    const path = this.remotePath(repo.owner, repo.name);
    if (await stat(path).catch(() => null)) throw new InvalidInput("GitHub no permitió crear el repositorio: name already exists on this account");
    await mkdir(path, { recursive: true });
    const proc = Bun.spawn([this.gitBin, "init", "--quiet", "--bare", "-b", "main", path], { stdout: "ignore", stderr: "pipe", env: process.env });
    if ((await proc.exited) !== 0) throw new Unavailable("no se pudo crear el repositorio simulado");
    await this.save(repo.owner, repo.name, {
      visibility: repo.visibility,
      collaborators: [{ login: this.login, permission: "admin" }],
      invitations: [],
      nextInvitation: 1,
    });
    return { owner: repo.owner, name: repo.name, url: `https://github.com/${repo.owner}/${repo.name}`, cloneUrl: path, visibility: repo.visibility };
  }

  async collaborators(owner: string, name: string): Promise<GitHubCollaborator[]> {
    return (await this.record(owner, name)).collaborators;
  }

  async invitations(owner: string, name: string): Promise<GitHubInvitation[]> {
    return (await this.record(owner, name)).invitations;
  }

  async invite(owner: string, name: string, login: string, permission: CollaboratorPermission): Promise<InviteOutcome> {
    const record = await this.record(owner, name);
    if (login.toLowerCase() === "no-such-user") throw new NotFound(`GitHub no permitió invitar a ${login}: Not Found`);
    const member = record.collaborators.find((c) => c.login.toLowerCase() === login.toLowerCase());
    if (member) {
      member.permission = permission;
      await this.save(owner, name, record);
      return "updated";
    }
    const pending = record.invitations.find((i) => i.login.toLowerCase() === login.toLowerCase());
    if (pending) pending.permission = permission;
    else record.invitations.push({ id: String(record.nextInvitation++), login, permission, createdAt: new Date().toISOString() });
    await this.save(owner, name, record);
    return "invited";
  }

  async acceptInvitation(owner: string, name: string, login: string): Promise<void> {
    const record = await this.record(owner, name);
    const invitation = record.invitations.find((i) => i.login.toLowerCase() === login.toLowerCase());
    if (!invitation) throw new NotFound(`invitation for ${login}`);
    record.invitations = record.invitations.filter((i) => i !== invitation);
    record.collaborators.push({ login: invitation.login, permission: invitation.permission });
    await this.save(owner, name, record);
  }

  async removeCollaborator(owner: string, name: string, login: string): Promise<void> {
    const record = await this.record(owner, name);
    record.collaborators = record.collaborators.filter((c) => c.login.toLowerCase() !== login.toLowerCase());
    await this.save(owner, name, record);
  }

  async cancelInvitation(owner: string, name: string, invitationId: string): Promise<void> {
    const record = await this.record(owner, name);
    if (!record.invitations.some((i) => i.id === invitationId)) throw new NotFound(`GitHub no permitió cancelar la invitación ${invitationId}`);
    record.invitations = record.invitations.filter((i) => i.id !== invitationId);
    await this.save(owner, name, record);
  }
}
