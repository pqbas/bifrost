import type { ReactElement } from "react";
import { gcpBillingUrl } from "@bifrost/shared";
import { Callout } from "../../design/Callout";

export function BillingWarning({ project }: { project: string }): ReactElement {
  return (
    <Callout tone="warning" className="dp-billing" role="status" data-testid="deploy-gcp-billing-warning">
      {`${project} has no billing account, so the deploy will fail.`}{" "}
      <a href={gcpBillingUrl(project)} target="_blank" rel="noreferrer" data-testid="deploy-gcp-billing-link">
        Link billing
      </a>
    </Callout>
  );
}
