import type { GoogleInspectors } from "./contract";
import { gcpApiGatewayInspector } from "./api-gateway";
import { cloudFunctionsInspector } from "./cloud-functions";
import { cloudLoadBalancingInspector } from "./cloud-load-balancing";
import { cloudRunInspector } from "./cloud-run";
import { cloudSchedulerInspector } from "./cloud-scheduler";
import { cloudSqlInspector } from "./cloud-sql";
import { cloudStorageInspector } from "./cloud-storage";
import { eventarcInspector } from "./eventarc";
import { firestoreInspector } from "./firestore";
import { memorystoreInspector } from "./memorystore";
import { pubsubInspector } from "./pubsub";
import { vertexAiInspector } from "./vertex-ai";
import { workflowsInspector } from "./workflows";

export const GCP_INSPECTORS: GoogleInspectors = {
  cloudRun: cloudRunInspector,
  cloudFunctions: cloudFunctionsInspector,
  gcpApiGateway: gcpApiGatewayInspector,
  cloudLoadBalancing: cloudLoadBalancingInspector,
  firestore: firestoreInspector,
  cloudSql: cloudSqlInspector,
  memorystore: memorystoreInspector,
  cloudStorage: cloudStorageInspector,
  pubsub: pubsubInspector,
  eventarc: eventarcInspector,
  cloudScheduler: cloudSchedulerInspector,
  workflows: workflowsInspector,
  vertexAi: vertexAiInspector,
};
