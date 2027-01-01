import { expect, test } from "bun:test";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { emptyWorkspace, node } from "../../fixtures.js";

const diagram = { ...emptyWorkspace(), nodes: [node("q", "sqs", "Orders"), node("t", "pubsub", "Events"), node("g", "gcpApiGateway", "Entry")] };
const textOf = (projectId?: string): string =>
  generateTerraform(diagram, projectId ? { projectId } : {})
    .files.map((f) => f.content)
    .join("\n");

test("the project id is only in the files generated for a run, in every provider", () => {
  expect(textOf()).not.toMatch(/BifrostProjectId|bifrost-project-id/);
  const ofRun = textOf("project-1");
  expect(ofRun.match(/BifrostProjectId/g)).toHaveLength(1);
  expect(ofRun.match(/bifrost-project-id/g)).toHaveLength(2);
});
