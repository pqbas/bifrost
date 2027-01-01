import type { GCP_BLOCKS } from "@bifrost/shared";
import gcpApiGateway from "./cloud_api_gateway.svg";
import cloudLoadBalancing from "./cloud_load_balancing.svg";
import cloudRun from "./cloud_run.svg";
import cloudFunctions from "./cloud_functions.svg";
import firestore from "./firestore.svg";
import cloudSql from "./cloud_sql.svg";
import memorystore from "./memorystore.svg";
import cloudStorage from "./cloud_storage.svg";
import pubsub from "./pubsub.svg";
import eventarc from "./eventarc.svg";
import cloudScheduler from "./cloud_scheduler.svg";
import workflows from "./workflows.svg";
import vertexAi from "./vertexai.svg";

/** Official icons, unmodified. */
export const GCP_ICONS: Readonly<Record<keyof typeof GCP_BLOCKS, string>> = {
  gcpApiGateway,
  cloudLoadBalancing,
  cloudRun,
  cloudFunctions,
  firestore,
  cloudSql,
  memorystore,
  cloudStorage,
  pubsub,
  eventarc,
  cloudScheduler,
  workflows,
  vertexAi,
};
