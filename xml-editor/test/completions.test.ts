import { describe, expect, test } from "bun:test";
import { extractDocumentSymbols, parseCompletion, referenceKindFor } from "../src/completions.ts";
import type { ReferenceIndex } from "../src/types.ts";

const mockIndex: ReferenceIndex = {
  definitions: {
    items: [
      { id: "57", name: "Adena" },
      { id: "23", name: "Wooden Breastplate" },
    ],
    skills: [{ id: "3500", name: "Wooden Armor Set" }],
    npcs: [{ id: "30006", name: "Roxxy" }],
  },
  tags: ["armorset", "item", "npc", "set"],
  attributesByElement: {
    armorset: ["chest", "name", "skillId"],
  },
  valuesByContext: {
    "item.type": ["Weapon", "Armor", "EtcItem"],
  },
};

describe("completions", () => {
  test("referenceKindFor maps elements and attributes to reference kinds", () => {
    expect(referenceKindFor("ingredient", "id")).toBe("items");
    expect(referenceKindFor("armorset", "chest")).toBe("items");
    expect(referenceKindFor("armorset", "skillId")).toBe("skills");
    expect(referenceKindFor("telPosList", "npcId")).toBe("npcs");
    expect(referenceKindFor("npc", "npcName")).toBeNull();
  });

  test("parseCompletion suggests item IDs, attributes, tags, and workspace values", () => {
    const itemVal = `<ingredient id="Ad`;
    const c1 = parseCompletion(itemVal, itemVal.length, mockIndex);
    expect(c1?.options[0]).toEqual({ value: "57", label: "Adena", kind: "item" });

    const attrName = `<armorset ch`;
    const c2 = parseCompletion(attrName, attrName.length, mockIndex);
    expect(c2?.options[0]?.value).toBe("chest");

    const tagName = `<arm`;
    const c3 = parseCompletion(tagName, tagName.length, mockIndex);
    expect(c3?.options[0]?.value).toBe("armorset");

    const ctxVal = `<item type="We`;
    const c4 = parseCompletion(ctxVal, ctxVal.length, mockIndex);
    expect(c4?.options[0]?.value).toBe("Weapon");
  });

  test("extractDocumentSymbols finds item, skill, and npc definitions in content", () => {
    const xml = `<list><item id="57" name="Adena"/><npc id="30006" name="Roxxy"/></list>`;
    expect(extractDocumentSymbols(xml, mockIndex)).toEqual([
      { kind: "items", id: "57", name: "Adena" },
      { kind: "npcs", id: "30006", name: "Roxxy" },
    ]);
  });
});
