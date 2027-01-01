import type { NamedNode } from "../model.js";

export const sfnTemplateVariable = (lambda: NamedNode): string => `${lambda.tfName}_arn`;
