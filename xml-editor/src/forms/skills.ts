import {
  appendChildElement,
  escapeXmlAttr,
  escapeXmlText,
  findChildElements,
  getAttr,
  getElementText,
  removeElementSpan,
  setAttrSpan,
  setChildTextSpan,
  type XmlElement,
} from "../xml-cst.ts";
import type { FormFieldDef } from "./families.ts";

export const SKILL_CORE_FIELDS: FormFieldDef[] = [
  { attr: "id", label: "Skill ID", type: "number" },
  { attr: "levels", label: "Levels", type: "number" },
  { attr: "name", label: "Skill Name", type: "text" },
  { attr: "enchantLevels1", label: "Enchant Levels 1", type: "number", optional: true },
  { attr: "enchantLevels2", label: "Enchant Levels 2", type: "number", optional: true },
];

export const SKILL_KNOWN_DIRECT_TAGS = new Set([
  "set",
  "table",
  "for",
  "cond",
  "enchant1",
  "enchant2",
  "enchant1for",
  "enchant2for",
]);

export const WHITESPACE_ARRAY_SET_NAMES = new Set(["negateStats"]);

export type SkillNodeFamily = {
  tag: string;
  label: string;
  knownAttrs: string[];
  allowedChildren: string[];
  defaultXml: string;
};

const STAT_OP_ATTRS = ["stat", "val"];
const STAT_OP_CHILDREN = ["using", "and", "or", "not", "player", "target", "game"];

export const SKILL_NODE_FAMILIES: Record<string, SkillNodeFamily> = {
  for: {
    tag: "for",
    label: "Effects (<for>)",
    knownAttrs: [],
    allowedChildren: ["effect", "add", "mul", "addMul", "sub", "subDiv", "basemul", "using", "cond", "set"],
    defaultXml: `<for>\n</for>`,
  },
  enchant1for: {
    tag: "enchant1for",
    label: "Enchant 1 Effects (<enchant1for>)",
    knownAttrs: [],
    allowedChildren: ["effect", "add", "mul", "addMul", "sub", "subDiv", "basemul", "using", "cond", "set"],
    defaultXml: `<enchant1for>\n</enchant1for>`,
  },
  enchant2for: {
    tag: "enchant2for",
    label: "Enchant 2 Effects (<enchant2for>)",
    knownAttrs: [],
    allowedChildren: ["effect", "add", "mul", "addMul", "sub", "subDiv", "basemul", "using", "cond", "set"],
    defaultXml: `<enchant2for>\n</enchant2for>`,
  },
  cond: {
    tag: "cond",
    label: "Condition (<cond>)",
    knownAttrs: ["msg", "msgId", "addName"],
    allowedChildren: ["and", "or", "not", "using", "player", "target", "game"],
    defaultXml: `<cond>\n</cond>`,
  },
  effect: {
    tag: "effect",
    label: "Effect",
    knownAttrs: [
      "name",
      "time",
      "val",
      "count",
      "stackOrder",
      "stackType",
      "effectPower",
      "effectType",
      "noicon",
      "self",
      "abnormal",
      "abnormalTime",
      "abnormalLvl",
      "abnormalType",
      "triggeredId",
      "triggeredLevel",
      "chanceType",
      "activationChance",
      "activationMinDamage",
      "player_state",
      "special",
    ],
    allowedChildren: ["add", "mul", "addMul", "sub", "subDiv", "basemul", "using", "cond", "set"],
    defaultXml: `<effect name="Buff" time="60" val="0"/>`,
  },
  add: {
    tag: "add",
    label: "Add",
    knownAttrs: STAT_OP_ATTRS,
    allowedChildren: STAT_OP_CHILDREN,
    defaultXml: `<add stat="pAtk" val="0"/>`,
  },
  mul: {
    tag: "mul",
    label: "Mul",
    knownAttrs: STAT_OP_ATTRS,
    allowedChildren: STAT_OP_CHILDREN,
    defaultXml: `<mul stat="pAtk" val="1"/>`,
  },
  addMul: {
    tag: "addMul",
    label: "AddMul",
    knownAttrs: STAT_OP_ATTRS,
    allowedChildren: STAT_OP_CHILDREN,
    defaultXml: `<addMul stat="pAtk" val="1"/>`,
  },
  sub: {
    tag: "sub",
    label: "Sub",
    knownAttrs: STAT_OP_ATTRS,
    allowedChildren: STAT_OP_CHILDREN,
    defaultXml: `<sub stat="pAtk" val="0"/>`,
  },
  subDiv: {
    tag: "subDiv",
    label: "SubDiv",
    knownAttrs: STAT_OP_ATTRS,
    allowedChildren: STAT_OP_CHILDREN,
    defaultXml: `<subDiv stat="pAtk" val="1"/>`,
  },
  basemul: {
    tag: "basemul",
    label: "BaseMul",
    knownAttrs: STAT_OP_ATTRS,
    allowedChildren: STAT_OP_CHILDREN,
    defaultXml: `<basemul stat="rCrit" val="0"/>`,
  },
  set: {
    tag: "set",
    label: "Stat Set",
    knownAttrs: STAT_OP_ATTRS,
    allowedChildren: [],
    defaultXml: `<set stat="pAtk" val="0"/>`,
  },
  using: {
    tag: "using",
    label: "Using",
    knownAttrs: ["kind"],
    allowedChildren: [],
    defaultXml: `<using kind="SWORD"/>`,
  },
  and: {
    tag: "and",
    label: "And",
    knownAttrs: [],
    allowedChildren: ["and", "or", "not", "using", "player", "target", "game"],
    defaultXml: `<and>\n</and>`,
  },
  or: {
    tag: "or",
    label: "Or",
    knownAttrs: [],
    allowedChildren: ["and", "or", "not", "using", "player", "target", "game"],
    defaultXml: `<or>\n</or>`,
  },
  not: {
    tag: "not",
    label: "Not",
    knownAttrs: [],
    allowedChildren: ["and", "or", "not", "using", "player", "target", "game"],
    defaultXml: `<not>\n</not>`,
  },
  player: {
    tag: "player",
    label: "Player",
    knownAttrs: [
      "hp",
      "mp",
      "level",
      "flying",
      "resting",
      "moving",
      "running",
      "behind",
      "front",
      "olympiad",
      "clanHall",
      "castle",
      "riding",
      "invSize",
      "weight",
      "Charges",
      "spell_force",
      "battle_force",
      "seed_any",
      "seed_various",
      "active_skill_id_lvl",
    ],
    allowedChildren: [],
    defaultXml: `<player hp="50"/>`,
  },
  target: {
    tag: "target",
    label: "Target",
    knownAttrs: ["npcId", "active_skill_id", "race_id", "hp_min_max"],
    allowedChildren: [],
    defaultXml: `<target race_id="0"/>`,
  },
  game: {
    tag: "game",
    label: "Game",
    knownAttrs: ["night"],
    allowedChildren: [],
    defaultXml: `<game night="true"/>`,
  },
};

export function isSkillsFile(normalizedPath: string, root: XmlElement): boolean {
  if (!normalizedPath.startsWith("skills/") || root.name !== "list") {
    return false;
  }
  const elements = findChildElements(root);
  return elements.length > 0 && elements.every((el) => el.name === "skill");
}

export function isWhitespaceArraySet(name: string): boolean {
  return WHITESPACE_ARRAY_SET_NAMES.has(name);
}

export function tokenizeWhitespaceArray(raw: string): string[] {
  const trimmed = raw.trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

export function serializeWhitespaceArray(tokens: string[]): string {
  return tokens
    .map((t) => t.trim())
    .filter(Boolean)
    .join(" ");
}

export function getSkillTables(skillEl: XmlElement): XmlElement[] {
  return findChildElements(skillEl, "table");
}

export function getSkillEnchantEntries(skillEl: XmlElement, slot: 1 | 2): XmlElement[] {
  return findChildElements(skillEl, slot === 1 ? "enchant1" : "enchant2");
}

export function addSkillSet(source: string, skillEl: XmlElement, name = "new_property", val = "0"): string {
  return appendChildElement(source, skillEl, `<set name="${escapeXmlAttr(name)}" val="${escapeXmlAttr(val)}"/>`);
}

export function addSkillTable(source: string, skillEl: XmlElement, name = "#newTable", values = "0"): string {
  return appendChildElement(
    source,
    skillEl,
    `<table name="${escapeXmlAttr(name)}"> ${escapeXmlText(values)} </table>`,
  );
}

export function updateSkillTableText(source: string, tableEl: XmlElement, nextText: string): string {
  return setChildTextSpan(source, tableEl, nextText);
}

export function addSkillEnchantEntry(
  source: string,
  skillEl: XmlElement,
  slot: 1 | 2,
  name = "power",
  val = "#ench1Power",
): string {
  const tag = slot === 1 ? "enchant1" : "enchant2";
  return appendChildElement(
    source,
    skillEl,
    `<${tag} name="${escapeXmlAttr(name)}" val="${escapeXmlAttr(val)}"/>`,
  );
}

export function hasNonWhitespaceTextChildren(el: XmlElement): boolean {
  return el.children.some((c) => c.kind === "text" && c.raw.trim() !== "");
}

export function canSafelyEditSkillNode(el: XmlElement): { safe: boolean; reason?: string } {
  if (!SKILL_NODE_FAMILIES[el.name]) {
    return { safe: false, reason: `Unrecognized node <${el.name}> is preserved as read-only in Form mode.` };
  }
  if (hasNonWhitespaceTextChildren(el)) {
    return { safe: false, reason: `<${el.name}> contains inline text content; edit in Code mode.` };
  }
  return { safe: true };
}

export function addSkillSectionChild(
  source: string,
  skillEl: XmlElement,
  sectionTag: "for" | "enchant1for" | "enchant2for" | "cond",
  childTag: string,
): string {
  const childFamily = SKILL_NODE_FAMILIES[childTag];
  if (!childFamily) {
    throw new Error(`Unsupported child tag <${childTag}>`);
  }
  const sectionEl = findChildElements(skillEl, sectionTag)[0];
  if (sectionEl) {
    return appendChildElement(source, sectionEl, childFamily.defaultXml);
  }
  return appendChildElement(
    source,
    skillEl,
    `<${sectionTag}>\n\t${childFamily.defaultXml}\n</${sectionTag}>`,
  );
}

export function addChildToSkillNode(
  source: string,
  parentEl: XmlElement,
  childTag: string,
): string {
  const family = SKILL_NODE_FAMILIES[parentEl.name];
  const childFamily = SKILL_NODE_FAMILIES[childTag];
  if (!family || !childFamily || !family.allowedChildren.includes(childTag)) {
    throw new Error(`Cannot add <${childTag}> inside <${parentEl.name}>`);
  }
  return appendChildElement(source, parentEl, childFamily.defaultXml);
}

export function updateSkillNodeAttr(
  source: string,
  el: XmlElement,
  attr: string,
  val: string,
  removeIfEmpty = false,
): string {
  return setAttrSpan(source, el, attr, removeIfEmpty && val === "" ? null : val);
}

export function removeSkillElement(source: string, el: XmlElement): string {
  return removeElementSpan(source, el);
}

export { findChildElements, getAttr, getElementText };
