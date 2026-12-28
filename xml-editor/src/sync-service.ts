import { createHash } from "node:crypto";
import { join } from "node:path";
import { TsvTable, keyString } from "./tsv.ts";
import { fields, xmlValue } from "./registry.ts";
import { parseExtra, serializeExtra } from "./extras.ts";
import { readOptional, writeTransaction } from "./transaction.ts";
import { familyForPath, familyTables, itemGroup, records, skillLevels, TABLES,
  type Change, type Extra, type Family, type SyncContext, type SyncRequest, type TableName } from "./sync-model.ts";
import { getAttr, type XmlElement } from "./xml-cst.ts";

const hash = (b: Buffer | null) => b === null ? "" : createHash("sha256").update(b).digest("hex");
type Roots = { system: string; extras: string; journal: string };
const extraPath = (r: Roots, f: Family, id: number) => join(r.extras, f, `${id}.xml`);
const tablePath = (r: Roots, t: TableName) => join(r.system, `${t}.tsv`);
async function loadTables(roots: Roots, family: Family) {
  const tables = new Map<TableName, TsvTable>(), versions: Record<string, string> = {};
  for (const name of familyTables(family)) {
    const bytes = await readOptional(tablePath(roots, name));
    if (!bytes) throw new Error(`Missing table ${name}`);
    tables.set(name, new TsvTable(bytes, TABLES[name].keys, TABLES[name].headers));
    versions[name] = hash(bytes);
  }
  return { tables, versions };
}
export async function syncContext(roots: Roots, path: string, xml: string): Promise<SyncContext> {
  const family = familyForPath(path);
  if (!family) throw new Error("Unsupported XML family");
  const recs = records(xml, family);
  const { tables, versions } = await loadTables(roots, family);
  const result: SyncContext = { versions, extras: {}, extraVersions: {}, headers: {}, rows: {} };
  for (const [name, table] of tables) {
    result.headers[name] = table.header;
    const rows: Record<string, string[]> = {};
    for (const [key, row] of table.index()) {
      const id = Number(key.split(":")[0]);
      // Include donor keys for all rows, with full cells only for records in this document.
      rows[key] = recs.has(id) ? row.cells : [];
    }
    result.rows[name] = rows;
  }
  await Promise.all([...recs.keys()].map(async id => {
    const bytes = await readOptional(extraPath(roots, family, id));
    result.extraVersions[id] = hash(bytes);
    if (bytes) result.extras[id] = parseExtra(bytes.toString("utf8"), id);
  }));
  return result;
}
function groupFor(el: XmlElement, extra: Extra | undefined, present: TableName[]): TableName {
  const proposed = itemGroup(getAttr(el, "type"));
  if (extra?.group) {
    if (!["weapongrp", "armorgrp", "etcitemgrp"].includes(extra.group)) throw new Error("Invalid item group");
    return extra.group;
  }
  if (present.length > 1 || (present.length === 1 && present[0] !== proposed))
    throw new Error("Ambiguous item group. Choose a client group explicitly.");
  if (!proposed) throw new Error("Unknown item type. Choose a client group.");
  return proposed;
}
function keysFor(f: Family, id: number, el: XmlElement, group?: TableName): Map<TableName, number[][]> {
  if (f === "items") return new Map([["itemname-e", [[id]]], [group!, [[id]]]]);
  if (f === "npcs") return new Map([["npcgrp", [[id]]]]);
  const keys = skillLevels(el).map(level => [id, level]);
  return new Map([["skillgrp", keys], ["skillname-e", keys]]);
}
function validateCounts(header: string[], cells: string[], previous?: string[]) {
  // Only pairs with an unambiguous indexed prefix are checked.
  for (let i = 0; i < header.length; i++) {
    const label = header[i]!;
    const pairs: Record<string, string> = { cnt_tex1: "tex1", cnt_tex2: "tex1", cnt_dtab1: "dtab1",
      cnt_snd1: "snd1", cnt_snd2: "snd2", cnt_snd3: "snd3", mt_pair_cntm: "mt_pair_m",
      mt_pair_cntt: "mt_pair_t", item_sound_cnt: "item_sound" };
    const armorPair = /^(.*)_cnt([mt])$/.exec(label);
    const prefix = pairs[label] ?? (armorPair ? `${armorPair[1]}_${armorPair[2]}` : undefined);
    if (!prefix) continue;
    const slots: number[] = [];
    for (let j = i + 1; j < header.length; j++) {
      if (header[j] === `${prefix}[${slots.length}]`) slots.push(j);
      else if (slots.length) break;
      else if (j > i + 1) break;
    }
    if (!slots.length) continue;
    if (previous && previous[i] === cells[i] && slots.every(col => previous[col] === cells[col])) continue;
    const count = Number(cells[i]);
    if (!/^\d+$/.test(cells[i] ?? "") || count > slots.length ||
        slots.some((col, n) => n < count ? !cells[col] : Boolean(cells[col])))
      throw new Error(`Invalid ${label} count or slots`);
  }
}
function validateNewRow(name: TableName, header: string[], cells: string[]) {
  const required: Partial<Record<TableName, string[]>> = {
    "itemname-e": ["name"], weapongrp: ["icon[0]", "mt_pair_m[0]"],
    armorgrp: ["icon[0]", "drop_mesh"], etcitemgrp: ["icon[0]", "drop_mesh"],
    skillgrp: ["icon_name"], "skillname-e": ["name"], npcgrp: ["class", "mesh"]
  };
  const alternatives = required[name] ?? [];
  if (alternatives.length && !alternatives.some(label => {
    const col = header.indexOf(label);
    return col >= 0 && Boolean(cells[col]?.trim());
  })) throw new Error(`Incomplete ${name} row. Supply one of ${alternatives.join(", ")}.`);
}
export async function planSync(roots: Roots, request: SyncRequest, originalXml: string,
  sharedIds: Set<number> = new Set()) {
  const family = familyForPath(request.path);
  if (!family) throw new Error("Unsupported XML family");
  const before = records(originalXml, family), after = records(request.content, family);
  const { tables, versions } = await loadTables(roots, family);
  const conflicts: string[] = [];
  const changed = new Set<number>();
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(id), b = after.get(id);
    if (!a || !b || originalXml.slice(a.start, a.end) !== request.content.slice(b.start, b.end)) changed.add(id);
  }
  for (const raw of Object.keys(request.extras)) changed.add(Number(raw));
  for (const [a, b] of Object.entries(request.migrations ?? {})) { changed.add(Number(a)); changed.add(b); }
  for (const [name, version] of Object.entries(versions))
    if (request.versions[name] !== version) conflicts.push(tablePath(roots, name as TableName));
  const writes = new Map<string, Buffer | null>(), changes: Change[] = [];
  const originals = new Map<TableName, Map<string, string[]>>();
  for (const [name, table] of tables) originals.set(name, new Map([...table.index()].map(([k, r]) => [k, [...r.cells]])));
  const migrations = request.migrations ?? {};
  const removed = new Set<number>();
  const pending: { id: number; el: XmlElement; previous?: XmlElement; previousId: number; extra: Extra;
    oldKeys: Map<TableName, number[][]>; newKeys: Map<TableName, number[][]> }[] = [];
  const existingExtra = new Map<number, Extra | undefined>();
  for (const id of changed) {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid record ID");
    const bytes = await readOptional(extraPath(roots, family, id));
    if ((request.extraVersions[id] ?? "") !== hash(bytes))
      conflicts.push(extraPath(roots, family, id));
    existingExtra.set(id, bytes ? parseExtra(bytes.toString("utf8"), id) : undefined);
  }
  if (conflicts.length) return { writes, changes, conflicts };
  for (const [from, to] of Object.entries(migrations)) {
    const id = Number(from);
    if (!before.has(id) || after.has(id) || before.has(to) || !after.has(to) || removed.has(to))
      throw new Error("Invalid ID migration");
    removed.add(id); removed.add(to);
  }
  const presentGroups = (id: number) => (["weapongrp", "armorgrp", "etcitemgrp"] as TableName[])
    .filter(t => originals.get(t)?.has(String(id)));
  const originalKeys = (id: number, el: XmlElement, extra?: Extra) => {
    const present = presentGroups(id);
    if (family === "items" && present.length > 1 && (!extra?.group || !present.includes(extra.group)))
      throw new Error(`Ambiguous client groups for ${id}`);
    const group = family === "items" ? (extra?.group && present.includes(extra.group) ? extra.group : present[0] ?? itemGroup(getAttr(el, "type"))) : undefined;
    if (family === "items" && !group) throw new Error("Unknown item group");
    return keysFor(family, id, el, group ?? undefined);
  };
  const deleteKeys = (keys: Map<TableName, number[][]>) => {
    for (const [name, list] of keys) for (const key of list) {
      if (tables.get(name)!.remove(key)) changes.push({ table: name, key, action: "delete" });
    }
  };
  for (const id of changed) {
    const el = after.get(id), prevId = Number(Object.entries(migrations).find(([, to]) => to === id)?.[0] ?? id);
    const prev = before.get(prevId);
    if (!el) {
      if (!before.has(id)) throw new Error(`Unknown record ${id}`);
      if (sharedIds.has(id)) throw new Error(`Record ${id} is shared by another XML file`);
      deleteKeys(originalKeys(id, before.get(id)!, request.extras[id] ?? existingExtra.get(id)));
      if (existingExtra.get(id)) writes.set(extraPath(roots, family, id), null);
      continue;
    }
    if (sharedIds.has(id) || sharedIds.has(prevId)) throw new Error(`Record ${id} is shared by another XML file`);
    const inherited = existingExtra.get(prevId);
    const extra = request.extras[id] ?? existingExtra.get(id) ?? (inherited ? { ...inherited, id } : { id, cells: [] });
    if (extra.id !== id || !Array.isArray(extra.cells)) throw new Error("Invalid extras");
    const previousTypeGroup = prev && itemGroup(getAttr(prev, "type"));
    const oldExtra = presentGroups(prevId).length > 1
      ? existingExtra.get(prevId) ?? (previousTypeGroup && presentGroups(prevId).includes(previousTypeGroup)
        ? { id: prevId, group: previousTypeGroup, cells: [] }
        : request.extras[prevId] ?? request.extras[id])
      : existingExtra.get(prevId);
    const oldKeys = prev ? originalKeys(prevId, prev, oldExtra) : new Map<TableName, number[][]>();
    const group = family === "items" ? groupFor(el, extra, presentGroups(prevId)) : undefined;
    const newKeys = keysFor(family, id, el, group);
    // A changed group must be explicitly selected.
    if (family === "items" && prev && getAttr(prev, "type") !== getAttr(el, "type") && !request.extras[id]?.group)
      throw new Error("Choose the destination item group for the migration");
    pending.push({ id, el, previous: prev, previousId: prevId, extra: { ...extra, ...(group ? { group } : {}) }, oldKeys, newKeys });
  }
  // Remove only keys owned by the old record that are absent from its new key set.
  for (const p of pending) {
    for (const [name, keys] of p.oldKeys) {
      const keep = new Set((p.newKeys.get(name) ?? []).map(keyString));
      deleteKeys(new Map([[name, keys.filter(k => !keep.has(keyString(k)))]]));
    }
    if (p.previousId !== p.id && existingExtra.get(p.previousId))
      writes.set(extraPath(roots, family, p.previousId), null);
  }
  for (const p of pending) {
    const savedCells = new Map<string, Extra["cells"][number]>();
    const validLevels = family === "skills" ? new Set(skillLevels(p.el)) : null;
    for (const c of p.extra.cells) {
      // Drop previously managed cells for removed levels or the previous item group.
      if (p.oldKeys.has(c.table) && (!p.newKeys.has(c.table) ||
          (validLevels && c.level !== undefined && !validLevels.has(c.level)))) continue;
      if (!p.newKeys.has(c.table) || typeof c.value !== "string" || /[\t\r\n]/.test(c.value)) throw new Error("Invalid client cell");
      const key = `${c.table}:${c.level ?? ""}:${c.column}`;
      if (savedCells.has(key)) throw new Error("Duplicate client cell");
      savedCells.set(key, c);
    }
    const persisted: Extra["cells"] = [];
    for (const [name, keys] of p.newKeys) {
      const table = tables.get(name)!;
      const registry = fields(name, table.header);
      for (const key of keys) {
        const oldKey = [p.previousId, ...key.slice(1)];
        const oldRow = p.oldKeys.has(name) && p.oldKeys.get(name)!.some(k => keyString(k) === keyString(oldKey))
          ? originals.get(name)!.get(keyString(oldKey)) : undefined;
        const target = originals.get(name)!.get(keyString(key));
        if (target && (!oldRow || keyString(oldKey) !== keyString(key))) throw new Error(`Client key collision in ${name}: ${keyString(key)}`);
        const donorKey = p.extra.donors?.[name];
        const donor = donorKey && originals.get(name)!.get(keyString(donorKey));
        const base = oldRow ?? donor;
        if (!base) throw new Error(`Select a donor for ${name} ${keyString(key)}`);
        const cells = [...base];
        table.keyColumns.forEach((col, i) => cells[col] = String(key[i]));
        const level = family === "skills" ? key[1] : undefined;
        for (const field of registry) {
          const overrideKey = `${name}:${level ?? ""}:${field.column}`;
          const override = savedCells.get(overrideKey);
          if (override && override.header !== field.header) throw new Error(`Header mismatch at ${name} column ${field.column}`);
          if (override) { cells[field.column] = override.value; savedCells.delete(overrideKey); }
          else if (field.source === "xml" && field.xml) {
            const value = xmlValue(p.el, field.xml, level);
            const previousValue = p.previous && xmlValue(p.previous, field.xml, level);
            if (value !== undefined && (!oldRow || value !== previousValue)) cells[field.column] = value;
          }
          if (field.source === "extras" || override)
            persisted.push({ table: name, ...(level === undefined ? {} : { level }), column: field.column, header: field.header, value: cells[field.column]! });
        }
        validateCounts(table.header, cells, oldRow);
        if (!oldRow) validateNewRow(name, table.header, cells);
        const action = table.upsert(key, cells);
        if (action !== "unchanged") changes.push({ table: name, key, action });
      }
    }
    if (savedCells.size) throw new Error("Client cells refer to missing levels or columns");
    const extra = { ...p.extra, cells: persisted };
    const path = extraPath(roots, family, p.id);
    const bytes = Buffer.from(serializeExtra(extra));
    const existing = await readOptional(path);
    if (!existing?.equals(bytes)) writes.set(path, bytes);
  }
  for (const [name, table] of tables) {

    const bytes = table.bytes();
    const path = tablePath(roots, name);
    if (hash(bytes) !== versions[name]) writes.set(path, bytes);
  }
  return { writes, changes, conflicts };
}
export async function commitSync(roots: Roots, writes: Map<string, Buffer | null>) {
  await writeTransaction(roots.journal, writes);
}
export async function donorRow(roots: Roots, name: TableName, key: number[]) {
  const spec = TABLES[name];
  if (!spec || key.length !== spec.keys.length || key.some(n => !Number.isSafeInteger(n) || n < 1)) throw new Error("Invalid donor key");
  const bytes = await readOptional(tablePath(roots, name));
  if (!bytes) throw new Error("Missing table");
  const table = new TsvTable(bytes, spec.keys, spec.headers);
  return table.index().get(keyString(key))?.cells ?? null;
}
