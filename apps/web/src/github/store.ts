import { useSyncExternalStore } from "react";
import type { CollaboratorPermission, CollaboratorsResponse, GitHubOwner, GitHubStatusResponse, PublishRequest } from "@bifrost/shared";
import * as api from "./api";

export type GitHubAction = "publish" | "pull" | "push" | "invite" | "remove";

export interface GitHubNotice {
  tone: "ok" | "bad";
  title: string;
  text: string;
}

export interface GitHubSnapshot {
  status: GitHubStatusResponse | null;
  loadError: string | null;
  refreshing: boolean;
  action: GitHubAction | null;
  notice: GitHubNotice | null;
  owners: GitHubOwner[] | null;
  ownersError: string | null;
  collaborators: CollaboratorsResponse | null;
  collaboratorsError: string | null;
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const initial: GitHubSnapshot = {
  status: null,
  loadError: null,
  refreshing: false,
  action: null,
  notice: null,
  owners: null,
  ownersError: null,
  collaborators: null,
  collaboratorsError: null,
};

export class GitHubStore {
  private snapshot: GitHubSnapshot = initial;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly projectId: string) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.refresh();
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): GitHubSnapshot => this.snapshot;

  private set(patch: Partial<GitHubSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  private applyStatus(status: GitHubStatusResponse): void {
    this.set({ status, loadError: null });
    if (status.repo && status.account.state === "ready") this.loadCollaborators();
  }

  readonly refresh = (): void => {
    this.set({ refreshing: true });
    api.fetchGitHubStatus(this.projectId, true).then(
      (status) => {
        this.applyStatus(status);
        this.set({ refreshing: false });
      },
      (err: unknown) => this.set({ loadError: message(err), refreshing: false }),
    );
  };

  readonly loadOwners = (): void => {
    this.set({ ownersError: null });
    api.fetchOwners(this.projectId).then(
      (r) => this.set({ owners: r.owners }),
      (err: unknown) => this.set({ ownersError: message(err), owners: [] }),
    );
  };

  readonly loadCollaborators = (): void => {
    api.fetchCollaborators(this.projectId).then(
      (collaborators) => this.set({ collaborators, collaboratorsError: null }),
      (err: unknown) => this.set({ collaboratorsError: message(err) }),
    );
  };

  readonly dismiss = (): void => this.set({ notice: null });

  private async act<T>(action: GitHubAction, work: () => Promise<T>, failTitle: string): Promise<T | null> {
    if (this.snapshot.action) return null;
    this.set({ action, notice: null });
    try {
      return await work();
    } catch (err) {
      this.set({ notice: { tone: "bad", title: failTitle, text: message(err) } });
      return null;
    } finally {
      this.set({ action: null });
    }
  }

  async publish(request: PublishRequest): Promise<boolean> {
    const status = await this.act("publish", () => api.publishRepo(this.projectId, request), "Couldn't publish");
    if (!status) return false;
    this.applyStatus(status);
    this.set({ notice: { tone: "ok", title: "Published to GitHub", text: `${status.repo?.owner}/${status.repo?.name} now has the code, the handoff and the Terraform. Invite your team below.` } });
    return true;
  }

  async pull(): Promise<void> {
    const result = await this.act("pull", () => api.pullChanges(this.projectId), "Couldn't pull changes");
    if (!result) return this.refresh();
    this.applyStatus(result.status);
    this.set({ notice: { tone: "ok", title: "Changes pulled", text: result.message } });
  }

  async push(): Promise<void> {
    const result = await this.act("push", () => api.pushChanges(this.projectId), "Couldn't push changes");
    if (!result) return this.refresh();
    this.applyStatus(result.status);
    this.set({ notice: { tone: "ok", title: "Changes pushed", text: result.message } });
  }

  async invite(username: string, permission: CollaboratorPermission): Promise<boolean> {
    const collaborators = await this.act("invite", () => api.inviteCollaborator(this.projectId, username, permission), "Couldn't invite");
    if (!collaborators) return false;
    this.set({ collaborators, collaboratorsError: null });
    return true;
  }

  async remove(login: string): Promise<void> {
    const collaborators = await this.act("remove", () => api.removeCollaborator(this.projectId, login), `Couldn't remove ${login}`);
    if (collaborators) this.set({ collaborators });
  }

  async cancel(invitationId: string): Promise<void> {
    const collaborators = await this.act("remove", () => api.cancelInvitation(this.projectId, invitationId), "Couldn't cancel the invite");
    if (collaborators) this.set({ collaborators });
  }
}

const stores = new Map<string, GitHubStore>();

export function githubStoreFor(projectId: string): GitHubStore {
  let store = stores.get(projectId);
  if (!store) {
    store = new GitHubStore(projectId);
    stores.set(projectId, store);
  }
  return store;
}

export function useGitHub(projectId: string): { store: GitHubStore; state: GitHubSnapshot } {
  const store = githubStoreFor(projectId);
  return { store, state: useSyncExternalStore(store.subscribe, store.getSnapshot) };
}
