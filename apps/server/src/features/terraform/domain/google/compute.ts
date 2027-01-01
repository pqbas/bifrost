import type { Item, Value } from "../hcl.js";
import { block, attr, lit, raw, str } from "../hcl.js";
import { accessEnvironment } from "../compute.js";
import type { NamedNode, Topology } from "../model.js";
import { incoming, outgoing } from "../topology.js";
import type { EnvVar } from "@bifrost/shared";
import type { GoogleRole } from "./model.js";

/** Name of the Cloud Run service behind a compute block. A 2nd gen function runs on one with its same name. */
export const serviceName = (n: NamedNode): Value => raw(n.kind === "cloudFunctions" ? `google_cloudfunctions2_function.${n.tfName}.name` : `google_cloud_run_v2_service.${n.tfName}.name`);

export const serviceUrlRef = (n: NamedNode): string =>
  n.kind === "cloudFunctions" ? `google_cloudfunctions2_function.${n.tfName}.service_config[0].uri` : `google_cloud_run_v2_service.${n.tfName}.uri`;

export const serviceUrl = (n: NamedNode): Value => raw(serviceUrlRef(n));

export const isGoogleCompute = (n: NamedNode): boolean => n.kind === "cloudRun" || n.kind === "cloudFunctions";

export const invokerRole = (n: NamedNode): GoogleRole => ({ role: "roles/run.invoker", scope: { on: "service", service: serviceName(n) } });

export const behindBalancer = (t: Topology, n: NamedNode): boolean => incoming(t, n, "balancerBackend").length > 0;

/** Compute joins the default network only to reach a Memorystore. */
export const joinsNetwork = (t: Topology, n: NamedNode): boolean => outgoing(t, n, "access").some((c) => c.to.kind === "memorystore");

export const DEFAULT_NETWORK = "default";

/** Variables of the wires first: they win over a manual one with the same name. */
export function googleEnvironment(t: Topology, n: NamedNode, manual: readonly EnvVar[]): Array<[string, Value]> {
  const wired = accessEnvironment(t, n);
  const taken = new Set(wired.map(([key]) => key));
  return [...wired, ...manual.filter((v) => !taken.has(v.key)).map((v): [string, Value] => [v.key, lit(v.value)])];
}

export const oidcToken = (email: Value, audience: Value): Item => block("oidc_token", [], [attr("service_account_email", email), attr("audience", audience)]);

export const jsonHeaders: Value = { k: "obj", entries: [["Content-Type", str("application/json")]] };
