import { cloudOfKind, DEFAULT_PROVIDER, externalServiceBaseUrl, externalServiceLabel, type CloudProvider } from "@bifrost/shared";
import { lit, type Item, type Value } from "#server/features/terraform/domain/hcl.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { settings } from "#server/features/terraform/domain/topology.js";
import { BlockTerraform, type CommonNeed, type Output } from "../contract/terraform.js";
import type { AccessGrant } from "../model.js";
import { EXTERNAL_SERVICE_CLOUDS, partsOfService } from "./clouds.js";

/** Output that tells the deploy where to write the key in each cloud. */
export const secretOutput = (n: NamedNode, cloud: CloudProvider): string => `${n.tfName}_${EXTERNAL_SERVICE_CLOUDS[cloud].outputSuffix}`;

class ExternalServiceTerraform extends BlockTerraform<AccessGrant, CommonNeed> {
  resources(t: Topology, n: NamedNode): Item[] {
    return partsOfService(t, n).flatMap((part) => part.secret(t, n));
  }

  outputs(n: NamedNode, t: Topology): Output[] {
    return partsOfService(t, n).map((part) => ({ suffix: part.outputSuffix, value: part.outputValue(n), description: part.outputDescription(n) }));
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return partsOfService(t, n).flatMap((part) => part.unused(t, n));
  }

  override grant(to: NamedNode, from: NamedNode): AccessGrant {
    const s = settings.externalService(to);
    const url = externalServiceBaseUrl(s);
    const urlEnv: Array<[string, Value]> = url ? [[`${to.envPrefix}_BASE_URL`, lit(url)]] : [];
    const part = EXTERNAL_SERVICE_CLOUDS[cloudOfKind(from.kind) ?? DEFAULT_PROVIDER];
    const { permission, env, ...access } = part.grant(to);
    return {
      ...access,
      env: [env, ...urlEnv],
      summary: `${permission} on the ${externalServiceLabel(s)} key + secret ${part.words.reference}${url ? " and base URL" : ""} env vars`,
    };
  }
}

export const externalServiceTerraform = new ExternalServiceTerraform();
