import { fieldPreview, openTextureBrowser } from "./texture-browser.ts";
import { fields, xmlValue } from "./registry.ts";
import { familyForPath, familyTables, itemGroup, skillLevels, records, type Extra, type SyncContext, type TableName, type SyncRequest } from "./sync-model.ts";
import { getAttr, type XmlElement } from "./xml-cst.ts";

const textureHeaders: Partial<Record<TableName, readonly string[]>> = {
  weapongrp: ["icon[0]"], armorgrp: ["icon[0]"], etcitemgrp: ["icon[0]"],
  skillgrp: ["icon_name"], npcgrp: ["tex1[0]"],
};

export class ClientDataDraft {
  context: SyncContext | null = null;
  edits: Record<number, Extra> = {};
  private path = "";
  private generation = 0;
  private donorRows: Record<string, string[]> = {};
  migrations: Record<number, number> = {};
  onChange: () => void = () => {};
  get dirty() { return Object.keys(this.edits).length > 0 || Object.keys(this.migrations).length > 0; }
  async open(path: string) {
    const generation = ++this.generation;
    this.path = path; this.context = null; this.edits = {}; this.migrations = {}; this.donorRows = {};
    if (!familyForPath(path)) return;
    const response = await fetch(`/api/sync-context?path=${encodeURIComponent(path)}`);
    const body = await response.json();
    if (generation !== this.generation) return;
    if (!response.ok) throw new Error(body.error);
    this.context = body;
  }
  private edit(id: number): Extra {
    if (!this.edits[id]) this.edits[id] = structuredClone(this.context?.extras[id] ?? { id, cells: [] });
    return this.edits[id]!;
  }
  private changed() { this.onChange(); }
  private setCell(id: number, table: TableName, level: number | undefined, column: number, header: string, value: string) {
    const extra = this.edit(id);
    extra.cells = extra.cells.filter(c => !(c.table === table && c.level === level && c.column === column));
    extra.cells.push({ table, ...(level === undefined ? {} : { level }), column, header, value });
    this.changed();
  }
  request(content: string, version: string, dryRun: boolean): SyncRequest {
    if (!this.context) throw new Error("Client data is unavailable. Reload the file to retry.");
    return { path: this.path, content, version, versions: this.context.versions,
      extraVersions: this.context.extraVersions, extras: this.edits, migrations: this.migrations, dryRun };
  }
  prepareRemoval(el: XmlElement): boolean {
    if (familyForPath(this.path) !== "items" || !this.context) return true;
    const id = Number(getAttr(el, "id"));
    const groups = (["weapongrp", "armorgrp", "etcitemgrp"] as TableName[])
      .filter(t => this.context?.rows[t]?.[String(id)]);
    if (groups.length < 2) return true;
    const selected = this.edits[id]?.group ?? this.context.extras[id]?.group;
    if (selected && groups.includes(selected)) return true;
    const answer = window.prompt(`This ID occurs in multiple groups. Enter the group to remove: ${groups.join(", ")}`);
    if (!answer || !groups.includes(answer as TableName)) return false;
    this.edit(id).group = answer as TableName;
    this.changed();
    return true;
  }
  render(container: HTMLElement, el: XmlElement, content: string) {
    const section = document.createElement("section");
    section.className = "client-data";
    const title = document.createElement("h3"); title.textContent = "Client data"; section.append(title);
    container.append(section);
    const context = this.context, family = familyForPath(this.path), id = Number(getAttr(el, "id"));
    if (!context || !family || !Number.isSafeInteger(id)) { section.append("Client data is loading or unavailable."); return; }
    const note = document.createElement("p");
    note.textContent = "XML fields follow the record. Client values and preserved columns are stored in the record’s extras.";
    section.append(note);
    const currentIds = records(content, family);
    if (!(id in context.extraVersions)) {
      const removed = Object.keys(context.extraVersions).map(Number).filter(old => !currentIds.has(old));
      if (removed.length) {
        const label = document.createElement("label"); label.textContent = "Migrate from removed ID ";
        const select = document.createElement("select");
        const empty = document.createElement("option"); empty.value = ""; empty.textContent = "New record"; select.append(empty);
        for (const old of removed) {
          const opt = document.createElement("option"); opt.value = String(old); opt.textContent = String(old); select.append(opt);
        }
        const previous = Object.entries(this.migrations).find(([, to]) => to === id)?.[0];
        select.value = previous ?? "";
        select.onchange = () => {
          if (previous) delete this.migrations[Number(previous)];
          if (select.value) {
            const old = Number(select.value);
            this.migrations[old] = id;
            if (context.extras[old]) this.edits[id] = { ...structuredClone(context.extras[old]!), id };
          }
          this.changed(); container.replaceChildren(); this.render(container, el, content);
        };
        label.append(select); section.append(label);
      }
    }
    const sourceId = Number(Object.entries(this.migrations).find(([, to]) => to === id)?.[0] ?? id);
    const extra = this.edits[id] ?? context.extras[id];
    let tables = familyTables(family);
    if (family === "items") {
      const groups = (["weapongrp", "armorgrp", "etcitemgrp"] as TableName[]).filter(t => context.rows[t]?.[String(sourceId)]);
      const proposed = itemGroup(getAttr(el, "type"));
      const selected = extra?.group ?? (groups.length === 1 && groups[0] === proposed ? proposed : groups.length === 0 ? proposed : null);
      const label = document.createElement("label"); label.textContent = "Client item group ";
      const select = document.createElement("select");
      for (const value of ["", "weapongrp", "armorgrp", "etcitemgrp"]) {
        const opt = document.createElement("option"); opt.value = value; opt.textContent = value || "Choose group"; select.append(opt);
      }
      select.value = selected ?? "";
      select.onchange = () => {
        const e = this.edit(id);
        if (select.value) e.group = select.value as TableName; else delete e.group;
        this.changed(); container.replaceChildren(); this.render(container, el, content);
      };
      label.append(select); section.append(label);
      if (selected) {
        const confirm = document.createElement("button"); confirm.type = "button"; confirm.textContent = "Confirm client group";
        confirm.onclick = () => { this.edit(id).group = selected; this.changed(); };
        section.append(confirm);
      }
      if (!selected) section.append(" Choose a group to resolve the client rows.");
      tables = ["itemname-e", ...(selected ? [selected] : [])];
    }
    let levels: (number | undefined)[];
    try { levels = family === "skills" ? skillLevels(el) : [undefined]; }
    catch (error) { section.append(String(error)); return; }
    let level = levels[0];
    if (family === "skills") {
      const select = document.createElement("select");
      for (const l of levels) { const o = document.createElement("option"); o.value = String(l); o.textContent = `Level ${l}`; select.append(o); }
      select.onchange = () => { level = Number(select.value); drawTables(); };
      section.append(select);
    }
    const body = document.createElement("div"); section.append(body);
    const drawTables = () => {
      body.replaceChildren();
      for (const table of tables) {
        const header = context.headers[table] ?? [];
        const key = level === undefined ? String(sourceId) : `${sourceId}:${level}`;
        const row = context.rows[table]?.[key];
        const block = document.createElement("details"); block.open = true;
        const summary = document.createElement("summary"); summary.textContent = table + (row ? "" : " · Missing row");
        block.append(summary); body.append(block);
        if (!row) {
          const label = document.createElement("label"); label.textContent = "Donor key ";
          const input = document.createElement("input"); input.placeholder = family === "skills" ? "ID:level" : "ID";
          input.value = extra?.donors?.[table]?.join(":") ?? "";
          const list = document.createElement("datalist"); list.id = `donors-${table}`;
          for (const k of Object.keys(context.rows[table] ?? {}).slice(0, 500)) {
            const opt = document.createElement("option"); opt.value = k; list.append(opt);
          }
          input.setAttribute("list", list.id);
          input.onchange = () => {
            const e = this.edit(id); e.donors ??= {};
            const k = input.value.split(":").map(Number);
            if (k.every(n => Number.isSafeInteger(n) && n > 0)) e.donors[table] = k;
            else delete e.donors[table];
            this.changed();
            void fetch(`/api/sync-row?table=${table}&key=${encodeURIComponent(input.value)}`).then(r => r.json()).then(data => {
              if (data.cells) { this.donorRows[`${table}:${id}`] = data.cells; drawTables(); }
            });
          };
          label.append(input, list); block.append(label);
        }
        const advanced = document.createElement("details");
        const advTitle = document.createElement("summary"); advTitle.textContent = "Other columns · preserved by position";
        advanced.append(advTitle);
        for (const field of fields(table, header)) {
          const currentExtra = this.edits[id] ?? context.extras[id];
          const override = currentExtra?.cells.find(c => c.table === table && c.level === level && c.column === field.column);
          const label = document.createElement("div"); label.className = "client-field";
          const caption = document.createElement("span");
          caption.textContent = `${field.header || "(empty header)"} [${field.column}] · ${field.source === "xml" ? "XML" : "Extras"}`;
          const input = document.createElement("input");
          input.setAttribute("aria-label", field.header + " [" + field.column + "]");
          input.value = override?.value ?? (field.source === "xml" && field.xml ? xmlValue(el, field.xml, level) : undefined)
            ?? row?.[field.column] ?? this.donorRows[`${table}:${id}`]?.[field.column] ?? "";
          input.disabled = (field.source === "xml" && !override) || (!row && !this.donorRows[`${table}:${id}`]);
          if (field.source === "xml") {
            const toggle = document.createElement("input"); toggle.type = "checkbox"; toggle.checked = Boolean(override);
            const optLabel = document.createElement("label"); optLabel.textContent = "Override XML value "; optLabel.append(toggle);
            toggle.onchange = () => {
              if (toggle.checked) this.setCell(id, table, level, field.column, field.header, input.value);
              else {
                const e = this.edit(id); e.cells = e.cells.filter(c => !(c.table === table && c.level === level && c.column === field.column));
                this.changed();
              }
              drawTables();
            };
            block.append(optLabel);
          }
          const activeLevel = level;
          const isTexture = textureHeaders[table]?.includes(field.header) ?? false;
          const preview = document.createElement("span");
          if (isTexture) {
            label.classList.add("texture-client-field");
            preview.className = "texture-field-preview";
            fieldPreview(preview, input.value);
          }
          input.onchange = () => {
            this.setCell(id, table, activeLevel, field.column, field.header, input.value);
            if (isTexture) fieldPreview(preview, input.value);
          };
          label.append(caption, input);
          if (isTexture) {
            const browse = document.createElement("button"); browse.type = "button"; browse.textContent = "Browse textures";
            browse.disabled = input.disabled;
            browse.onclick = () => openTextureBrowser(input.value, reference => {
              input.value = reference;
              this.setCell(id, table, activeLevel, field.column, field.header, reference);
              fieldPreview(preview, reference);
            });
            label.append(preview, browse);
          }
          if (field.source === "xml" || /^(name|description|desc|desc_add\d|icon\[0\]|class|mesh|weight|icon_name|tex1\[0\])$/.test(field.header)) block.append(label);
          else advanced.append(label);
        }
        block.append(advanced);
      }
    };
    drawTables();
  }
}
