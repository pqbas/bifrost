import type { GcpTarget, GOOGLE_ADOPTABLE_TYPES } from "@bifrost/shared";

export const GOOGLE_IMPORT_IDS: Readonly<Record<keyof typeof GOOGLE_ADOPTABLE_TYPES, (name: string, place: Pick<GcpTarget, "project">) => string>> = {
  google_api_gateway_api: (name, { project }) => `projects/${project}/locations/global/apis/${name}`,
};
