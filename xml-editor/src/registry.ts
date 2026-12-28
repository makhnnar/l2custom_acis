import { findChildElements, getAttr, type XmlElement } from "./xml-cst.ts";
import { keyColumns, skillValue, type TableName } from "./sync-model.ts";

export type Field = { column: number; header: string; source: "xml" | "extras"; xml?: "name" | "weight" | "mpConsume" | "hitTime"; validate?: "integer" };
export function fields(table: TableName, header: string[]): Field[] {
  const mapped: Field[] = [];
  if (table === "itemname-e") mapped.push({ column: 1, header: "name", source: "xml", xml: "name" });
  if (table === "skillgrp") {
    mapped.push({ column: 3, header: "mp_consume", source: "xml", xml: "mpConsume" });
    mapped.push({ column: 6, header: "hit_time", source: "xml", xml: "hitTime" });
  }
  if (table === "skillname-e") mapped.push({ column: 2, header: "name", source: "xml", xml: "name" });
  if (["weapongrp", "armorgrp", "etcitemgrp"].includes(table))
    mapped.push({ column: 19, header: "weight", source: "xml", xml: "weight", validate: "integer" });
  for (const field of mapped) {
    const column = header.indexOf(field.header);
    if (column < 0 || header.lastIndexOf(field.header) !== column)
      throw new Error(`Expected one ${field.header} column in ${table}`);
    field.column = column;
  }
  const keys = keyColumns(table, header);
  return header.flatMap((label, column) => keys.includes(column) ? [] :
    [mapped.find(f => f.column === column) ?? { column, header: label, source: "extras" as const }]);
}
export function xmlValue(el: XmlElement, source: NonNullable<Field["xml"]>, level?: number): string | undefined {
  if (source === "mpConsume" || source === "hitTime") {
    const value = level === undefined ? undefined : skillValue(el, source, level);
    if (value === undefined) return undefined;
    if (!/^\d+(?:\.\d+)?$/.test(value)) throw new Error(`Invalid ${source}`);
    return source === "hitTime" ? (Number(value) / 1000).toFixed(6) : value;
  }
  if (source === "name") return getAttr(el, "name");
  const set = findChildElements(el, "set").find(e => getAttr(e, "name") === "weight");
  const value = set && getAttr(set, "val");
  if (value !== undefined && !/^\d+$/.test(value)) throw new Error("Weight must be a nonnegative integer");
  return value;
}
