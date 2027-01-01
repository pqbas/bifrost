import type { ReactElement } from "react";
import { adoptedResourceText, type AdoptionStatus, type RunAdoption } from "@bifrost/shared";
import { Callout, type CalloutTone } from "../design/Callout";

const TONES: Readonly<Record<AdoptionStatus, CalloutTone>> = {
  checking: "info",
  waiting: "warning",
  adopting: "info",
  adopted: "success",
  rejected: "error",
  failed: "error",
  cancelled: "info",
  discarded: "info",
};

export function AdoptionNotice({ adoption }: { adoption: RunAdoption }): ReactElement {
  const isMessageInErrors = adoption.status === "rejected";
  return (
    <Callout tone={TONES[adoption.status]} stack data-testid="deploy-adoption" data-adoption-status={adoption.status}>
      {isMessageInErrors ? null : <p role="status">{adoption.message}</p>}
      <ul className="dp-adoption-list">
        {adoption.resources.map((r) => (
          <li key={r.address} title={r.address} data-testid="deploy-adoption-resource" data-outcome={r.outcome} data-reason={r.reason ?? ""}>
            {adoptedResourceText(r)}
          </li>
        ))}
      </ul>
    </Callout>
  );
}
