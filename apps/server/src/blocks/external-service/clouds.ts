import { CLOUD_IDS, DEFAULT_PROVIDER, type CloudProvider } from "@bifrost/shared";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { awsExternalService } from "../aws/external-service.js";
import { googleExternalService } from "../google/external-service.js";
import type { ExternalServiceClouds, ExternalServicePart } from "./model.js";

export const EXTERNAL_SERVICE_CLOUDS: ExternalServiceClouds = {
  get aws() {
    return awsExternalService;
  },
  get gcp() {
    return googleExternalService;
  },
};

export const allServiceClouds = (): ExternalServicePart[] => CLOUD_IDS.map((cloud) => EXTERNAL_SERVICE_CLOUDS[cloud]);

export const cloudsOfService = (t: Topology, n: NamedNode): readonly CloudProvider[] => t.externalClouds.get(n.node.id) ?? [DEFAULT_PROVIDER];

export const partsOfService = (t: Topology, n: NamedNode): ExternalServicePart[] => cloudsOfService(t, n).map((cloud) => EXTERNAL_SERVICE_CLOUDS[cloud]);
