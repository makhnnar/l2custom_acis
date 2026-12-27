import { escapeXmlAttr, findChildElements, getAttr, parseXmlCst } from "./xml-cst.ts";
import { TABLES, type Extra, type TableName } from "./sync-model.ts";

export function parseExtra(source: string, id: number): Extra {
  const parsed = parseXmlCst(source);
  if (!parsed.ok || parsed.root.name !== "client-data" || getAttr(parsed.root, "version") !== "1" || getAttr(parsed.root, "id") !== String(id))
    throw new Error("Invalid client-data document");
  const table = (s: string | undefined): TableName => {
    if (!s || !(s in TABLES)) throw new Error("Unknown client table");
    return s as TableName;
  };
  const result: Extra = { id, cells: [] };
  const group = getAttr(parsed.root, "group");
  if (group) result.group = table(group);
  for (const donor of findChildElements(parsed.root, "donor")) {
    const key = (getAttr(donor, "key") ?? "").split(":").map(Number);
    if (!key.length || key.some(n => !Number.isSafeInteger(n) || n < 1)) throw new Error("Invalid donor key");
    (result.donors ??= {})[table(getAttr(donor, "table"))] = key;
  }
  for (const cell of findChildElements(parsed.root, "cell")) {
    const column = Number(getAttr(cell, "column") ?? NaN);
    const level = getAttr(cell, "level");
    if (!Number.isSafeInteger(column) || column < 0 || (level !== undefined && !/^\d+$/.test(level))) throw new Error("Invalid cell");
    result.cells.push({ table: table(getAttr(cell, "table")), column, header: getAttr(cell, "header") ?? "",
      value: getAttr(cell, "value") ?? "", ...(level === undefined ? {} : { level: Number(level) }) });
  }
  return result;
}
export function serializeExtra(extra: Extra): string {
  const attr = (v: string | number) => escapeXmlAttr(String(v));
  const lines = [`<?xml version="1.0" encoding="UTF-8"?>\n<client-data version="1" id="${extra.id}"${extra.group ? ` group="${attr(extra.group)}"` : ""}>`];
  for (const [table, key] of Object.entries(extra.donors ?? {}))
    lines.push(`  <donor table="${attr(table)}" key="${key.join(":")}" />`);
  for (const c of extra.cells)
    lines.push(`  <cell table="${attr(c.table)}" column="${c.column}" header="${attr(c.header)}"${c.level === undefined ? "" : ` level="${c.level}"`} value="${attr(c.value)}" />`);
  return lines.join("\n") + "\n</client-data>\n";
}
