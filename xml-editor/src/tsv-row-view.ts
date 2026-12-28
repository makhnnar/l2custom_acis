import { fields, xmlValue } from "./registry.ts";
import { keyColumns, type CellOverride, type TableName } from "./sync-model.ts";
import type { XmlElement } from "./xml-cst.ts";

export function effectiveRow(table: TableName, header: string[], base: string[], key: number[],
  el: XmlElement, overrides: CellOverride[], level?: number, previous?: XmlElement): string[] {
  if (base.length !== header.length) throw new Error("Missing or incomplete row");
  const cells = [...base];
  keyColumns(table, header).forEach((col, i) => { cells[col] = String(key[i]); });
  for (const field of fields(table, header)) {
    const override = overrides.find(c => c.table === table && c.level === level && c.column === field.column);
    if (override) { cells[field.column] = override.value; continue; }
    const value = field.xml ? xmlValue(el, field.xml, level) : undefined;
    const oldValue = previous && field.xml ? xmlValue(previous, field.xml, level) : undefined;
    if (value !== undefined && (!previous || value !== oldValue)) cells[field.column] = value;
  }
  return cells;
}

export function rowChanges(table: TableName, header: string[], original: string[], text: string,
  level?: number): CellOverride[] {
  const cells = text.replace(/\r?\n$/, "").split("\t");
  if (/[\r\n]/.test(cells.join("")) || cells.length !== header.length || original.length !== header.length)
    throw new Error(`Expected one TSV row with ${header.length} columns`);
  for (const col of keyColumns(table, header))
    if (cells[col] !== original[col]) throw new Error("Key columns cannot be edited");
  return fields(table, header).filter(f => cells[f.column] !== original[f.column]).map(f => ({
    table, ...(level === undefined ? {} : { level }), column: f.column, header: f.header, value: cells[f.column]!,
  }));
}
