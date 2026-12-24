import { describe, expect, test } from "bun:test";
import { DocumentDraft } from "../src/draft.ts";
import {
  addRecordToParent,
  detectFormFamily,
  findChildElements,
  getAttr,
  getSetEntries,
  getUnknownChildTags,
  updateRecordAttribute,
} from "../src/forms/families.ts";
import {
  addChildToSkillNode,
  addSkillEnchantEntry,
  addSkillSectionChild,
  addSkillSet,
  addSkillTable,
  canSafelyEditSkillNode,
  getElementText,
  getSkillEnchantEntries,
  getSkillTables,
  isWhitespaceArraySet,
  removeSkillElement,
  serializeWhitespaceArray,
  SKILL_KNOWN_DIRECT_TAGS,
  tokenizeWhitespaceArray,
  updateSkillNodeAttr,
  updateSkillTableText,
} from "../src/forms/skills.ts";

const RICH_SKILL_FIXTURE = [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<list>`,
  `\t<!-- Sibling skill comment -->`,
  `\t<skill id="400" levels="10" name="Tribunal" enchantLevels1="30" enchantLevels2="30">`,
  `\t\t<table name="#power"> 642 732 796 </table>`,
  `\t\t<set name="weaponsAllowed" val="SWORD,BLUNT"/>`,
  `\t\t<set name="power" val="#power"/>`,
  `\t\t<set name="negateStats" val="POISON BLEED"/>`,
  `\t\t<set name="customFlag" val="alpha"/>`,
  `\t\t<set name="customFlag" val="beta"/>`,
  `\t\t<enchant1 name="power" val="#ench1Power"/>`,
  `\t\t<enchant1 name="magicLvl" val="#enchantMagicLvl"/>`,
  `\t\t<enchant2 name="mpConsume" val="#ench2MpConsume"/>`,
  `\t\t<enchant2 name="magicLvl" val="74"/>`,
  `\t\t<enchant2 name="power" val="#ench2Power"/>`,
  `\t\t<cond msg="Bow required.">`,
  `\t\t\t<using kind="BOW"/>`,
  `\t\t</cond>`,
  `\t\t<for>`,
  `\t\t\t<!-- Effect comment -->`,
  `\t\t\t<effect name="Debuff" time="10" val="0">`,
  `\t\t\t\t<mul stat="cAtk" val="0.75">`,
  `\t\t\t\t\t<using kind="SWORD"/>`,
  `\t\t\t\t</mul>`,
  `\t\t\t\t<unknownNested foo="bar"/>`,
  `\t\t\t</effect>`,
  `\t\t</for>`,
  `\t\t<enchant1for>`,
  `\t\t\t<effect name="Buff" time="1200" val="0"/>`,
  `\t\t</enchant1for>`,
  `\t\t<enchant2for>`,
  `\t\t\t<effect name="Buff" time="600" val="0"/>`,
  `\t\t</enchant2for>`,
  `\t\t<customSection flag="preserve"/>`,
  `\t</skill>`,
  `\t<skill id="401" levels="1" name="Sibling Skill">`,
  `\t\t<set name="target" val="SELF"/>`,
  `\t</skill>`,
  `</list>`,
].join("\n");

describe("forms/skills", () => {
  test("detects valid skills/ path and rejects misleading paths, malformed XML, and empty lists", () => {
    const valid = detectFormFamily("skills/0400-0499.xml", RICH_SKILL_FIXTURE);
    expect(valid.supported).toBe(true);
    if (valid.supported) {
      expect(valid.family).toBe("skills");
      expect(valid.label).toBe("Skills");
    }

    // Misleading path with non-skill shape must not route to skills
    const nonSkillUnderSkillsPath = detectFormFamily(
      "skills/wrong.xml",
      `<list><item id="1" name="Not a skill"/></list>`,
    );
    expect(nonSkillUnderSkillsPath).toMatchObject({
      supported: false,
      reason: "unsupported",
    });

    // Malformed XML
    const malformed = detectFormFamily("skills/0400-0499.xml", `<list><skill id="1"></list>`);
    expect(malformed).toEqual({
      supported: false,
      reason: "malformed",
      error: expect.stringContaining("Mismatched closing tag"),
    });

    // Empty/minimal <list/>
    const emptyList = detectFormFamily("skills/empty.xml", `<list/>`);
    expect(emptyList).toMatchObject({
      supported: false,
      reason: "unsupported",
    });
  });

  test("preserves repeated <set> names, symbolic values, comma-lists, comments, and sibling skills", () => {
    const det = detectFormFamily("skills/0400-0499.xml", RICH_SKILL_FIXTURE);
    expect(det.supported).toBe(true);
    if (!det.supported) return;

    const skills = findChildElements(det.root, "skill");
    const skill = skills[0]!;
    const sets = getSetEntries(skill);
    expect(sets.map((s) => `${getAttr(s, "name")}=${getAttr(s, "val")}`)).toEqual([
      "weaponsAllowed=SWORD,BLUNT",
      "power=#power",
      "negateStats=POISON BLEED",
      "customFlag=alpha",
      "customFlag=beta",
    ]);

    // Edit second repeated customFlag without touching first or sibling skill
    const edited = updateSkillNodeAttr(RICH_SKILL_FIXTURE, sets[4]!, "val", "gamma");
    expect(edited).toContain(`<set name="customFlag" val="alpha"/>`);
    expect(edited).toContain(`<set name="customFlag" val="gamma"/>`);
    expect(edited).toContain(`<set name="power" val="#power"/>`);
    expect(edited).toContain(`<set name="weaponsAllowed" val="SWORD,BLUNT"/>`);
    expect(edited).toContain(`<!-- Sibling skill comment -->`);
    expect(edited).toContain(`<skill id="401" levels="1" name="Sibling Skill">`);

    // Add and remove <set>
    const det2 = detectFormFamily("skills/0400-0499.xml", edited);
    if (!det2.supported) return;
    const skill2 = findChildElements(det2.root, "skill")[0]!;
    const withAdded = addSkillSet(edited, skill2, "hitTime", "1300");
    expect(withAdded).toContain(`<set name="hitTime" val="1300"/>`);

    const det3 = detectFormFamily("skills/0400-0499.xml", withAdded);
    if (!det3.supported) return;
    const addedSet = getSetEntries(findChildElements(det3.root, "skill")[0]!).at(-1)!;
    const afterRemove = removeSkillElement(withAdded, addedSet);
    expect(afterRemove).toBe(edited);
  });

  test("supports whitespace-array set values and table editing losslessly", () => {
    expect(isWhitespaceArraySet("negateStats")).toBe(true);
    expect(isWhitespaceArraySet("weaponsAllowed")).toBe(false);
    expect(tokenizeWhitespaceArray("POISON  BLEED ")).toEqual(["POISON", "BLEED"]);
    expect(serializeWhitespaceArray(["POISON", "BLEED", "PARALYZE"])).toBe("POISON BLEED PARALYZE");

    const det = detectFormFamily("skills/0400-0499.xml", RICH_SKILL_FIXTURE);
    if (!det.supported) return;
    const skill = findChildElements(det.root, "skill")[0]!;

    const negateSet = getSetEntries(skill).find((s) => getAttr(s, "name") === "negateStats")!;
    const updatedTokens = serializeWhitespaceArray([
      ...tokenizeWhitespaceArray(getAttr(negateSet, "val")!),
      "PARALYZE",
    ]);
    const withNegate = updateSkillNodeAttr(RICH_SKILL_FIXTURE, negateSet, "val", updatedTokens);
    expect(withNegate).toContain(`<set name="negateStats" val="POISON BLEED PARALYZE"/>`);

    // Table edit & add
    const tables = getSkillTables(skill);
    expect(tables.length).toBe(1);
    expect(getElementText(tables[0]!)).toBe(" 642 732 796 ");

    const editedTable = updateSkillTableText(withNegate, tables[0]!, " 700 800 900 ");
    expect(editedTable).toContain(`<table name="#power"> 700 800 900 </table>`);
    expect(editedTable).toContain(`<!-- Effect comment -->`);

    const det2 = detectFormFamily("skills/0400-0499.xml", editedTable);
    if (!det2.supported) return;
    const withNewTable = addSkillTable(editedTable, findChildElements(det2.root, "skill")[0]!, "#mp", "10 20 30");
    expect(withNewTable).toContain(`<table name="#mp"> 10 20 30 </table>`);
  });

  test("supports multiple enchant1/enchant2 entries, enchantLevels1/2, and nested tree editing", () => {
    const det = detectFormFamily("skills/0400-0499.xml", RICH_SKILL_FIXTURE);
    if (!det.supported) return;
    const skill = findChildElements(det.root, "skill")[0]!;

    expect(getSkillEnchantEntries(skill, 1).length).toBe(2);
    expect(getSkillEnchantEntries(skill, 2).length).toBe(3);
    expect(getUnknownChildTags(skill, SKILL_KNOWN_DIRECT_TAGS)).toEqual(["customSection"]);

    // Add another enchant1 entry
    const withEnch = addSkillEnchantEntry(RICH_SKILL_FIXTURE, skill, 1, "reuseDelay", "9000");
    expect(withEnch).toContain(`<enchant1 name="reuseDelay" val="9000"/>`);

    // Edit enchantLevels2 attribute
    const det2 = detectFormFamily("skills/0400-0499.xml", withEnch);
    if (!det2.supported) return;
    const skill2 = findChildElements(det2.root, "skill")[0]!;
    const withEnchLvl = updateRecordAttribute(withEnch, skill2, "enchantLevels2", "", true);
    expect(withEnchLvl).not.toContain(`enchantLevels2="30"`);
    expect(withEnchLvl).toContain(`enchantLevels1="30"`);

    // Nested tree: edit <mul> inside <for><effect> and verify <unknownNested> is preserved
    const det3 = detectFormFamily("skills/0400-0499.xml", withEnchLvl);
    if (!det3.supported) return;
    const skill3 = findChildElements(det3.root, "skill")[0]!;
    const forEl = findChildElements(skill3, "for")[0]!;
    const effectEl = findChildElements(forEl, "effect")[0]!;
    const mulEl = findChildElements(effectEl, "mul")[0]!;
    const unknownEl = findChildElements(effectEl, "unknownNested")[0]!;

    expect(canSafelyEditSkillNode(effectEl).safe).toBe(true);
    expect(canSafelyEditSkillNode(unknownEl).safe).toBe(false);

    const editedMul = updateSkillNodeAttr(withEnchLvl, mulEl, "val", "0.85");
    expect(editedMul).toContain(`<mul stat="cAtk" val="0.85">`);
    expect(editedMul).toContain(`<unknownNested foo="bar"/>`);
    expect(editedMul).toContain(`<customSection flag="preserve"/>`);
    expect(editedMul).toContain(`<enchant1for>`);
    expect(editedMul).toContain(`<enchant2for>`);

    // Add child to <for> and disallow invalid child
    const det4 = detectFormFamily("skills/0400-0499.xml", editedMul);
    if (!det4.supported) return;
    const skill4 = findChildElements(det4.root, "skill")[0]!;
    const withAdd = addSkillSectionChild(editedMul, skill4, "for", "add");
    expect(withAdd).toContain(`<add stat="pAtk" val="0"/>`);

    const det5 = detectFormFamily("skills/0400-0499.xml", withAdd);
    if (!det5.supported) return;
    const usingEl = findChildElements(findChildElements(det5.root, "skill")[0]!, "cond")[0]!;
    const usingChild = findChildElements(usingEl, "using")[0]!;
    expect(() => addChildToSkillNode(withAdd, usingChild, "effect")).toThrow();
  });

  test("round-trips skill edits through DocumentDraft between Form and Code modes", () => {
    const draft = new DocumentDraft();
    draft.open({
      path: "skills/0400-0499.xml",
      content: RICH_SKILL_FIXTURE,
      version: "v1",
      modifiedAt: "2026-01-01T00:00:00.000Z",
    });

    draft.setMode("form");
    const det = detectFormFamily(draft.opened!.path, draft.content);
    expect(det.supported).toBe(true);
    if (!det.supported) return;

    const skill = findChildElements(det.root, "skill")[0]!;
    const next = addRecordToParent(
      draft.content,
      det.root,
      `<skill id="402" levels="1" name="Added Skill"/>`,
    );
    draft.updateContent(next);
    expect(draft.dirty).toBe(true);

    draft.setMode("code");
    expect(draft.content).toContain(`<skill id="402" levels="1" name="Added Skill"/>`);
    expect(draft.content).toContain(`<!-- Effect comment -->`);
    expect(getAttr(skill, "id")).toBe("400");
  });
});
