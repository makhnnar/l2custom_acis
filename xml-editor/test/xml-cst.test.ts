import { describe, expect, test } from "bun:test";
import {
  appendChildElement,
  findChildElements,
  getAttr,
  parseXmlCst,
  removeElementSpan,
  setAttrSpan,
  setChildTextSpan,
  validateXmlWellFormed,
} from "../src/xml-cst.ts";

describe("xml-cst", () => {
  test("validates well-formed and malformed XML", () => {
    expect(validateXmlWellFormed(`<list><item id="1"/></list>`).valid).toBe(true);

    const mismatched = validateXmlWellFormed(`<list><item></list>`);
    expect(mismatched.valid).toBe(false);
    expect(mismatched.detail).toContain("Mismatched closing tag");

    const unclosedComment = validateXmlWellFormed(`<list><!-- oops</list>`);
    expect(unclosedComment.valid).toBe(false);
    expect(unclosedComment.detail).toContain("Unclosed XML comment");
  });

  test("setAttrSpan updates attribute in-place preserving comments, quotes, and formatting", () => {
    const source = [
      `<?xml version='1.0' encoding='utf-8'?>`,
      `<list>`,
      `\t<!-- Keep this comment -->`,
      `\t<armorset name='Wooden Set' chest="23" legs="2386" />`,
      `</list>`,
    ].join("\n");

    const parsed = parseXmlCst(source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const armorset = findChildElements(parsed.root, "armorset")[0]!;
    const updated = setAttrSpan(source, armorset, "name", "Oak & Iron");
    expect(updated).toBe(
      [
        `<?xml version='1.0' encoding='utf-8'?>`,
        `<list>`,
        `\t<!-- Keep this comment -->`,
        `\t<armorset name='Oak &amp; Iron' chest="23" legs="2386" />`,
        `</list>`,
      ].join("\n"),
    );

    const parsed2 = parseXmlCst(updated);
    expect(parsed2.ok).toBe(true);
    if (!parsed2.ok) return;
    expect(getAttr(findChildElements(parsed2.root, "armorset")[0]!, "name")).toBe("Oak & Iron");
  });

  test("setAttrSpan adds and removes optional attributes cleanly", () => {
    const source = `<list>\n\t<loc desc="Giran" x="83336" />\n</list>`;
    const parsed = parseXmlCst(source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const loc = findChildElements(parsed.root, "loc")[0]!;
    const withCastle = setAttrSpan(source, loc, "castleId", "3");
    expect(withCastle).toBe(`<list>\n\t<loc desc="Giran" x="83336" castleId="3" />\n</list>`);

    const parsed2 = parseXmlCst(withCastle);
    expect(parsed2.ok).toBe(true);
    if (!parsed2.ok) return;
    const loc2 = findChildElements(parsed2.root, "loc")[0]!;
    const withoutCastle = setAttrSpan(withCastle, loc2, "castleId", null);
    expect(withoutCastle).toBe(`<list>\n\t<loc desc="Giran" x="83336" />\n</list>`);
  });

  test("appendChildElement and removeElementSpan preserve comments and indentation", () => {
    const source = [
      `<list>`,
      `\t<!-- Header comment -->`,
      `\t<access level="0" name="User" />`,
      `</list>`,
    ].join("\n");

    const parsed = parseXmlCst(source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const added = appendChildElement(source, parsed.root, `<access level="1" name="Mod" />`);
    expect(added).toBe(
      [
        `<list>`,
        `\t<!-- Header comment -->`,
        `\t<access level="0" name="User" />`,
        `\t<access level="1" name="Mod" />`,
        `</list>`,
      ].join("\n"),
    );

    const parsed2 = parseXmlCst(added);
    expect(parsed2.ok).toBe(true);
    if (!parsed2.ok) return;
    const firstAccess = findChildElements(parsed2.root, "access")[0]!;
    const removed = removeElementSpan(added, firstAccess);
    expect(removed).toBe(
      [
        `<list>`,
        `\t<!-- Header comment -->`,
        `\t<access level="1" name="Mod" />`,
        `</list>`,
      ].join("\n"),
    );
  });

  test("appendChildElement expands self-closing parent", () => {
    const source = `<list>\n\t<skills/>\n</list>`;
    const parsed = parseXmlCst(source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const skills = findChildElements(parsed.root, "skills")[0]!;
    const updated = appendChildElement(source, skills, `<skill id="4121" level="1"/>`);
    expect(updated).toBe(`<list>\n\t<skills>\n\t\t<skill id="4121" level="1"/>\n\t</skills>\n</list>`);
  });

  test("setChildTextSpan updates element text", () => {
    const source = `<npcs>\n\t<npc>30006</npc>\n</npcs>`;
    const parsed = parseXmlCst(source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const npc = findChildElements(parsed.root, "npc")[0]!;
    expect(setChildTextSpan(source, npc, "30059")).toBe(`<npcs>\n\t<npc>30059</npc>\n</npcs>`);
  });
});
