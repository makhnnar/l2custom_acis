import { describe, expect, test } from "bun:test";
import { DocumentDraft } from "../src/draft.ts";
import {
  addItemStat,
  addMultisellNpc,
  addNpcSkill,
  addRecordToParent,
  detectFormFamily,
  findChildElements,
  FLAT_FAMILIES,
  getAttr,
  getForStatEntries,
  getSetEntries,
  getUnknownAttributes,
  getUnknownChildTags,
  removeRecord,
  updateRecordAttribute,
} from "../src/forms/families.ts";
import { inspectXmlStructure, isEncodedAttributeValue } from "../src/forms/inspector.ts";
import { parseXmlCst } from "../src/xml-cst.ts";

describe("forms/families", () => {
  test("detects supported families, malformed XML, and unsupported files", () => {
    expect(detectFormFamily("armorSets.xml", "<list/>").supported).toBe(true);
    expect(detectFormFamily("accessLevels.xml", "<list/>").supported).toBe(true);
    expect(detectFormFamily("announcements.xml", "<list/>").supported).toBe(true);
    expect(detectFormFamily("teleports.xml", "<list/>").supported).toBe(true);
    expect(detectFormFamily("multisell/002.xml", "<list/>").supported).toBe(true);
    expect(detectFormFamily("items/0000-0099.xml", "<list/>").supported).toBe(true);
    expect(detectFormFamily("npcs/12000-12999.xml", "<list/>").supported).toBe(true);

    const malformed = detectFormFamily("armorSets.xml", "<list><armorset></list>");
    expect(malformed).toEqual({
      supported: false,
      reason: "malformed",
      error: expect.stringContaining("Mismatched closing tag"),
    });

    const unsupported = detectFormFamily("recipes.xml", "<list/>");
    expect(unsupported).toMatchObject({
      supported: false,
      reason: "unsupported",
      detail: expect.stringContaining("No child records"),
    });
  });

  test("flat family edit preserves comments and formatting", () => {
    const source = [
      `<?xml version='1.0' encoding='utf-8'?>`,
      `<list>`,
      `\t<!-- Wooden starter set -->`,
      `\t<armorset name="Wooden Set" chest="23" legs="2386" head="43" gloves="0" feet="0" skillId="3500" shield="0" shieldSkillId="0" enchant6Skill="0"/>`,
      `</list>`,
    ].join("\n");

    const detected = detectFormFamily("armorSets.xml", source);
    expect(detected.supported).toBe(true);
    if (!detected.supported) return;

    const armorset = findChildElements(detected.root, "armorset")[0]!;
    const edited = updateRecordAttribute(source, armorset, "chest", "24");
    expect(edited).toContain(`<!-- Wooden starter set -->`);
    expect(edited).toContain(`chest="24"`);
    expect(edited).toContain(`<?xml version='1.0' encoding='utf-8'?>`);

    const detected2 = detectFormFamily("armorSets.xml", edited);
    if (!detected2.supported) return;
    const withAdded = addRecordToParent(
      edited,
      detected2.root,
      FLAT_FAMILIES.armorSets.defaultXml,
    );
    expect(withAdded).toContain(`name="New Armor Set"`);
    expect(withAdded).toContain(`<!-- Wooden starter set -->`);
  });

  test("items and npcs preserve unknown child sections while editing properties, stats, and skills", () => {
    const itemXml = [
      `<list>`,
      `\t<item id="1" type="Weapon" name="Short Sword">`,
      `\t\t<set name="weight" val="1600" />`,
      `\t\t<for>`,
      `\t\t\t<set stat="pAtk" val="8" />`,
      `\t\t</for>`,
      `\t\t<cond msgId="1508"><player olympiad="true"/></cond>`,
      `\t</item>`,
      `</list>`,
    ].join("\n");

    const detItem = detectFormFamily("items/0000-0099.xml", itemXml);
    expect(detItem.supported).toBe(true);
    if (!detItem.supported) return;
    const itemEl = findChildElements(detItem.root, "item")[0]!;
    expect(getUnknownChildTags(itemEl, new Set(["set", "for"]))).toEqual(["cond"]);
    expect(getSetEntries(itemEl).length).toBe(1);
    expect(getForStatEntries(itemEl).stats.length).toBe(1);

    const updatedItem = addItemStat(itemXml, itemEl, "mAtk", "6");
    expect(updatedItem).toContain(`<set stat="mAtk" val="6" />`);
    expect(updatedItem).toContain(`<cond msgId="1508"><player olympiad="true"/></cond>`);

    const npcXml = [
      `<list>`,
      `\t<npc id="12077" name="Wolf" title="">`,
      `\t\t<set name="level" val="15"/>`,
      `\t\t<ai type="DEFAULT" aggro="0" canMove="true" seedable="false"/>`,
      `\t\t<skills><skill id="4121" level="1"/></skills>`,
      `\t\t<drops><category id="0"/></drops>`,
      `\t</npc>`,
      `</list>`,
    ].join("\n");

    const detNpc = detectFormFamily("npcs/12000-12999.xml", npcXml);
    expect(detNpc.supported).toBe(true);
    if (!detNpc.supported) return;
    const npcEl = findChildElements(detNpc.root, "npc")[0]!;
    expect(getUnknownChildTags(npcEl, new Set(["set", "ai", "skills"]))).toEqual(["drops"]);

    const withSkill = addNpcSkill(npcXml, npcEl, "4416", "4");
    expect(withSkill).toContain(`<skill id="4416" level="4"/>`);
    expect(withSkill).toContain(`<drops><category id="0"/></drops>`);
  });

  test("multisell add NPC and mode synchronization via DocumentDraft", () => {
    const multisellXml = [
      `<list>`,
      `\t<!-- Teleporter scroll multisell -->`,
      `\t<npcs>`,
      `\t\t<npc>30006</npc>`,
      `\t</npcs>`,
      `\t<item>`,
      `\t\t<ingredient id="7562" count="5"/>`,
      `\t\t<production id="7117" count="1"/>`,
      `\t</item>`,
      `</list>`,
    ].join("\n");

    const draft = new DocumentDraft();
    draft.open({
      path: "multisell/002.xml",
      content: multisellXml,
      version: "h1",
      modifiedAt: "2026-01-01T00:00:00.000Z",
    });

    draft.setMode("form");
    const det = detectFormFamily(draft.opened!.path, draft.content);
    expect(det.supported).toBe(true);
    if (!det.supported) return;

    const next = addMultisellNpc(draft.content, det.root, "30059");
    draft.updateContent(next);
    expect(draft.dirty).toBe(true);

    draft.setMode("code");
    expect(draft.content).toContain(`<npc>30059</npc>`);
    expect(draft.content).toContain(`<!-- Teleporter scroll multisell -->`);

    const det2 = detectFormFamily(draft.opened!.path, draft.content);
    if (!det2.supported) return;
    const npcsEl = findChildElements(det2.root, "npcs")[0]!;
    const npc2 = findChildElements(npcsEl, "npc")[1]!;
    const removed = removeRecord(draft.content, npc2);
    expect(removed).not.toContain("30059");
    expect(getAttr(findChildElements(det2.root, "item")[0]!, "id")).toBeUndefined();
  });

  test("buyLists.xml supports nested buyList and product add/edit/remove while preserving comments", () => {
    const buyListsXml = [
      `<?xml version='1.0' encoding='utf-8'?>`,
      `<list>`,
      `\t<!-- Starter weapon shop -->`,
      `\t<buyList id="1" npcId="30001">`,
      `\t\t<product id="1" price="883"/>`,
      `\t\t<product id="4" price="883"/>`,
      `\t</buyList>`,
      `\t<buyList id="2" npcId="30001"/>`,
      `</list>`,
    ].join("\n");

    const det = detectFormFamily("buyLists.xml", buyListsXml);
    expect(det.supported).toBe(true);
    if (!det.supported || det.family === "multisell" || det.family === "items" || det.family === "npcs") return;

    expect(det.descriptor.id).toBe("buyLists");
    expect(det.descriptor.source).toBe("explicit");
    expect(det.descriptor.collections.map((c) => c.tag)).toEqual(["product"]);

    const lists = findChildElements(det.root, "buyList");
    expect(lists.length).toBe(2);
    const firstList = lists[0]!;
    const emptyList = lists[1]!;

    // Edit product price
    const firstProd = findChildElements(firstList, "product")[0]!;
    const editedPrice = updateRecordAttribute(buyListsXml, firstProd, "price", "999");
    expect(editedPrice).toContain(`<product id="1" price="999"/>`);
    expect(editedPrice).toContain(`<!-- Starter weapon shop -->`);

    // Add product to empty buyList (expands self-closing tag)
    const det2 = detectFormFamily("buyLists.xml", editedPrice);
    if (!det2.supported) return;
    const empty2 = findChildElements(det2.root, "buyList")[1]!;
    const withProd = addRecordToParent(editedPrice, empty2, `<product id="57" price="100"/>`);
    expect(withProd).toContain(`<buyList id="2" npcId="30001">`);
    expect(withProd).toContain(`<product id="57" price="100"/>`);

    // Remove product
    const det3 = detectFormFamily("buyLists.xml", withProd);
    if (!det3.supported) return;
    const prodToRemove = findChildElements(findChildElements(det3.root, "buyList")[0]!, "product")[1]!;
    const afterRemove = removeRecord(withProd, prodToRemove);
    expect(afterRemove).not.toContain(`<product id="4" price="883"/>`);
    expect(afterRemove).toContain(`<!-- Starter weapon shop -->`);
  });

  test("bufferSkills.xml and instantTeleports.xml are recognized and preserve comments", () => {
    const bufferXml = [
      `<list>`,
      `\t<!-- DEFAULT: buff -->`,
      `\t<category type="Buffs">`,
      `\t\t<buff id="1035" desc="Mental Shield"/><!-- Mental Shield -->`,
      `\t</category>`,
      `</list>`,
    ].join("\n");

    const detBuf = detectFormFamily("bufferSkills.xml", bufferXml);
    expect(detBuf.supported).toBe(true);
    if (!detBuf.supported || detBuf.family === "multisell" || detBuf.family === "items" || detBuf.family === "npcs") return;
    expect(detBuf.descriptor.id).toBe("bufferSkills");
    expect(detBuf.descriptor.collections[0]?.tag).toBe("buff");

    const cat = findChildElements(detBuf.root, "category")[0]!;
    const withBuff = addRecordToParent(bufferXml, cat, `<buff id="1036" desc="Magic Barrier"/>`);
    expect(withBuff).toContain(`<!-- Mental Shield -->`);
    expect(withBuff).toContain(`<buff id="1036" desc="Magic Barrier"/>`);

    const instantTpXml = [
      `<list>`,
      `\t<!-- Gatekeeper Ziggurat -->`,
      `\t<telPosList npcId="31111">`,
      `\t\t<loc x="184466" y="-9022" z="-5488" />`,
      `\t</telPosList>`,
      `</list>`,
    ].join("\n");

    const detTp = detectFormFamily("custom/renamedTeleports.xml", instantTpXml);
    expect(detTp.supported).toBe(true);
    if (!detTp.supported || detTp.family === "multisell" || detTp.family === "items" || detTp.family === "npcs") return;
    expect(detTp.descriptor.id).toBe("teleports");

    const loc = findChildElements(findChildElements(detTp.root, "telPosList")[0]!, "loc")[0]!;
    const editedLoc = updateRecordAttribute(instantTpXml, loc, "z", "-5500");
    expect(editedLoc).toContain(`<loc x="184466" y="-9022" z="-5500" />`);
    expect(editedLoc).toContain(`<!-- Gatekeeper Ziggurat -->`);
  });

  test("summonItems.xml preserves trailing comments and recipes.xml encoded values fall back to Code mode", () => {
    const summonXml = [
      `<list>`,
      `\t<item id="2375" npcId="12077" summonType="1"/><!-- Wolf -->`,
      `\t<item id="3500" npcId="12311" summonType="1"/><!-- Hatchling -->`,
      `</list>`,
    ].join("\n");

    const detSummon = detectFormFamily("summonItems.xml", summonXml);
    expect(detSummon.supported).toBe(true);
    if (!detSummon.supported || detSummon.family === "multisell" || detSummon.family === "items" || detSummon.family === "npcs") return;
    expect(detSummon.descriptor.id).toBe("summonItems");

    const item = findChildElements(detSummon.root, "item")[0]!;
    const edited = updateRecordAttribute(summonXml, item, "summonType", "2");
    expect(edited).toContain(`<item id="2375" npcId="12077" summonType="2"/><!-- Wolf -->`);

    const recipesXml = [
      `<list>`,
      `\t<recipe alias="mk_wooden_arrow" id="1" material="1864-4;1869-2" product="17-500" itemId="1666" level="1" isDwarven="true"/>`,
      `\t<recipe alias="mk_broad_sword" id="2" material="2005-1;1869-18" product="3-1" itemId="1786" level="1" isDwarven="true"/>`,
      `</list>`,
    ].join("\n");

    expect(isEncodedAttributeValue("1864-4;1869-2")).toBe(true);
    expect(isEncodedAttributeValue("-5488")).toBe(false);

    const detRecipes = detectFormFamily("recipes.xml", recipesXml);
    expect(detRecipes.supported).toBe(false);
    if (detRecipes.supported) return;
    expect(detRecipes.reason).toBe("unsupported");
    expect(detRecipes.detail).toContain("encoded list values");
  });

  test("structural inspector infers conservative generic form without guessing refKind", () => {
    const genericXml = [
      `<list>`,
      `\t<!-- Custom entries -->`,
      `\t<entry id="10" enabled="true" label="Alpha">`,
      `\t\t<extra note="keep-me"/>`,
      `\t</entry>`,
      `\t<entry id="20" enabled="false" label="Beta"/>`,
      `</list>`,
    ].join("\n");

    const parsed = parseXmlCst(genericXml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const candidate = inspectXmlStructure(parsed.root);
    expect(candidate.confidence).toBe("high");
    expect(candidate.recordTag).toBe("entry");

    const det = detectFormFamily("custom/entries.xml", genericXml);
    expect(det.supported).toBe(true);
    if (!det.supported || det.family !== "generic") return;

    expect(det.descriptor.source).toBe("inferred");
    const idField = det.descriptor.fields.find((f) => f.attr === "id");
    const enabledField = det.descriptor.fields.find((f) => f.attr === "enabled");
    const labelField = det.descriptor.fields.find((f) => f.attr === "label");
    expect(idField?.type).toBe("number");
    expect(idField?.refKind).toBeUndefined();
    expect(idField?.unknownSemantics).toBe(true);
    expect(enabledField?.type).toBe("boolean");
    expect(labelField?.type).toBe("text");

    const entries = findChildElements(det.root, "entry");
    expect(getUnknownAttributes(entries[0]!, new Set(["id", "enabled", "label"]))).toEqual([]);
    const edited = updateRecordAttribute(genericXml, entries[0]!, "label", "Alpha 2");
    expect(edited).toContain(`<extra note="keep-me"/>`);
    expect(edited).toContain(`<!-- Custom entries -->`);
  });
});
