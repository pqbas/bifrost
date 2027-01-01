import type { GoogleServerBlocks } from "../model.js";
import { gcpApiGatewayServer } from "./api-gateway/index.js";
import { cloudFunctionsServer } from "./cloud-functions/index.js";
import { cloudLoadBalancingServer } from "./cloud-load-balancing/index.js";
import { cloudRunServer } from "./cloud-run/index.js";
import { cloudSchedulerServer } from "./cloud-scheduler/index.js";
import { cloudSqlServer } from "./cloud-sql/index.js";
import { cloudStorageServer } from "./cloud-storage/index.js";
import { eventarcServer } from "./eventarc/index.js";
import { firestoreServer } from "./firestore/index.js";
import { memorystoreServer } from "./memorystore/index.js";
import { pubsubServer } from "./pubsub/index.js";
import { vertexAiServer } from "./vertex-ai/index.js";
import { workflowsServer } from "./workflows/index.js";

export const GCP_SERVER_BLOCKS: GoogleServerBlocks = {
  gcpApiGateway: gcpApiGatewayServer,
  cloudLoadBalancing: cloudLoadBalancingServer,
  cloudRun: cloudRunServer,
  cloudFunctions: cloudFunctionsServer,
  firestore: firestoreServer,
  cloudSql: cloudSqlServer,
  memorystore: memorystoreServer,
  cloudStorage: cloudStorageServer,
  pubsub: pubsubServer,
  eventarc: eventarcServer,
  cloudScheduler: cloudSchedulerServer,
  workflows: workflowsServer,
  vertexAi: vertexAiServer,
};
