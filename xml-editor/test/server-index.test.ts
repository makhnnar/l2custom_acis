import { describe, expect, test } from "bun:test";
import { compileIndex, hashContent, inspectXml, isInsideRoot } from "../src/server-index.ts";

describe("server-index", () => {
  test("inspectXml extracts item, skill, npc definitions and ignores comments", () => {
    const xml = `<?xml version="1.0"?>
<!-- <item id="999" name="Commented Out"/> -->
<list>
  <item id="57" type="EtcItem" name="Adena">
    <set name="material" val="GOLD" />
  </item>
  <skill id="1201" levels="33" name="Dryad Root" />
  <npc id="30006" name="Roxxy" title="Gatekeeper" />
</list>`;

    const contribution = inspectXml(xml);
    expect(contribution.definitions.items).toEqual([{ id: "57", name: "Adena" }]);
    expect(contribution.definitions.skills).toEqual([{ id: "1201", name: "Dryad Root" }]);
    expect(contribution.definitions.npcs).toEqual([{ id: "30006", name: "Roxxy" }]);
    expect(contribution.tags.has("item")).toBe(true);
    expect(contribution.attributesByElement.get("item")?.has("type")).toBe(true);
    expect(contribution.valuesByContext.get("item.type")?.get("EtcItem")).toBe(1);
  });

  test("compileIndex deduplicates and sorts definitions numerically by id", () => {
    const c1 = inspectXml(`<list><item id="100" name="Sword"/><item id="2" name="Dagger"/></list>`);
    const c2 = inspectXml(`<list><item id="100" name="Duplicate"/><item id="10" name="Bow"/></list>`);
    const index = compileIndex(new Map([["a.xml", c1], ["b.xml", c2]]));

    expect(index.definitions.items).toEqual([
      { id: "2", name: "Dagger" },
      { id: "10", name: "Bow" },
      { id: "100", name: "Sword" },
    ]);
  });

  test("isInsideRoot rejects path traversal outside root", () => {
    expect(isInsideRoot("/repo/xml", "/repo/xml/items/0000.xml")).toBe(true);
    expect(isInsideRoot("/repo/xml", "/repo/xml")).toBe(true);
    expect(isInsideRoot("/repo/xml", "/repo/xml-other/file.xml")).toBe(false);
    expect(isInsideRoot("/repo/xml", "/etc/passwd")).toBe(false);
  });

  test("hashContent produces deterministic sha256 hex", () => {
    expect(hashContent("<list/>")).toBe(hashContent("<list/>"));
    expect(hashContent("<list/>")).not.toBe(hashContent("<list />"));
  });
});
