import { fieldPreview, openTextureBrowser } from "./texture-browser.ts";
import { effectiveRow, rowChanges } from "./tsv-row-view.ts";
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
  private selectedTables = new Map<number, TableName>();
  private itemTypes = new Map<number, string>();
  private pending = new Map<string, { text: string; error?: string }>();
  private levels = new Map<number, number>();
  loadError: string | null = null;
  private generation = 0;
  private donorRows: Record<string, string[]> = {};
  migrations: Record<number, number> = {};
  onChange: () => void = () => {};
  get dirty() { return this.pending.size > 0 || Object.keys(this.edits).length > 0 || Object.keys(this.migrations).length > 0; }
  async open(path: string) {
    const generation = ++this.generation;
    this.path = path; this.loadError = null; this.selectedTables.clear(); this.itemTypes.clear(); this.pending.clear(); this.levels.clear(); this.context = null; this.edits = {}; this.migrations = {}; this.donorRows = {};
    if (!familyForPath(path)) return;
    let response: Response, body;
    try {
      response = await fetch(`/api/sync-context?path=${encodeURIComponent(path)}`);
      body = await response.json();
    } catch (error) {
      if (generation === this.generation) this.loadError = String(error);
      throw error;
    }
    if (generation !== this.generation) return;
    if (!response.ok) { this.loadError = body.error ?? "Could not load client data"; throw new Error(this.loadError); }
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
  request(content: string, version: string, dryRun: boolean, original = content): SyncRequest {
    if (!this.context) throw new Error("Client data is unavailable. Reload the file to retry.");
    if ([...this.pending.values()].some(p => p.error)) throw new Error("Fix or discard invalid TSV row text before saving.");
    const extras = structuredClone(this.edits);
    if (familyForPath(this.path) === "items") {
      const before = records(original, "items"), after = records(content, "items");
      for (const [id, el] of after) {
        const group = itemGroup(getAttr(el, "type"));
        const old = before.get(id);
        const changed = !old || original.slice(old.start, old.end) !== content.slice(el.start, el.end);
        if (group && (changed || extras[id])) {
          extras[id] ??= structuredClone(this.context.extras[id] ?? { id, cells: [] });
          extras[id]!.group = group;
        }
      }
    }
    return { path: this.path, content, version, versions: this.context.versions,
      extraVersions: this.context.extraVersions, extras, migrations: this.migrations, dryRun };
  }
  prepareRemoval(el: XmlElement): boolean {
    if (familyForPath(this.path) !== "items" || !this.context) return true;
    const id = Number(getAttr(el, "id"));
    const groups = (["weapongrp", "armorgrp", "etcitemgrp"] as TableName[])
      .filter(t => this.context?.rows[t]?.[String(id)]);
    if (groups.length < 2) return true;
    const selected = itemGroup(getAttr(el, "type"));
    if (selected && groups.includes(selected)) {
      this.edit(id).group = selected;
      this.changed();
      return true;
    }
    const answer = window.prompt(`This ID occurs in multiple groups. Enter the group to remove: ${groups.join(", ")}`);
    if (!answer || !groups.includes(answer as TableName)) return false;
    this.edit(id).group = answer as TableName;
    this.changed();
    return true;
  }
  render(container: HTMLElement, el: XmlElement, content: string, original = content, mode: "form" | "code" = "form") {
    const section = document.createElement("section");
    section.className = "client-data";
    const title = document.createElement("h3"); title.textContent = "Client data"; section.append(title);
    container.append(section);
    const context = this.context, family = familyForPath(this.path), id = Number(getAttr(el, "id"));
    const rawId = getAttr(el, "id") ?? "";
    if (!family) { section.append("Client data is unavailable for this XML family."); return; }
    if (!context) { section.append(this.loadError ? `Client data could not be loaded: ${this.loadError}. Reload the file to retry.` : "Loading client data…"); return; }
    try {
      if (!/^\d+$/.test(rawId) || id < 1 || !Number.isSafeInteger(id) || records(content, family).get(id)?.start !== el.start)
        throw new Error("Invalid or duplicate record ID");
    } catch (error) { section.append(`Client data unavailable: ${String(error)}`); return; }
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
          this.changed(); container.replaceChildren(); this.render(container, el, content, original, mode);
        };
        label.append(select); section.append(label);
      }
    }
    const sourceId = Number(Object.entries(this.migrations).find(([, to]) => to === id)?.[0] ?? id);
    const extra = this.edits[id] ?? context.extras[id] ?? context.extras[sourceId];
    let previous: XmlElement | undefined;
    try { previous = records(original, family).get(sourceId); } catch { /* Original XML may be unavailable. */ }
    let tables = familyTables(family);
    if (family === "items") {
      const type = getAttr(el, "type") ?? "";
      const selected = itemGroup(type);
      if (this.itemTypes.get(id) !== type) {
        this.itemTypes.set(id, type);
        if (selected) this.selectedTables.set(id, selected);
        else this.selectedTables.delete(id);
      }
      const label = document.createElement("p");
      label.textContent = selected
        ? `Client group: ${selected} · from XML type ${getAttr(el, "type")}`
        : `Unknown XML item type: ${getAttr(el, "type") ?? "(missing)"}`;
      section.append(label);
      tables = ["itemname-e", ...(selected ? [selected] : [])];
      if (!selected) section.append("Correct the XML item type to display its GRP table.");
    }
    let levels: (number | undefined)[];
    try { levels = family === "skills" ? skillLevels(el) : [undefined]; }
    catch (error) { section.append(String(error)); return; }
    let level = levels.includes(this.levels.get(id)) ? this.levels.get(id) : levels[0];
    if (family === "skills") {
      const select = document.createElement("select");
      for (const l of levels) { const o = document.createElement("option"); o.value = String(l); o.textContent = `Level ${l}`; select.append(o); }
      select.value = String(level);
      select.onchange = () => { level = Number(select.value); this.levels.set(id, level); drawTables(); };
      section.append(select);
    }
    let selectedTable = this.selectedTables.get(id);
    if (!selectedTable || !tables.includes(selectedTable)) selectedTable = tables[0];
    const tableLabel = document.createElement("label"); tableLabel.textContent = "Table ";
    const tableSelect = document.createElement("select");
    for (const table of tables) {
      const option = document.createElement("option"); option.value = table; option.textContent = table; tableSelect.append(option);
    }
    tableSelect.value = selectedTable ?? "";
    tableSelect.onchange = () => {
      selectedTable = tableSelect.value as TableName;
      this.selectedTables.set(id, selectedTable);
      drawTables();
    };
    tableLabel.append(tableSelect); section.append(tableLabel);
    const body = document.createElement("div"); section.append(body);
    const drawTables = () => {
      body.replaceChildren();
      for (const table of tables.filter(t => t === selectedTable)) {
        const header = context.headers[table] ?? [];
        const key = level === undefined ? String(sourceId) : `${sourceId}:${level}`;
        const row = context.rows[table]?.[key];
        const block = document.createElement("details"); block.open = true;
        const summary = document.createElement("summary"); summary.textContent = table + (row ? "" : " · Missing row");
        block.append(summary); body.append(block);
        const viewKey = `${id}:${table}:${level ?? ""}`;
        if (!row?.length) {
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
            const donorKey = input.value, generation = this.generation;
            delete this.donorRows[`${table}:${id}`];
            if (!e.donors[table]) { drawTables(); return; }
            void fetch(`/api/sync-row?table=${table}&key=${encodeURIComponent(donorKey)}`).then(r => r.json()).then(data => {
              if (generation !== this.generation || e.donors?.[table]?.join(":") !== donorKey) return;
              if (data.cells) this.donorRows[`${table}:${id}`] = data.cells;
              drawTables();
            }).catch(() => {
              if (generation === this.generation) { drawTables(); }
            });
          };
          label.append(input, list); block.append(label);
        }
        if (mode === "code") {
          const base = row?.length ? row : this.donorRows[`${table}:${id}`];
          if (!base?.length) { block.append("Choose a donor in Form or enter a donor key above to edit this row."); continue; }
          try {
            const current = this.edits[id] ?? context.extras[id] ?? context.extras[sourceId];
            const effective = effectiveRow(table, header, base, level === undefined ? [id] : [id, level], el, current?.cells ?? [], level, row?.length ? previous : undefined);
            let applied = [...effective];
            const input = document.createElement("textarea");
            input.className = "tsv-row-editor"; input.setAttribute("aria-label", `${table} TSV row`);
            input.wrap = "off"; input.value = this.pending.get(viewKey)?.text ?? effective.join("\t");
            const status = document.createElement("p"); status.setAttribute("role", "status");
            const validate = () => {
              try { rowChanges(table, header, effective, input.value, level); status.textContent = "Key columns are fixed. Separate cells with tabs."; }
              catch (error) { status.textContent = String(error); }
            };
            validate();
            input.oninput = () => {
              try {
                const changes = rowChanges(table, header, applied, input.value, level);
                for (const c of changes) this.setCell(id, table, level, c.column, c.header, c.value);
                applied = input.value.replace(/\r?\n$/, "").split("\t");
                this.pending.delete(viewKey);
                this.changed();
                status.textContent = "Row changes applied to the client draft.";
              } catch (error) {
                this.pending.set(viewKey, { text: input.value, error: String(error) });
                this.changed();
                status.textContent = String(error);
                discard.hidden = false;
              }
            };
            const discard = document.createElement("button"); discard.type = "button"; discard.textContent = "Discard invalid text";
            discard.hidden = !this.pending.has(viewKey);
            discard.onclick = () => { this.pending.delete(viewKey); this.changed(); drawTables(); };
            const heading = document.createElement("pre"); heading.className = "tsv-row-header"; heading.textContent = header.join("\t");
            block.append(heading, input, status, discard);
          } catch (error) { block.append(String(error)); }
          continue;
        }
        const advanced = document.createElement("details");
        const advTitle = document.createElement("summary"); advTitle.textContent = "Other columns · preserved by position";
        advanced.append(advTitle);
        for (const field of fields(table, header)) {
          const currentExtra = this.edits[id] ?? context.extras[id] ?? context.extras[sourceId];
          const override = currentExtra?.cells.find(c => c.table === table && c.level === level && c.column === field.column);
          const label = document.createElement("div"); label.className = "client-field";
          const caption = document.createElement("span");
          caption.textContent = `${field.header || "(empty header)"} [${field.column}] · ${override ? "Override" : field.source === "xml" ? "XML" : "Client only"}`;
          const input = document.createElement("input");
          input.setAttribute("aria-label", field.header + " [" + field.column + "]");
          let derived: string | undefined;
          try { derived = field.xml ? xmlValue(el, field.xml, level) : undefined; }
          catch (error) { caption.textContent += ` · ${String(error)}`; }
          if (previous && row?.length && field.xml) {
            try { if (derived === xmlValue(previous, field.xml, level)) derived = undefined; } catch { /* Show current value. */ }
          }
          input.value = override?.value ?? derived
            ?? (row?.length ? row[field.column] : undefined) ?? this.donorRows[`${table}:${id}`]?.[field.column] ?? "";
          input.disabled = (field.source === "xml" && !override) || (!row?.length && !this.donorRows[`${table}:${id}`]);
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
