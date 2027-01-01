import { GCP_BLOCKS, type BlockKind, type GoogleKind } from "@bifrost/shared";
import type { Item } from "#server/features/terraform/domain/hcl.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import type { Output } from "../contract/terraform.js";
import { cloudsOfService } from "../external-service/clouds.js";
import { GoogleBlockTerraform } from "./contract.js";
import { googleExternalService } from "./external-service.js";
import { GCP_SERVER_BLOCKS } from "./index.js";

export interface GoogleSide {
  readonly terraform: Pick<GoogleBlockTerraform, "apis" | "serviceAccount">;
}

class NothingOnGoogleTerraform extends GoogleBlockTerraform {
  resources(): Item[] {
    return [];
  }

  outputs(): Output[] {
    return [];
  }

  apis(_t: Topology, _n: NamedNode): readonly string[] {
    return [];
  }
}

class ExternalServiceOnGoogleTerraform extends NothingOnGoogleTerraform {
  override apis(t: Topology, n: NamedNode): readonly string[] {
    return cloudsOfService(t, n).includes("gcp") ? googleExternalService.apis : [];
  }
}

const NOTHING_ON_GOOGLE: GoogleSide = { terraform: new NothingOnGoogleTerraform() };
const EXTERNAL_SERVICE_ON_GOOGLE: GoogleSide = { terraform: new ExternalServiceOnGoogleTerraform() };

const isGoogle = (kind: BlockKind): kind is GoogleKind => Object.hasOwn(GCP_BLOCKS, kind);

export function googleSide(kind: BlockKind): GoogleSide {
  if (isGoogle(kind)) return GCP_SERVER_BLOCKS[kind];
  return kind === "externalService" ? EXTERNAL_SERVICE_ON_GOOGLE : NOTHING_ON_GOOGLE;
}
