import type { ReactElement } from "react";
import { adoptedResourceText, type RunAdoption } from "@bifrost/shared";

export function AdoptionNotice({ adoption }: { adoption: RunAdoption }): ReactElement {
  const isMessageInErrors = adoption.status === "rejected";
  return (
    <section className={`dp-adoption ${adoption.status}`} data-testid="deploy-adoption" data-adoption-status={adoption.status}>
      {isMessageInErrors ? null : <p role="status">{adoption.message}</p>}
      <ul>
        {adoption.resources.map((r) => (
          <li key={r.address} title={r.address} data-testid="deploy-adoption-resource" data-outcome={r.outcome} data-reason={r.reason ?? ""}>
            {adoptedResourceText(r)}
          </li>
        ))}
      </ul>
    </section>
  );
}
