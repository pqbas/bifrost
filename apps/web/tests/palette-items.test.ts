import { describe, expect, test } from "bun:test";
import { BLOCK_KINDS, kindsInCategory, kindsOfProvider } from "@bifrost/shared";
import { blockWords, byCloud, matchesQuery, ZONE_ITEMS, zoneWords } from "../src/canvas/palette-items";

const found = (query: string) => BLOCK_KINDS.filter((k) => matchesQuery(blockWords(k), query));

describe("palette search", () => {
  test("the name of a cloud finds all its blocks and its zone", () => {
    for (const query of ["gcp", "google cloud"]) {
      expect(found(query)).toEqual(expect.arrayContaining(kindsOfProvider("gcp")));
      expect(found(query)).not.toContain("lambda");
    }
    expect(ZONE_ITEMS.filter((z) => matchesQuery(zoneWords(z), "gcp"))).toEqual(["zone-gcp"]);
    expect(found("pub/sub")).toContain("pubsub");
    expect(found("")).toEqual(BLOCK_KINDS);
  });

  test("a category is split by cloud, because two blocks share a name", () => {
    const groups = byCloud(kindsInCategory("entry"));
    expect(groups.map((g) => g.cloud)).toEqual(["AWS", "Google Cloud"]);
    expect(groups.flatMap((g) => g.kinds)).toEqual(expect.arrayContaining(["apiGateway", "gcpApiGateway"]));
  });
});
