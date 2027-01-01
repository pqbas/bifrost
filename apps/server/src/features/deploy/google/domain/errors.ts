import { InvalidInput, Unavailable, type DomainError } from "../../../../shared/errors.js";

export class GoogleCheckFailed extends Unavailable {
  constructor(
    readonly reason: string,
    readonly unreachable: boolean,
  ) {
    super(`Could not check the Google Cloud account: ${reason}. Try again.`, "gcp_check_failed");
  }
}

/** Problems of the Google Cloud login and target, each with the code that the app uses to tell them apart. */
export const googleErrors = {
  missing: (binary: string): DomainError => new Unavailable(`Could not run "${binary}". Install the Google Cloud CLI or set BIFROST_GCLOUD_BIN.`, "gcloud_missing"),
  loginRequired: (): DomainError =>
    new InvalidInput('You are not signed in to Google Cloud or the session expired. Run "gcloud auth application-default login" and try again.', "gcloud_login_required"),
  targetMissing: (): DomainError => new InvalidInput("Choose the Google Cloud project and region first.", "gcp_target_missing"),
  projectInaccessible: (account: string, project: string): DomainError =>
    new InvalidInput(`${account} can't access the Google Cloud project ${project}. Choose another project or ask its owner for access.`, "gcp_project_inaccessible"),
  checkFailed: (reason: string): DomainError => new GoogleCheckFailed(reason, false),
  unreachable: (reason: string): DomainError => new GoogleCheckFailed(reason, true),
};
