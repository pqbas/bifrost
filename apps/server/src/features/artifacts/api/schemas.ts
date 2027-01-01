import type { TerraformResponse } from "@bifrost/shared";
import { toDiagram } from "#server/shared/diagram.js";
import type { TerraformProject } from "#server/features/terraform/domain/model.js";

export const parseDiagramBody = toDiagram;

export const toOut = (project: TerraformProject): TerraformResponse => project;
