import { findChildElements, getAttr, getElementText, parseXmlCst, type XmlElement } from "./xml-cst.ts";

export type Family = "items" | "skills" | "npcs";
export type TableName = "itemname-e" | "weapongrp" | "armorgrp" | "etcitemgrp" | "skillgrp" | "skillname-e" | "npcgrp";
export const TABLES: Record<TableName, { keys: number[]; headers: string[]; family: Family }> = {
  "itemname-e": { keys: [0], headers: ["id"], family: "items" },
  weapongrp: { keys: [1], headers: ["id"], family: "items" },
  armorgrp: { keys: [1], headers: ["id"], family: "items" },
  etcitemgrp: { keys: [1], headers: ["id"], family: "items" },
  skillgrp: { keys: [0, 1], headers: ["skill_id", "skill_level"], family: "skills" },
  "skillname-e": { keys: [0, 1], headers: ["id", "level"], family: "skills" },
  npcgrp: { keys: [0], headers: ["tag"], family: "npcs" },
};
// Resolve keys from the actual TSV header, in logical key order.
export function keyColumns(table: TableName, header: string[]): number[] {
  return TABLES[table].headers.map(name => {
    const column = header.indexOf(name);
    if (column < 0 || header.lastIndexOf(name) !== column)
      throw new Error(`Expected one ${name} column in ${table}`);
    return column;
  });
}
export const familyTables = (family: Family) => (Object.keys(TABLES) as TableName[]).filter(t => TABLES[t].family === family);
export const familyForPath = (path: string): Family | null => {
  const part = path.split("/")[0];
  return part === "items" || part === "skills" || part === "npcs" ? part : null;
};
export const itemGroup = (type: string | undefined): TableName | null =>
  type === "Weapon" ? "weapongrp" : type === "Armor" ? "armorgrp" : type === "EtcItem" ? "etcitemgrp" : null;

export function records(xml: string, family: Family): Map<number, XmlElement> {
  const parsed = parseXmlCst(xml);
  if (!parsed.ok) throw new Error(parsed.error);
  const result = new Map<number, XmlElement>();
  for (const el of findChildElements(parsed.root, family === "items" ? "item" : family === "skills" ? "skill" : "npc")) {
    const raw = getAttr(el, "id") ?? "";
    const id = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(id) || id < 1 || result.has(id)) throw new Error(`Invalid or duplicate record ID ${raw}`);
    result.set(id, el);
  }
  return result;
}

export function skillLevels(el: XmlElement): number[] {
  const read = (name: string, required = false) => {
    const raw = getAttr(el, name) ?? (required ? "" : "0");
    if (!/^\d+$/.test(raw) || Number(raw) > 1000) throw new Error(`Invalid ${name}`);
    return Number(raw);
  };
  const base = read("levels", true), first = read("enchantLevels1"), second = read("enchantLevels2");
  if (!base || base > 100 || first > 40 || second > 40) throw new Error("Skill levels overlap client ranges");
  return [...Array.from({ length: base }, (_, i) => i + 1),
    ...Array.from({ length: first }, (_, i) => 101 + i),
    ...Array.from({ length: second }, (_, i) => 141 + i)];
}

// Resolve a direct skill set's literal or table value using the loader's level indices.
export function skillValue(el: XmlElement, name: string, level: number): string | undefined {
  const levels = skillLevels(el);
  if (!levels.includes(level)) return undefined;
  const group = level >= 141 ? "enchant2" : level >= 101 ? "enchant1" : undefined;
  const enchant = group && findChildElements(el, group).find(e => getAttr(e, "name") === name);
  const set = enchant || findChildElements(el, "set").find(e => getAttr(e, "name") === name);
  const value = set && getAttr(set, "val")?.trim();
  if (!value?.startsWith("#")) return value;
  const table = findChildElements(el, "table").find(e => getAttr(e, "name") === value);
  if (!table) return undefined;
  const values = getElementText(table).trim().split(/\s+/);
  const base = Number(getAttr(el, "levels"));
  const index = enchant ? level - (group === "enchant1" ? 101 : 141) : group ? base - 1 : level - 1;
  return values[index];
}

export type CellOverride = { table: TableName; level?: number; column: number; header: string; value: string };
export type Extra = { id: number; group?: TableName; donors?: Partial<Record<TableName, number[]>>; cells: CellOverride[] };
export type SyncContext = {
  versions: Record<string, string>;
  extras: Record<number, Extra>;
  extraVersions: Record<number, string>;
  headers: Partial<Record<TableName, string[]>>;
  rows: Partial<Record<TableName, Record<string, string[]>>>;
};
export type SyncRequest = {
  path: string; content: string; version: string;
  versions: Record<string, string>; extraVersions: Record<number, string>;
  extras: Record<number, Extra>; migrations?: Record<number, number>; dryRun?: boolean;
};
export type Change = { table: TableName; key: number[]; action: "insert" | "update" | "delete" };
export type Preview = { changes: Change[]; paths: string[] };
