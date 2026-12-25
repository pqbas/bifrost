import type { SyncResultResponse } from "@bifrost/shared";
import { Conflict } from "../../../shared/errors.js";
import { classifyChanges, isRegenerated } from "../domain/paths.js";
import { fetchRemote, now, readProject, regenerate, requireLink, statusOf, type GitHubDeps } from "./context.js";

const SAVE_LOCAL_COMMIT = "Bifrost: guarda los cambios locales antes de traer los del equipo";
const PUSH_COMMIT = "Bifrost: actualiza la documentación, el Terraform y el código inicial";

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function conflictMessage(files: readonly string[], folder: string): string {
  return [
    `Los cambios del equipo en GitHub y los cambios de esta carpeta tocan los mismos archivos: ${files.join(", ")}.`,
    "No se cambió nada: el código del equipo sigue en GitHub y el tuyo sigue en esta carpeta.",
    `Para unirlos, abre una terminal en ${folder}, ejecuta git pull y resuelve el conflicto, o pide al equipo que integre tu cambio.`,
  ].join(" ");
}

function linksMessage(files: readonly string[]): string {
  return [
    `Los cambios del equipo en GitHub traen enlaces simbólicos o submódulos: ${files.join(", ")}.`,
    "Bifrost no los trae porque un enlace puede apuntar a archivos fuera del proyecto, como tus credenciales de AWS, y terminar empaquetado en un despliegue.",
    "No se cambió nada en la carpeta. Pide al equipo que reemplace esos enlaces por los archivos reales y vuelve a traer los cambios.",
  ].join(" ");
}

export async function pullChanges(deps: GitHubDeps, projectId: string): Promise<SyncResultResponse> {
  return deps.locks.with(projectId, "github", async () => {
    const { project, snapshot } = await readProject(deps, projectId);
    const folder = project.folder;
    let link = await requireLink(deps, folder);
    link = await fetchRemote(deps, folder, link);
    const outcome = await deps.uow.run(async () => {
      const local = classifyChanges(await deps.git.changes(folder), snapshot);
      await deps.git.stage(folder, local.bifrost);
      if (local.bifrost.length) await deps.git.commit(folder, PUSH_COMMIT);
      await deps.git.stage(folder, local.other);
      const saved = local.other.length > 0 && (await deps.git.commit(folder, SAVE_LOCAL_COMMIT));
      const before = await deps.git.head(folder);
      const merge = await deps.git.merge(folder, link.branch);
      if (merge.kind === "links") throw new Conflict(linksMessage(merge.files));
      if (merge.kind === "blocked") throw new Conflict(`git no pudo traer los cambios: ${merge.message}. No se cambió nada en la carpeta.`);
      if (merge.kind === "conflict" && !merge.files.every(isRegenerated)) {
        await deps.git.abortMerge(folder);
        throw new Conflict(conflictMessage(merge.files, folder));
      }
      if (merge.kind === "conflict") await deps.git.resolveWithOurs(folder, merge.files);
      return { saved, files: await deps.git.changedBetween(folder, before, await deps.git.head(folder)) };
    });
    const state = await regenerate(deps, projectId);
    await deps.git.writeLink(folder, { ...link, lastPull: now() });
    const message = outcome.files.length
      ? `Se trajeron ${plural(outcome.files.length, "archivo", "archivos")} del equipo. El próximo despliegue usa este código.`
      : "Ya estabas al día: no hay cambios nuevos del equipo.";
    const savedNote = outcome.saved ? " Tus cambios locales de código quedaron guardados en un commit local antes de traer." : "";
    return { message: message + savedNote, files: outcome.files, status: await statusOf(deps, state, false) };
  });
}

export async function pushChanges(deps: GitHubDeps, projectId: string): Promise<SyncResultResponse> {
  return deps.locks.with(projectId, "github", async () => {
    const state = await regenerate(deps, projectId);
    const folder = state.project.folder;
    let link = await requireLink(deps, folder);
    link = await fetchRemote(deps, folder, link);
    const { behind } = await deps.git.divergence(folder, link.branch);
    if (behind > 0)
      throw new Conflict(`hay ${plural(behind, "cambio", "cambios")} del equipo en GitHub que aún no traes. Usa "Traer cambios" primero y luego "Subir cambios".`);
    const { bifrost } = classifyChanges(await deps.git.changes(folder), state.snapshot);
    const committed = await deps.uow.run(async () => {
      await deps.git.stage(folder, bifrost);
      return bifrost.length > 0 && (await deps.git.commit(folder, PUSH_COMMIT));
    });
    const { ahead } = await deps.git.divergence(folder, link.branch);
    if (ahead === 0) return { message: "No hay nada nuevo de Bifrost para subir.", files: [], status: await statusOf(deps, state, false) };
    await deps.git.push(folder, link.branch);
    await deps.git.writeLink(folder, { ...link, lastPush: now() });
    const message = committed
      ? `Se subieron ${plural(bifrost.length, "archivo generado", "archivos generados")} por Bifrost a GitHub.`
      : `Se subieron ${plural(ahead, "commit pendiente", "commits pendientes")} a GitHub.`;
    return { message, files: bifrost, status: await statusOf(deps, await readProject(deps, projectId), false) };
  });
}
