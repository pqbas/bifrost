import type { ReactElement } from "react";
import { gcpBillingUrl } from "@bifrost/shared";

export function BillingWarning({ project }: { project: string }): ReactElement {
  return (
    <p className="dp-billing-warn" role="status" data-testid="deploy-gcp-billing-warning">
      {`The Google Cloud project ${project} has no active billing account, so this deploy will probably fail. To link one, open its billing page in the Google Cloud console, choose "Link a billing account" and select an active account.`}{" "}
      <a href={gcpBillingUrl(project)} target="_blank" rel="noreferrer" data-testid="deploy-gcp-billing-link">
        {`Open the billing page of ${project}`}
      </a>
    </p>
  );
}
