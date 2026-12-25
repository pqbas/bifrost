import type { TerraformResponse } from "@bifrost/shared";
import { toDiagram } from "../../../shared/diagram.js";
import type { TerraformProject } from "../../terraform/domain/model.js";

export const parseDiagramBody = toDiagram;

export const toOut = (project: TerraformProject): TerraformResponse => project;
