import { describe, expect, test } from "bun:test";
import type { RunDiagnostic } from "@bifrost/shared";
import { classifyErrors, isAlreadyExists } from "../../../../src/features/deploy/adoption/domain/conflicts.js";

const failure = (address: string | null, summary: string, detail = ""): RunDiagnostic => ({ severity: "error", summary, detail, address });
const classify = (diagnostics: RunDiagnostic[], { inState = [] as string[], errorOutsideDiagnostics = null as string | null } = {}) =>
  classifyErrors({ diagnostics, errorOutsideDiagnostics, creatable: new Set(["a.x", "a.y"]), inState: new Set(inState) });

describe("already exists", () => {
  test.each([
    "creating IAM Role (orders): operation error IAM: CreateRole, StatusCode: 409, EntityAlreadyExists: Role with name orders already exists.",
    "creating Lambda Function (orders): ResourceConflictException: Function already exist: orders",
    "creating AWS DynamoDB Table (orders): ResourceInUseException: Table already exists: orders",
    "Error creating Api: googleapi: Error 409: Resource 'projects/shop/locations/global/apis/orders' already exists",
    "creating S3 Bucket (orders): BucketAlreadyExists",
    "creating S3 Bucket (orders): BucketAlreadyOwnedByYou",
  ])("%s", (text) => {
    expect(isAlreadyExists({ summary: text, detail: "" })).toBe(true);
    expect(isAlreadyExists({ summary: "Error", detail: text })).toBe(true);
  });

  test("another error is not", () => expect(isAlreadyExists({ summary: "AccessDenied", detail: "" })).toBe(false));
});

describe("errors of an apply", () => {
  test("several conflicts of an address count once and come sorted", () => {
    expect(classify([failure("a.y", "y already exists"), failure("a.x", "x already exists"), failure("a.y", "again already exists")])).toEqual({
      addresses: ["a.x", "a.y"],
      firstConflict: "y already exists",
      firstOther: null,
    });
  });

  test("the first error that is not a conflict wins", () => {
    expect(classify([failure("a.x", "x already exists"), failure("a.y", "quota"), failure(null, "network")]).firstOther).toBe("quota");
    expect(classify([failure("a.x", "x already exists")], { errorOutsideDiagnostics: "Error: crash" }).firstOther).toBe("Error: crash");
  });

  test("without an address, out of the plan or already in the state it is not a conflict", () => {
    for (const address of [null, "a.other"]) expect(classify([failure(address, "it already exists")]).firstOther).toBe("it already exists");
    expect(classify([failure("a.x", "it already exists")], { inState: ["a.x"] }).firstOther).toBe("it already exists");
  });

  test("warnings don't count", () => {
    expect(classify([{ ...failure("a.x", "careful"), severity: "warning" }])).toEqual({ addresses: [], firstConflict: null, firstOther: null });
  });
});
