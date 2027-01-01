import { name } from "../spec-form";
import { googleSpecInspector } from "./contract";

export const workflowsInspector = googleSpecInspector("workflows", { sections: [{ title: "Workflow", fields: [name("workflowName", "Workflow name")] }] });
