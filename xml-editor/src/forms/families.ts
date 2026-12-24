import {
  appendChildElement,
  escapeXmlAttr,
  findChildElements,
  getAttr,
  getElementText,
  parseXmlCst,
  removeElementSpan,
  setAttrSpan,
  type XmlElement,
} from "../xml-cst.ts";
import {
  inspectXmlStructure,
  type AttrStats,
  type StructuralCandidate,
} from "./inspector.ts";
import { isSkillsFile } from "./skills.ts";

export type FormFieldType = "text" | "number" | "boolean" | "enum";

export type FormFieldDef = {
  attr: string;
  label: string;
  type: FormFieldType;
  options?: string[];
  optional?: boolean;
  refKind?: "items" | "skills" | "npcs";
  unknownSemantics?: boolean;
};

export type ChildCollectionDescriptor = {
  tag: string;
  label: string;
  singularLabel: string;
  titleAttr?: string;
  fields: FormFieldDef[];
  defaultXml: string;
  collapsible?: boolean;
};

export type RecordFormDescriptor = {
  id: string;
  label: string;
  source: "explicit" | "inferred";
  recordTag: string;
  titleAttr?: string;
  subtitleAttr?: string;
  addLabel: string;
  defaultRecordXml: string;
  fields: FormFieldDef[];
  collections: ChildCollectionDescriptor[];
  matchPath?: (normalizedPath: string, fileName: string) => boolean;
  matchShape?: (candidate: StructuralCandidate) => boolean;
};

export type FormFamilyId =
  | "armorSets"
  | "accessLevels"
  | "announcements"
  | "teleports"
  | "buyLists"
  | "bufferSkills"
  | "summonItems"
  | "multisell"
  | "items"
  | "npcs"
  | "skills"
  | "generic";

export type FormDetection =
  | {
      supported: true;
      family: "multisell" | "items" | "npcs" | "skills";
      label: string;
      root: XmlElement;
    }
  | {
      supported: true;
      family: Exclude<FormFamilyId, "multisell" | "items" | "npcs" | "skills">;
      label: string;
      root: XmlElement;
      descriptor: RecordFormDescriptor;
    }
  | {
      supported: false;
      reason: "malformed" | "unsupported";
      error?: string;
      detail?: string;
    };

export const TELEPORT_LOC_FIELDS: FormFieldDef[] = [
  { attr: "desc", label: "Destination Name", type: "text", optional: true },
  {
    attr: "type",
    label: "Teleport Type",
    type: "enum",
    optional: true,
    options: ["STANDARD", "NOBLE_HUNTING_ZONE_PASS", "NOBLE_HUNTING_ZONE_ADENA"],
  },
  { attr: "priceId", label: "Price Item ID", type: "number", refKind: "items", optional: true },
  { attr: "priceCount", label: "Price Count", type: "number", optional: true },
  { attr: "x", label: "X", type: "number" },
  { attr: "y", label: "Y", type: "number" },
  { attr: "z", label: "Z", type: "number" },
  { attr: "castleId", label: "Castle ID", type: "number", optional: true },
];

export const ITEM_CORE_FIELDS: FormFieldDef[] = [
  { attr: "id", label: "Item ID", type: "number" },
  { attr: "name", label: "Item Name", type: "text" },
  {
    attr: "type",
    label: "Item Type",
    type: "enum",
    options: ["Weapon", "Armor", "EtcItem"],
  },
];

export const NPC_CORE_FIELDS: FormFieldDef[] = [
  { attr: "id", label: "NPC ID", type: "number" },
  { attr: "name", label: "NPC Name", type: "text" },
  { attr: "title", label: "Title", type: "text", optional: true },
];

export const NPC_AI_FIELDS: FormFieldDef[] = [
  {
    attr: "type",
    label: "AI Type",
    type: "enum",
    options: ["DEFAULT", "FIGHTER", "MAGE", "BALANCED", "ARCHER", "HEALER"],
  },
  { attr: "aggro", label: "Aggro Range", type: "number" },
  { attr: "ssCount", label: "Soulshot Count", type: "number" },
  { attr: "ssRate", label: "Soulshot Rate", type: "number" },
  { attr: "spsCount", label: "Spiritshot Count", type: "number" },
  { attr: "spsRate", label: "Spiritshot Rate", type: "number" },
  { attr: "canMove", label: "Can Move", type: "boolean" },
  { attr: "seedable", label: "Seedable", type: "boolean" },
];

export const EXPLICIT_DESCRIPTORS: RecordFormDescriptor[] = [
  {
    id: "armorSets",
    label: "Armor Sets",
    source: "explicit",
    recordTag: "armorset",
    titleAttr: "name",
    addLabel: "Add armorset",
    fields: [
      { attr: "name", label: "Set Name", type: "text" },
      { attr: "chest", label: "Chest Item ID", type: "number", refKind: "items" },
      { attr: "legs", label: "Legs Item ID", type: "number", refKind: "items" },
      { attr: "head", label: "Head Item ID", type: "number", refKind: "items" },
      { attr: "gloves", label: "Gloves Item ID", type: "number", refKind: "items" },
      { attr: "feet", label: "Feet Item ID", type: "number", refKind: "items" },
      { attr: "shield", label: "Shield Item ID", type: "number", refKind: "items" },
      { attr: "skillId", label: "Set Skill ID", type: "number", refKind: "skills" },
      { attr: "shieldSkillId", label: "Shield Skill ID", type: "number", refKind: "skills" },
      { attr: "enchant6Skill", label: "+6 Enchant Skill ID", type: "number", refKind: "skills" },
    ],
    collections: [],
    defaultRecordXml: `<armorset name="New Armor Set" chest="0" legs="0" head="0" gloves="0" feet="0" skillId="0" shield="0" shieldSkillId="0" enchant6Skill="0"/>`,
    matchPath: (_path, fileName) => fileName === "armorSets.xml",
    matchShape: (c) => c.recordTag === "armorset" && !c.hasMixedRootContent,
  },
  {
    id: "accessLevels",
    label: "Access Levels",
    source: "explicit",
    recordTag: "access",
    titleAttr: "name",
    subtitleAttr: "level",
    addLabel: "Add access",
    fields: [
      { attr: "level", label: "Level", type: "number" },
      { attr: "name", label: "Role Name", type: "text" },
      { attr: "nameColor", label: "Name Color (Hex)", type: "text" },
      { attr: "titleColor", label: "Title Color (Hex)", type: "text" },
      { attr: "childLevel", label: "Child Level", type: "number", optional: true },
      { attr: "isGM", label: "Is GM", type: "boolean" },
      { attr: "allowFixedRes", label: "Allow Fixed Res", type: "boolean" },
      { attr: "allowTransaction", label: "Allow Transactions", type: "boolean" },
      { attr: "allowAltg", label: "Allow Alt+G", type: "boolean" },
      { attr: "giveDamage", label: "Can Give Damage", type: "boolean" },
    ],
    collections: [],
    defaultRecordXml: `<access level="9" name="New Role" nameColor="FFFFFF" titleColor="FFFF77" isGM="false" allowFixedRes="false" allowTransaction="false" allowAltg="false" giveDamage="false"/>`,
    matchPath: (_path, fileName) => fileName === "accessLevels.xml",
    matchShape: (c) => c.recordTag === "access" && !c.hasMixedRootContent,
  },
  {
    id: "announcements",
    label: "Announcements",
    source: "explicit",
    recordTag: "announcement",
    titleAttr: "message",
    addLabel: "Add announcement",
    fields: [
      { attr: "message", label: "Message", type: "text" },
      { attr: "critical", label: "Critical", type: "boolean" },
      { attr: "auto", label: "Auto Broadcast", type: "boolean" },
      { attr: "initial_delay", label: "Initial Delay (s)", type: "number", optional: true },
      { attr: "delay", label: "Repeat Delay (s)", type: "number", optional: true },
      { attr: "limit", label: "Limit (0 = unlimited)", type: "number", optional: true },
    ],
    collections: [],
    defaultRecordXml: `<announcement message="Welcome to the server" critical="false" auto="false" initial_delay="0" delay="0" limit="0"/>`,
    matchPath: (_path, fileName) => fileName === "announcements.xml",
    matchShape: (c) => c.recordTag === "announcement" && !c.hasMixedRootContent,
  },
  {
    id: "teleports",
    label: "Teleports",
    source: "explicit",
    recordTag: "telPosList",
    titleAttr: "npcId",
    addLabel: "Add NPC Group",
    fields: [{ attr: "npcId", label: "Gatekeeper NPC ID", type: "number", refKind: "npcs" }],
    collections: [
      {
        tag: "loc",
        label: "Destinations",
        singularLabel: "destination",
        titleAttr: "desc",
        fields: TELEPORT_LOC_FIELDS,
        defaultXml: `<loc desc="New Destination" type="STANDARD" priceId="57" priceCount="1000" x="0" y="0" z="0" />`,
        collapsible: true,
      },
    ],
    defaultRecordXml: `<telPosList npcId="30006">\n\t<loc desc="New Destination" type="STANDARD" priceId="57" priceCount="1000" x="0" y="0" z="0" />\n</telPosList>`,
    matchPath: (_path, fileName) => fileName === "teleports.xml",
    matchShape: (c) =>
      c.recordTag === "telPosList" &&
      !c.hasMixedRootContent &&
      c.childCollections.some((col) => col.tag === "loc"),
  },
  {
    id: "buyLists",
    label: "Buy Lists",
    source: "explicit",
    recordTag: "buyList",
    titleAttr: "id",
    subtitleAttr: "npcId",
    addLabel: "Add Buy List",
    fields: [
      { attr: "id", label: "Buy List ID", type: "number" },
      { attr: "npcId", label: "NPC ID", type: "number", refKind: "npcs" },
    ],
    collections: [
      {
        tag: "product",
        label: "Products",
        singularLabel: "product",
        titleAttr: "id",
        fields: [
          { attr: "id", label: "Item ID", type: "number", refKind: "items" },
          { attr: "price", label: "Price", type: "number" },
        ],
        defaultXml: `<product id="57" price="0"/>`,
        collapsible: true,
      },
    ],
    defaultRecordXml: `<buyList id="1" npcId="30001">\n\t<product id="57" price="0"/>\n</buyList>`,
    matchPath: (_path, fileName) => fileName === "buyLists.xml",
    matchShape: (c) =>
      c.recordTag === "buyList" &&
      !c.hasMixedRootContent &&
      c.childCollections.some((col) => col.tag === "product"),
  },
  {
    id: "bufferSkills",
    label: "Buffer Skills",
    source: "explicit",
    recordTag: "category",
    titleAttr: "type",
    addLabel: "Add Category",
    fields: [{ attr: "type", label: "Category Type", type: "text" }],
    collections: [
      {
        tag: "buff",
        label: "Buffs",
        singularLabel: "buff",
        titleAttr: "id",
        fields: [
          { attr: "id", label: "Skill ID", type: "number", refKind: "skills" },
          { attr: "level", label: "Level", type: "number", optional: true },
          { attr: "price", label: "Price", type: "number", optional: true },
          { attr: "desc", label: "Description", type: "text", optional: true },
        ],
        defaultXml: `<buff id="1035" desc="New buff"/>`,
        collapsible: true,
      },
    ],
    defaultRecordXml: `<category type="New Category">\n\t<buff id="1035" desc="New buff"/>\n</category>`,
    matchPath: (_path, fileName) => fileName === "bufferSkills.xml",
    matchShape: (c) =>
      c.recordTag === "category" &&
      !c.hasMixedRootContent &&
      c.childCollections.some((col) => col.tag === "buff"),
  },
  {
    id: "summonItems",
    label: "Summon Items",
    source: "explicit",
    recordTag: "item",
    titleAttr: "id",
    subtitleAttr: "npcId",
    addLabel: "Add Summon Item",
    fields: [
      { attr: "id", label: "Item ID", type: "number", refKind: "items" },
      { attr: "npcId", label: "Summon NPC ID", type: "number", refKind: "npcs" },
      { attr: "summonType", label: "Summon Type", type: "number" },
    ],
    collections: [],
    defaultRecordXml: `<item id="2375" npcId="12077" summonType="1"/>`,
    matchPath: (_path, fileName) => fileName === "summonItems.xml",
    matchShape: (c) =>
      c.recordTag === "item" &&
      !c.hasMixedRootContent &&
      c.childCollections.length === 0 &&
      c.recordAttrs.some((a) => a.name === "summonType") &&
      c.recordAttrs.some((a) => a.name === "npcId"),
  },
];

// Kept for backward compatibility with existing tests/imports
export const FLAT_FAMILIES = {
  armorSets: {
    label: EXPLICIT_DESCRIPTORS[0]!.label,
    recordTag: EXPLICIT_DESCRIPTORS[0]!.recordTag,
    titleAttr: EXPLICIT_DESCRIPTORS[0]!.titleAttr!,
    fields: EXPLICIT_DESCRIPTORS[0]!.fields,
    defaultXml: EXPLICIT_DESCRIPTORS[0]!.defaultRecordXml,
  },
  accessLevels: {
    label: EXPLICIT_DESCRIPTORS[1]!.label,
    recordTag: EXPLICIT_DESCRIPTORS[1]!.recordTag,
    titleAttr: EXPLICIT_DESCRIPTORS[1]!.titleAttr!,
    fields: EXPLICIT_DESCRIPTORS[1]!.fields,
    defaultXml: EXPLICIT_DESCRIPTORS[1]!.defaultRecordXml,
  },
  announcements: {
    label: EXPLICIT_DESCRIPTORS[2]!.label,
    recordTag: EXPLICIT_DESCRIPTORS[2]!.recordTag,
    titleAttr: EXPLICIT_DESCRIPTORS[2]!.titleAttr!,
    fields: EXPLICIT_DESCRIPTORS[2]!.fields,
    defaultXml: EXPLICIT_DESCRIPTORS[2]!.defaultRecordXml,
  },
};

function humanizeTag(tag: string): string {
  const spaced = tag
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  return spaced ? spaced[0]!.toUpperCase() + spaced.slice(1) : tag;
}

function defaultAttrValue(type: "text" | "number" | "boolean"): string {
  if (type === "number") return "0";
  if (type === "boolean") return "false";
  return "";
}

function attrStatsToFields(attrs: AttrStats[], totalCount: number): FormFieldDef[] {
  return attrs.map((a) => ({
    attr: a.name,
    label: a.name,
    type: a.inferredType,
    optional: a.count < totalCount,
    unknownSemantics: true,
  }));
}

function pickTitleAttr(attrs: AttrStats[]): string | undefined {
  for (const preferred of ["name", "desc", "alias", "type", "title", "id"]) {
    if (attrs.some((a) => a.name === preferred)) return preferred;
  }
  return attrs[0]?.name;
}

export function buildInferredDescriptor(candidate: StructuralCandidate): RecordFormDescriptor {
  const fields = attrStatsToFields(candidate.recordAttrs, candidate.recordCount);
  const titleAttr = pickTitleAttr(candidate.recordAttrs);

  const collections: ChildCollectionDescriptor[] = candidate.childCollections.map((col) => {
    const colFields = attrStatsToFields(col.attrs, col.totalCount);
    const requiredAttrs = colFields
      .filter((f) => !f.optional)
      .map((f) => `${f.attr}="${defaultAttrValue(f.type as "text" | "number" | "boolean")}"`)
      .join(" ");
    const defaultXml = requiredAttrs ? `<${col.tag} ${requiredAttrs}/>` : `<${col.tag}/>`;

    return {
      tag: col.tag,
      label: `${humanizeTag(col.tag)}s`,
      singularLabel: col.tag,
      titleAttr: pickTitleAttr(col.attrs),
      fields: colFields,
      defaultXml,
      collapsible: true,
    };
  });

  const requiredRecAttrs = fields
    .filter((f) => !f.optional)
    .map((f) => `${f.attr}="${defaultAttrValue(f.type as "text" | "number" | "boolean")}"`)
    .join(" ");
  const openTag = requiredRecAttrs ? `<${candidate.recordTag} ${requiredRecAttrs}` : `<${candidate.recordTag}`;
  const defaultRecordXml = collections.length
    ? `${openTag}>\n\t${collections[0]!.defaultXml}\n</${candidate.recordTag}>`
    : `${openTag}/>`;

  return {
    id: "generic",
    label: `${humanizeTag(candidate.recordTag)}s`,
    source: "inferred",
    recordTag: candidate.recordTag,
    titleAttr,
    addLabel: `Add ${candidate.recordTag}`,
    defaultRecordXml,
    fields,
    collections,
  };
}

export function detectFormFamily(path: string, source: string): FormDetection {
  const parsed = parseXmlCst(source);
  if (!parsed.ok) {
    return { supported: false, reason: "malformed", error: parsed.error };
  }
  const { root } = parsed;
  if (root.name !== "list") {
    return {
      supported: false,
      reason: "unsupported",
      detail: `Root element is <${root.name}>; structured forms currently expect a <list> root.`,
    };
  }

  const normalized = path.replaceAll("\\", "/");
  const fileName = normalized.split("/").at(-1) ?? normalized;

  if (normalized.startsWith("multisell/")) {
    return { supported: true, family: "multisell", label: "Multisell Shop", root };
  }
  if (normalized.startsWith("items/")) {
    return { supported: true, family: "items", label: "Items", root };
  }
  if (normalized.startsWith("npcs/")) {
    return { supported: true, family: "npcs", label: "NPCs", root };
  }
  if (isSkillsFile(normalized, root)) {
    return { supported: true, family: "skills", label: "Skills", root };
  }

  const pathMatch = EXPLICIT_DESCRIPTORS.find((desc) => desc.matchPath?.(normalized, fileName));
  if (pathMatch) {
    return {
      supported: true,
      family: pathMatch.id as Exclude<FormFamilyId, "multisell" | "items" | "npcs">,
      label: pathMatch.label,
      root,
      descriptor: pathMatch,
    };
  }

  const candidate = inspectXmlStructure(root);
  const shapeMatch = EXPLICIT_DESCRIPTORS.find((desc) => desc.matchShape?.(candidate));
  if (shapeMatch) {
    return {
      supported: true,
      family: shapeMatch.id as Exclude<FormFamilyId, "multisell" | "items" | "npcs">,
      label: shapeMatch.label,
      root,
      descriptor: shapeMatch,
    };
  }

  if (candidate.confidence === "high") {
    const inferred = buildInferredDescriptor(candidate);
    return {
      supported: true,
      family: "generic",
      label: inferred.label,
      root,
      descriptor: inferred,
    };
  }

  return {
    supported: false,
    reason: "unsupported",
    detail: candidate.rejectionReason,
  };
}

export function updateRecordAttribute(
  source: string,
  element: XmlElement,
  attr: string,
  value: string,
  optional = false,
): string {
  const nextVal = optional && value === "" ? null : value;
  return setAttrSpan(source, element, attr, nextVal);
}

export function addRecordToParent(
  source: string,
  parent: XmlElement,
  elementXml: string,
): string {
  return appendChildElement(source, parent, elementXml);
}

export function removeRecord(source: string, element: XmlElement): string {
  return removeElementSpan(source, element);
}

export function getSetEntries(entity: XmlElement): XmlElement[] {
  return findChildElements(entity, "set").filter((el) => getAttr(el, "name") !== undefined);
}

export function getForStatEntries(itemEl: XmlElement): { forEl: XmlElement | null; stats: XmlElement[] } {
  const forEl = findChildElements(itemEl, "for")[0] ?? null;
  if (!forEl) return { forEl: null, stats: [] };
  const stats = findChildElements(forEl, "set").filter((el) => getAttr(el, "stat") !== undefined);
  return { forEl, stats };
}

export function addItemStat(source: string, itemEl: XmlElement, statName: string, val: string): string {
  const forEl = findChildElements(itemEl, "for")[0];
  const statXml = `<set stat="${escapeXmlAttr(statName)}" val="${escapeXmlAttr(val)}" />`;
  if (forEl) {
    return appendChildElement(source, forEl, statXml);
  }
  return appendChildElement(source, itemEl, `<for>\n\t${statXml}\n</for>`);
}

export function addNpcSkill(source: string, npcEl: XmlElement, id: string, level: string): string {
  const skillsEl = findChildElements(npcEl, "skills")[0];
  const skillXml = `<skill id="${escapeXmlAttr(id)}" level="${escapeXmlAttr(level)}"/>`;
  if (skillsEl) {
    return appendChildElement(source, skillsEl, skillXml);
  }
  return appendChildElement(source, npcEl, `<skills>\n\t${skillXml}\n</skills>`);
}

export function addMultisellNpc(source: string, listEl: XmlElement, npcId: string): string {
  const npcsEl = findChildElements(listEl, "npcs")[0];
  const npcXml = `<npc>${escapeXmlAttr(npcId)}</npc>`;
  if (npcsEl) {
    return appendChildElement(source, npcsEl, npcXml);
  }
  return appendChildElement(source, listEl, `<npcs>\n\t${npcXml}\n</npcs>`);
}

export function getUnknownChildTags(
  entity: XmlElement,
  knownTags: Set<string>,
): string[] {
  const unknown = new Set<string>();
  for (const child of entity.children) {
    if (child.kind === "element" && !knownTags.has(child.name)) {
      unknown.add(child.name);
    }
  }
  return [...unknown];
}

export function getUnknownAttributes(
  element: XmlElement,
  knownAttrs: Set<string>,
): string[] {
  const unknown: string[] = [];
  for (const attr of element.attrs) {
    if (!knownAttrs.has(attr.name)) {
      unknown.push(attr.name);
    }
  }
  return unknown;
}

export function getMultisellSummary(itemEl: XmlElement, indexNames: Map<string, string>): string {
  const prods = findChildElements(itemEl, "production");
  if (!prods.length) return "Empty trade entry";
  return prods
    .map((p) => {
      const id = getAttr(p, "id") ?? "?";
      const count = getAttr(p, "count") ?? "1";
      const name = indexNames.get(id);
      return name ? `${count}x ${name} (#${id})` : `${count}x Item #${id}`;
    })
    .join(", ");
}

export { getAttr, getElementText, findChildElements };
