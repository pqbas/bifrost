import { gcpApiGatewayBlock } from "./api-gateway.js";
import { cloudFunctionsBlock } from "./cloud-functions.js";
import { cloudLoadBalancingBlock } from "./cloud-load-balancing.js";
import { cloudRunBlock } from "./cloud-run.js";
import { cloudSchedulerBlock } from "./cloud-scheduler.js";
import { cloudSqlBlock } from "./cloud-sql.js";
import { cloudStorageBlock } from "./cloud-storage.js";
import { eventarcBlock } from "./eventarc.js";
import { firestoreBlock } from "./firestore.js";
import { memorystoreBlock } from "./memorystore.js";
import { pubsubBlock } from "./pubsub.js";
import { vertexAiBlock } from "./vertex-ai.js";
import { workflowsBlock } from "./workflows.js";

export const GCP_BLOCKS = {
  gcpApiGateway: gcpApiGatewayBlock,
  cloudLoadBalancing: cloudLoadBalancingBlock,
  cloudRun: cloudRunBlock,
  cloudFunctions: cloudFunctionsBlock,
  firestore: firestoreBlock,
  cloudSql: cloudSqlBlock,
  memorystore: memorystoreBlock,
  cloudStorage: cloudStorageBlock,
  pubsub: pubsubBlock,
  eventarc: eventarcBlock,
  cloudScheduler: cloudSchedulerBlock,
  workflows: workflowsBlock,
  vertexAi: vertexAiBlock,
} as const;

export type GoogleKind = keyof typeof GCP_BLOCKS;

export * from "./api-gateway.js";
export * from "./cloud-functions.js";
export * from "./cloud-load-balancing.js";
export * from "./cloud-run.js";
export * from "./cloud-scheduler.js";
export * from "./cloud-sql.js";
export * from "./cloud-storage.js";
export * from "./eventarc.js";
export * from "./firestore.js";
export * from "./memorystore.js";
export * from "./names.js";
export * from "./pubsub.js";
export * from "./vertex-ai.js";
export * from "./workflows.js";
