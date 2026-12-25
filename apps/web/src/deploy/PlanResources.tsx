import type { ReactElement } from "react";
import type { ChangeAction, PlanSummary, PlannedResource, ResourceStatus } from "@bifrost/shared";

const SYMBOL: Record<ChangeAction, string> = { create: "+", update: "~", delete: "−", replace: "±" };
const ACTION_TEXT: Record<ChangeAction, string> = { create: "crear", update: "cambiar", delete: "destruir", replace: "reemplazar" };

function statusText(status: ResourceStatus | null, action: ChangeAction): string {
  if (status === null) return ACTION_TEXT[action];
  if (status === "pending") return "pendiente";
  if (status === "failed") return "falló";
  if (status === "running") return action === "delete" ? "destruyendo…" : action === "update" ? "cambiando…" : "creando…";
  return action === "delete" ? "destruido" : action === "update" ? "cambiado" : "creado";
}

interface Group {
  key: string;
  title: string;
  resources: PlannedResource[];
}

function groupResources(resources: PlannedResource[], labels: ReadonlyMap<string, string>): Group[] {
  const groups = new Map<string, Group>();
  for (const r of resources) {
    const key = r.nodeIds.join("|") || "project";
    const title = r.nodeIds.length ? r.nodeIds.map((id) => labels.get(id) ?? "Bloque borrado").join(" → ") : "Proyecto";
    const group = groups.get(key) ?? { key, title, resources: [] };
    group.resources.push(r);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function PlanCounts({ plan }: { plan: PlanSummary }): ReactElement {
  return (
    <div className="dp-counts" data-testid="deploy-counts">
      <span className={`dp-count add${plan.add ? "" : " zero"}`}>
        <strong>+{plan.add}</strong> crear
      </span>
      <span className={`dp-count change${plan.change ? "" : " zero"}`}>
        <strong>~{plan.change}</strong> cambiar
      </span>
      <span className={`dp-count destroy${plan.destroy ? "" : " zero"}`}>
        <strong>−{plan.destroy}</strong> destruir
      </span>
    </div>
  );
}

export function PlanResources({ plan, labels }: { plan: PlanSummary; labels: ReadonlyMap<string, string> }): ReactElement {
  return (
    <div className="dp-plan" data-testid="deploy-resources">
      <PlanCounts plan={plan} />
      <div className="dp-groups">
        {groupResources(plan.resources, labels).map((g) => (
          <div key={g.key}>
            <div className="dp-group-title">{g.title}</div>
            {g.resources.map((r) => (
              <div key={r.address} className={`dp-res ${r.action}${r.status ? ` st-${r.status}` : ""}`} title={r.address}>
                <span className="dp-sym">{SYMBOL[r.action]}</span>
                <span className="dp-addr">{r.address}</span>
                <span className="dp-state">{statusText(r.status, r.action)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
