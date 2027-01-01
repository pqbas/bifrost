import { maskAccount, type DeployRun, type DeployStatusResponse, type Deployment } from "@bifrost/shared";
import { TARGET_CLOUDS } from "./clouds";

const join = (parts: readonly (string | null | undefined | false)[]): string => parts.filter(Boolean).join(" · ");

/** Where the next deploy goes, in one line. */
export const targetPlace = ({ settings, targets }: Pick<DeployStatusResponse, "settings" | "targets">): string =>
  join(targets.deploy.flatMap((cloud) => TARGET_CLOUDS[cloud].place(settings)));

export const runPlace = ({ profile, region, account, gcp }: DeployRun): string =>
  join([profile, region, maskAccount(account), gcp?.project, gcp?.region]);

export const deploymentPlace = ({ account, region, gcp }: Deployment): string => join([maskAccount(account), region, gcp?.project, gcp?.region]);
