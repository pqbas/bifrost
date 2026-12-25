import { Conflict } from "./errors.js";

export type ProjectOperation = "deploy" | "github";

const BUSY: Record<ProjectOperation, string> = {
  deploy: "Hay un despliegue en curso en este proyecto. Espera a que termine e inténtalo de nuevo.",
  github: "Hay una operación de GitHub en curso en este proyecto. Espera a que termine e inténtalo de nuevo.",
};

export class ProjectLocks {
  private readonly held = new Map<string, ProjectOperation>();

  acquire(projectId: string, operation: ProjectOperation): void {
    const holder = this.held.get(projectId);
    if (holder) throw new Conflict(BUSY[holder]);
    this.held.set(projectId, operation);
  }

  release(projectId: string, operation: ProjectOperation): void {
    if (this.held.get(projectId) === operation) this.held.delete(projectId);
  }

  async with<T>(projectId: string, operation: ProjectOperation, work: () => Promise<T>): Promise<T> {
    this.acquire(projectId, operation);
    try {
      return await work();
    } finally {
      this.release(projectId, operation);
    }
  }

  holds(projectId: string, operation: ProjectOperation): boolean {
    return this.held.get(projectId) === operation;
  }

  anyHeld(): boolean {
    return this.held.size > 0;
  }

  holdsAny(operation: ProjectOperation): boolean {
    for (const held of this.held.values()) if (held === operation) return true;
    return false;
  }
}
