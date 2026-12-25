import { describe, expect, test } from "bun:test";
import {
  ACCESS_TARGETS,
  BLOCK_DEFINITIONS,
  BLOCK_KINDS,
  COMPUTE_KINDS,
  DEFAULT_PROVIDER,
  kindsOfProvider,
  mergeDiagrams,
  parseDiagram,
  providerOf,
  type ConnectionKind,
  type Diagram,
} from "@bifrost/shared";
import { SERVER_BLOCKS } from "../../../src/blocks/registry.js";
import { TERRAFORM_PROVIDERS } from "../../../src/blocks/providers.js";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { orderPipeline } from "../../fixtures.js";

const OWNED: ConnectionKind[] = ["apiRoute", "apiToAlb", "albTarget", "consumeQueue", "snsSubscription", "eventTarget", "s3Notification", "sfnInvoke"];

describe("block modules", () => {
  test("every kind has one shared definition and one server module", () => {
    for (const kind of BLOCK_KINDS) {
      expect(BLOCK_DEFINITIONS[kind].kind).toBe(kind);
      expect(SERVER_BLOCKS[kind].kind).toBe(kind);
      expect(TERRAFORM_PROVIDERS[BLOCK_DEFINITIONS[kind].provider]).toBeDefined();
    }
    expect(kindsOfProvider("aws")).toEqual(BLOCK_KINDS);
  });

  test("every access target grants something and every compute kind names its role", () => {
    for (const kind of ACCESS_TARGETS) expect(SERVER_BLOCKS[kind].terraform.grant).toBeDefined();
    for (const kind of COMPUTE_KINDS) expect(SERVER_BLOCKS[kind].terraform.roleNoun).toBeDefined();
  });

  test("each connection kind is owned by exactly one block, in Terraform and in the handoff", () => {
    for (const kind of OWNED) {
      const terraform = BLOCK_KINDS.filter((k) => SERVER_BLOCKS[k].terraform.connections?.[kind]);
      const handoff = BLOCK_KINDS.filter((k) => SERVER_BLOCKS[k].handoff.connections?.[kind]);
      expect(terraform.length).toBe(1);
      expect(handoff).toEqual(terraform);
      const wiring = BLOCK_DEFINITIONS[terraform[0]!].wiring;
      expect(Object.values<string>("targets" in wiring ? wiring.targets : {})).toContain(kind);
    }
  });
});

describe("diagram provider", () => {
  const raw = (extra: Record<string, unknown>): unknown => ({ ...orderPipeline(), ...extra });

  test("an old diagram without provider still loads and counts as aws", () => {
    const parsed = parseDiagram(raw({}));
    if (!parsed.ok) throw new Error(parsed.error);
    expect("provider" in parsed.diagram).toBe(false);
    expect(providerOf(parsed.diagram)).toBe(DEFAULT_PROVIDER);
  });

  test("a diagram keeps an explicit provider and generates the same Terraform", () => {
    const parsed = parseDiagram(raw({ provider: "aws" }));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.diagram.provider).toBe("aws");
    expect(generateTerraform(parsed.diagram)).toEqual(generateTerraform(orderPipeline()));
  });

  test("an unknown provider is refused", () => {
    const parsed = parseDiagram(raw({ provider: "gcp" }));
    expect(parsed.ok).toBe(false);
  });

  test("the three-way merge keeps the provider", () => {
    const base: Diagram = { ...orderPipeline(), provider: "aws" };
    expect(mergeDiagrams(base, { ...base, name: "Local" }, base).provider).toBe("aws");
  });
});
