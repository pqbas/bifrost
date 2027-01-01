import { expect, test } from "bun:test";
import { locksGcpTarget } from "@bifrost/shared";

const API = "google_project_service";

test.each<[string, string[], boolean]>([
  ["nothing tracked", [], false],
  ["only API enablements", [API, API], false],
  ["API enablements and a bucket", [API, "google_storage_bucket"], true],
  ["a Cloud Run service alone", ["google_cloud_run_v2_service"], true],
  ["AWS resources", ["aws_sqs_queue"], false],
  ["AWS resources and API enablements", ["aws_sqs_queue", API], false],
  ["helpers of no cloud", ["random_password", API], false],
])("%s", (_name, types, locked) => {
  expect(locksGcpTarget(types.map((type) => ({ type })))).toBe(locked);
});
