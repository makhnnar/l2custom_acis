import { nextDetailSide, type DetailSide } from "./detail-tabs.ts";
import { escapeHtml } from "../dom.ts";
import type { ReferenceIndex, ReferenceKind } from "../types.ts";
import { escapeXmlAttr, type XmlElement } from "../xml-cst.ts";
import {
  addItemStat,
  addMultisellNpc,
  addNpcSkill,
  addRecordToParent,
  detectFormFamily,
  findChildElements,
  getAttr,
  getElementText,
  getForStatEntries,
  getMultisellSummary,
  getSetEntries,
  getUnknownAttributes,
  getUnknownChildTags,
  ITEM_CORE_FIELDS,
  NPC_AI_FIELDS,
  NPC_CORE_FIELDS,
  removeRecord,
  updateRecordAttribute,
  type FormFieldDef,
  type RecordFormDescriptor,
} from "./families.ts";
import {
  addChildToSkillNode,
  addSkillEnchantEntry,
  addSkillSectionChild,
  addSkillSet,
  addSkillTable,
  canSafelyEditSkillNode,
  getSkillEnchantEntries,
  getSkillTables,
  isWhitespaceArraySet,
  removeSkillElement,
  serializeWhitespaceArray,
  SKILL_CORE_FIELDS,
  SKILL_KNOWN_DIRECT_TAGS,
  SKILL_NODE_FAMILIES,
  tokenizeWhitespaceArray,
  updateSkillNodeAttr,
  updateSkillTableText,
} from "./skills.ts";

export type FormViewCallbacks = {
  getPath: () => string | null;
  getContent: () => string;
  getIndex: () => ReferenceIndex;
  onApplyEdit: (nextContent: string) => void;
  onSwitchToCode: () => void;
  renderClientData?: (container: HTMLElement, el: XmlElement, mode: "form" | "code") => void;
  renderXmlCode: (container: HTMLElement) => void;
  onRecordPresentation: (mode: "form" | "code") => void;
  prepareRemoval?: (el: XmlElement) => boolean;
};

export class FormViewController {
  private selectedRecordIndex = 0;
  private detailSide: DetailSide = "server";
  private sideModes = { server: "form", client: "form" } as Record<DetailSide, "form" | "code">;
  private recordFilter = "";
  private activeDatalistCounter = 0;
  private collapsedCollections = new Set<string>();

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: FormViewCallbacks,
  ) {}

  resetSelection(): void {
    this.selectedRecordIndex = 0;
    this.detailSide = "server";
    this.sideModes = { server: "form", client: "form" };
    this.recordFilter = "";
    this.collapsedCollections.clear();
  }

  render(): void {
    const path = this.callbacks.getPath();
    if (!path) {
      this.container.innerHTML = "";
      return;
    }

    this.callbacks.onRecordPresentation("form");
    const content = this.callbacks.getContent();
    const detection = detectFormFamily(path, content);

    if (!detection.supported) {
      this.renderFallback(detection.reason, detection.error ?? detection.detail);
      return;
    }

    const isInferred =
      detection.family !== "multisell" &&
      detection.family !== "items" &&
      detection.family !== "npcs" &&
      detection.family !== "skills" &&
      detection.descriptor.source === "inferred";

    this.container.innerHTML = "";
    const shell = document.createElement("div");
    shell.className = "form-shell";

    const header = document.createElement("div");
    header.className = "form-header";
    header.innerHTML = `
      <div>
        <span class="eyebrow">${isInferred ? "INFERRED RECORDS" : "RECORD WORKSPACE"} · ${escapeHtml(detection.label.toUpperCase())}</span>
        <p class="form-subtitle">${
          isInferred
            ? "Types are inferred from observed values; field semantics are unverified. Unknown attributes and sections are preserved."
            : "Edits update the shared draft directly while preserving comments and formatting."
        }</p>
      </div>

    `;
    shell.append(header);

    const body = document.createElement("div");
    body.className = "form-body";

    switch (detection.family) {
      case "multisell":
        this.renderMultisell(body, detection.root, content);
        break;
      case "items":
        this.renderItems(body, detection.root, content);
        break;
      case "npcs":
        this.renderNpcs(body, detection.root, content);
        break;
      case "skills":
        this.renderSkills(body, detection.root, content);
        break;
      default:
        this.renderDescriptorForm(body, detection.descriptor, detection.root, content);
        break;
    }

    shell.append(body);
    this.container.append(shell);
  }

  showServerCode(): void {
    this.detailSide = "server";
    this.sideModes.server = "code";
    this.render();
  }

  private renderFallback(reason: "malformed" | "unsupported", detail?: string): void {
    const shell = document.createElement("div");
    shell.className = "form-fallback";
    const card = document.createElement("div");
    card.className = "form-fallback-card";
    card.innerHTML = `<span class="eyebrow">XML DOCUMENT</span>
      <h3>${reason === "malformed" ? "Fix XML syntax to use record forms" : "Record forms unavailable"}</h3>
      <p>Record-level client controls are unavailable until this document can be represented safely.</p>
      ${detail ? `<pre class="form-error-detail">${escapeHtml(detail)}</pre>` : ""}`;
    const retry = document.createElement("button");
    retry.type = "button"; retry.className = "button button-quiet"; retry.textContent = "Return to record view";
    retry.onclick = () => { this.detailSide = "server"; this.sideModes.server = "form"; this.render(); };
    card.append(retry);
    shell.append(card);
    this.container.replaceChildren(shell);
    this.callbacks.renderXmlCode(shell);
  }

  private lookupName(kind: ReferenceKind, id: string | undefined): string | null {
    if (!id || id === "0") return null;
    const found = this.callbacks.getIndex().definitions[kind].find((entry) => entry.id === id);
    return found ? found.name : null;
  }

  private createFieldControl(
    field: FormFieldDef,
    currentValue: string,
    onCommit: (nextValue: string) => void,
  ): HTMLElement {
    const row = document.createElement("label");
    row.className = "form-field";

    const labelRow = document.createElement("span");
    labelRow.className = "form-field-label";
    labelRow.textContent = field.label;

    if (field.refKind && currentValue) {
      const refName = this.lookupName(field.refKind, currentValue);
      if (refName) {
        const badge = document.createElement("span");
        badge.className = "form-ref-badge";
        badge.textContent = refName;
        labelRow.append(badge);
      }
    } else if (field.unknownSemantics) {
      const badge = document.createElement("span");
      badge.className = "form-unknown-badge";
      badge.textContent = "unverified";
      badge.title = "Inferred from observed values; attribute semantics are unknown.";
      labelRow.append(badge);
    }
    row.append(labelRow);

    if (field.type === "boolean") {
      row.classList.add("form-field-checkbox");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = currentValue.toLowerCase() === "true";
      input.addEventListener("change", () => onCommit(input.checked ? "true" : "false"));
      row.append(input);
      return row;
    }

    const input = document.createElement("input");
    input.className = "form-input";
    input.type = field.type === "number" ? "number" : "text";
    if (field.type === "number") input.step = "any";
    input.value = currentValue;
    if (field.optional) input.placeholder = "(optional)";

    if (field.type === "enum" && field.options?.length) {
      const listId = `form-list-${++this.activeDatalistCounter}`;
      input.setAttribute("list", listId);
      const datalist = document.createElement("datalist");
      datalist.id = listId;
      for (const opt of field.options) {
        const option = document.createElement("option");
        option.value = opt;
        datalist.append(option);
      }
      row.append(input, datalist);
    } else {
      row.append(input);
    }

    input.addEventListener("change", () => onCommit(input.value));
    return row;
  }

  private renderMasterDetail(
    body: HTMLElement,
    items: Array<{ title: string; subtitle?: string; rawText: string }>,
    addLabel: string,
    onAdd: () => void,
    renderDetail: (detailPane: HTMLElement, index: number) => void,
    clientRecords?: XmlElement[],
  ): void {
    const master = document.createElement("div");
    master.className = "form-master";

    const masterTop = document.createElement("div");
    masterTop.className = "form-master-top";

    const search = document.createElement("input");
    search.type = "search";
    search.className = "form-search";
    search.placeholder = "Filter records…";
    search.value = this.recordFilter;

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "button button-quiet form-add-btn";
    addBtn.textContent = `+ ${addLabel}`;
    addBtn.addEventListener("click", onAdd);

    masterTop.append(search, addBtn);
    master.append(masterTop);

    const list = document.createElement("div");
    list.className = "form-record-list";
    master.append(list);

    const detail = document.createElement("div");
    detail.className = "form-detail";

    const renderListAndDetail = () => {
      const needle = this.recordFilter.trim().toLowerCase();
      const filtered = items
        .map((item, idx) => ({ ...item, idx }))
        .filter(
          (item) =>
            !needle ||
            item.title.toLowerCase().includes(needle) ||
            (item.subtitle?.toLowerCase().includes(needle) ?? false) ||
            item.rawText.toLowerCase().includes(needle),
        );

      if (items.length === 0) {
        this.selectedRecordIndex = 0;
      } else if (this.selectedRecordIndex >= items.length) {
        this.selectedRecordIndex = items.length - 1;
      }

      list.innerHTML = "";
      if (filtered.length === 0) {
        list.innerHTML = `<p class="empty-copy">${items.length ? "No matching records." : "No records yet. Click + to add one."}</p>`;
      } else {
        for (const item of filtered) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `form-record-row${item.idx === this.selectedRecordIndex ? " active" : ""}`;
          btn.innerHTML = `
            <span class="form-record-title">${escapeHtml(item.title)}</span>
            ${item.subtitle ? `<span class="form-record-sub">${escapeHtml(item.subtitle)}</span>` : ""}
          `;
          btn.addEventListener("click", () => {
            this.selectedRecordIndex = item.idx;
            if (this.detailSide === "server" && this.sideModes.server === "code") this.render();
            else renderListAndDetail();
          });
          list.append(btn);
        }
      }

      detail.innerHTML = "";
      if (items.length > 0 && this.selectedRecordIndex < items.length) {
        const idx = this.selectedRecordIndex;
        const tabs = document.createElement("div");
        tabs.className = "detail-tabs";
        tabs.setAttribute("role", "tablist");
        tabs.setAttribute("aria-label", "Record detail");
        const panels = ["server", "client"].map(side => {
          const panel = document.createElement("div");
          panel.id = `record-panel-${side}`;
          panel.className = "detail-panel";
          panel.setAttribute("role", "tabpanel");
          panel.setAttribute("aria-labelledby", `record-tab-${side}`);
          panel.tabIndex = 0;
          return panel;
        });
        const buttons = (["server", "client"] as const).map(side => {
          const button = document.createElement("button");
          button.type = "button";
          button.id = `record-tab-${side}`;
          button.setAttribute("role", "tab");
          button.setAttribute("aria-controls", `record-panel-${side}`);
          button.textContent = side === "server" ? "Server Side" : "Client Side";
          return button;
        });
        const drawPanel = () => {
          const side = this.detailSide;
          this.callbacks.onRecordPresentation(side === "server" ? this.sideModes.server : "form");
          panels.forEach(p => p.replaceChildren());
          const panel = panels[side === "server" ? 0 : 1]!;
          panel.replaceChildren();
          const modes = document.createElement("div");
          modes.className = "client-mode-switch";
          modes.setAttribute("role", "tablist");
          modes.setAttribute("aria-label", `${side === "server" ? "Server" : "Client"} Side presentation`);
          const content = document.createElement("div");
          content.className = "record-presentation";
          content.id = `record-${side}-presentation`;
          content.setAttribute("role", "tabpanel");
          content.setAttribute("aria-labelledby", `record-${side}-${this.sideModes[side]}`);
          const modeButtons = (["form", "code"] as const).map(mode => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = mode === "form" ? "Form" : "Code";
            button.id = `record-${side}-${mode}`;
            button.setAttribute("aria-controls", content.id);
            button.setAttribute("role", "tab");
            button.setAttribute("aria-selected", String(this.sideModes[side] === mode));
            button.tabIndex = this.sideModes[side] === mode ? 0 : -1;
            button.onclick = () => { this.sideModes[side] = mode; this.render(); };
            button.onkeydown = event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              this.sideModes[side] = event.key === "Home" ? "form" : event.key === "End" ? "code" : mode === "form" ? "code" : "form";
              this.render();
              this.container.querySelector<HTMLButtonElement>('.record-presentation-tabs [aria-selected="true"]')?.focus();
            };
            return button;
          });
          modes.classList.add("record-presentation-tabs");
          modes.append(...modeButtons);
          panel.append(modes, content);
          if (side === "server") {
            if (this.sideModes.server === "code") this.callbacks.renderXmlCode(content);
            else renderDetail(content, idx);
          } else {
            const record = clientRecords?.[idx];
            if (record && this.callbacks.renderClientData)
              this.callbacks.renderClientData(content, record, this.sideModes.client);
            else content.textContent = "Client data is unavailable for this XML family.";
          }
        };
        const activate = (side: DetailSide, focus = false) => {
          // Reparse the current XML when returning from its document editor.
          if (this.detailSide === "server" && this.sideModes.server === "code" && side !== "server") {
            this.detailSide = side;
            this.render();
            if (focus) this.container.querySelector<HTMLButtonElement>(`#record-tab-${side}`)?.focus();
            return;
          }
          this.detailSide = side;
          buttons.forEach((button, i) => {
            const active = i === (side === "server" ? 0 : 1);
            button.classList.toggle("active", active);
            button.setAttribute("aria-selected", String(active));
            button.tabIndex = active ? 0 : -1;
            panels[i]!.hidden = !active;
          });
          drawPanel();
          if (focus) buttons[side === "server" ? 0 : 1]!.focus();
        };
        buttons.forEach((button, i) => {
          button.onclick = () => activate(i === 0 ? "server" : "client");
          button.onkeydown = event => {
            const next = nextDetailSide(i === 0 ? "server" : "client", event.key);
            if (!next) return;
            event.preventDefault();
            activate(next, true);
          };
        });
        tabs.append(...buttons);
        detail.append(tabs, ...panels);
        activate(this.detailSide);
      } else {
        detail.innerHTML = `<div class="form-empty-detail">Select or add a record to edit its fields.</div>`;
      }
    };

    search.addEventListener("input", () => {
      this.recordFilter = search.value;
      renderListAndDetail();
    });

    renderListAndDetail();
    body.append(master, detail);
  }

  private describeRecordTitle(
    record: XmlElement,
    descriptor: RecordFormDescriptor,
    idx: number,
  ): { title: string; subtitle?: string } {
    const titleField = descriptor.fields.find((f) => f.attr === descriptor.titleAttr);
    const rawTitle = descriptor.titleAttr ? getAttr(record, descriptor.titleAttr) : undefined;
    let title = rawTitle || `${descriptor.recordTag} #${idx + 1}`;

    if (rawTitle && titleField?.refKind) {
      const refName = this.lookupName(titleField.refKind, rawTitle);
      title = refName ? `${refName} (#${rawTitle})` : `#${rawTitle}`;
    } else if (descriptor.id === "buyLists" && rawTitle) {
      title = `Buy List #${rawTitle}`;
    }

    let subtitle: string | undefined;
    if (descriptor.collections.length > 0) {
      const parts = descriptor.collections.map((col) => {
        const count = findChildElements(record, col.tag).length;
        return `${count} ${count === 1 ? col.singularLabel : col.label.toLowerCase()}`;
      });
      if (descriptor.subtitleAttr) {
        const subVal = getAttr(record, descriptor.subtitleAttr);
        const subField = descriptor.fields.find((f) => f.attr === descriptor.subtitleAttr);
        const subRef = subVal && subField?.refKind ? this.lookupName(subField.refKind, subVal) : null;
        if (subVal) {
          parts.unshift(subRef ? `${subRef} (#${subVal})` : `${descriptor.subtitleAttr}: ${subVal}`);
        }
      }
      subtitle = parts.join(" · ");
    } else if (descriptor.subtitleAttr) {
      const subVal = getAttr(record, descriptor.subtitleAttr);
      const subField = descriptor.fields.find((f) => f.attr === descriptor.subtitleAttr);
      const subRef = subVal && subField?.refKind ? this.lookupName(subField.refKind, subVal) : null;
      if (subVal) {
        subtitle = subRef
          ? `${subRef} (#${subVal})`
          : `${descriptor.subtitleAttr === "level" ? "Level" : descriptor.subtitleAttr} ${subVal}`;
      }
    }

    return { title, subtitle };
  }

  private renderDescriptorForm(
    body: HTMLElement,
    descriptor: RecordFormDescriptor,
    root: XmlElement,
    content: string,
  ): void {
    const records = findChildElements(root, descriptor.recordTag);
    const knownRecordAttrs = new Set(descriptor.fields.map((f) => f.attr));
    const knownChildTags = new Set(descriptor.collections.map((c) => c.tag));

    const items = records.map((el, idx) => {
      const { title, subtitle } = this.describeRecordTitle(el, descriptor, idx);
      const attrText = el.attrs.map((a) => a.value).join(" ");
      const childText = findChildElements(el)
        .flatMap((c) => c.attrs.map((a) => a.value))
        .join(" ");
      return {
        title,
        subtitle,
        rawText: `${title} ${subtitle ?? ""} ${attrText} ${childText}`,
      };
    });

    this.renderMasterDetail(
      body,
      items,
      descriptor.addLabel,
      () => {
        this.selectedRecordIndex = records.length;
        this.callbacks.onApplyEdit(addRecordToParent(content, root, descriptor.defaultRecordXml));
      },
      (detail, idx) => {
        const record = records[idx]!;
        const titleBar = document.createElement("div");
        titleBar.className = "form-detail-header";
        titleBar.innerHTML = `<h3>${escapeHtml(items[idx]!.title)}</h3>`;
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "button form-danger-btn";
        removeBtn.textContent = "Remove record";
        removeBtn.addEventListener("click", () => {
          this.selectedRecordIndex = Math.max(0, idx - 1);
          this.callbacks.onApplyEdit(removeRecord(content, record));
        });
        titleBar.append(removeBtn);
        detail.append(titleBar);

        if (descriptor.fields.length > 0) {
          const grid = document.createElement("div");
          grid.className = "form-grid";
          for (const field of descriptor.fields) {
            grid.append(
              this.createFieldControl(field, getAttr(record, field.attr) ?? "", (val) => {
                this.callbacks.onApplyEdit(
                  updateRecordAttribute(content, record, field.attr, val, field.optional),
                );
              }),
            );
          }
          detail.append(grid);
        }

        const unknownRecordAttrs = getUnknownAttributes(record, knownRecordAttrs);
        if (unknownRecordAttrs.length > 0) {
          this.renderPreservedAttrsNotice(detail, unknownRecordAttrs);
        }

        for (const col of descriptor.collections) {
          const children = findChildElements(record, col.tag);
          const knownColAttrs = new Set(col.fields.map((f) => f.attr));
          const colKey = `${descriptor.id}:${col.tag}`;

          const detailsEl = document.createElement("details");
          detailsEl.className = "form-collapsible";
          detailsEl.open = !this.collapsedCollections.has(colKey);
          detailsEl.addEventListener("toggle", () => {
            if (detailsEl.open) {
              this.collapsedCollections.delete(colKey);
            } else {
              this.collapsedCollections.add(colKey);
            }
          });

          const summary = document.createElement("summary");
          summary.className = "form-collapsible-summary";
          const summaryTitle = document.createElement("span");
          summaryTitle.className = "form-collapsible-title";
          summaryTitle.textContent = `${col.label} (${children.length})`;

          const addChildBtn = document.createElement("button");
          addChildBtn.type = "button";
          addChildBtn.className = "button button-quiet";
          addChildBtn.textContent = `+ Add ${col.singularLabel}`;
          addChildBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.collapsedCollections.delete(colKey);
            this.callbacks.onApplyEdit(addRecordToParent(content, record, col.defaultXml));
          });

          summary.append(summaryTitle, addChildBtn);
          detailsEl.append(summary);

          const colBody = document.createElement("div");
          colBody.className = "form-collapsible-body";

          if (children.length === 0) {
            const empty = document.createElement("p");
            empty.className = "empty-copy";
            empty.textContent = `No ${col.label.toLowerCase()} defined.`;
            colBody.append(empty);
          } else {
            for (let cIdx = 0; cIdx < children.length; cIdx++) {
              const child = children[cIdx]!;
              const card = document.createElement("div");
              card.className = "form-subcard";

              const titleField = col.fields.find((f) => f.attr === col.titleAttr);
              const rawChildTitle = col.titleAttr ? getAttr(child, col.titleAttr) : undefined;
              let childTitle = rawChildTitle || `${col.singularLabel} #${cIdx + 1}`;
              if (rawChildTitle && titleField?.refKind) {
                const refName = this.lookupName(titleField.refKind, rawChildTitle);
                childTitle = refName ? `${refName} (#${rawChildTitle})` : `#${rawChildTitle}`;
              }

              const cardTop = document.createElement("div");
              cardTop.className = "form-subcard-top";
              cardTop.innerHTML = `<strong>${escapeHtml(childTitle)}</strong>`;
              const delBtn = document.createElement("button");
              delBtn.type = "button";
              delBtn.className = "button form-danger-btn small";
              delBtn.textContent = "Remove";
              delBtn.addEventListener("click", () => {
                this.callbacks.onApplyEdit(removeRecord(content, child));
              });
              cardTop.append(delBtn);
              card.append(cardTop);

              const childGrid = document.createElement("div");
              childGrid.className = "form-grid";
              for (const field of col.fields) {
                childGrid.append(
                  this.createFieldControl(field, getAttr(child, field.attr) ?? "", (val) => {
                    this.callbacks.onApplyEdit(
                      updateRecordAttribute(content, child, field.attr, val, field.optional),
                    );
                  }),
                );
              }
              card.append(childGrid);

              const unknownChildAttrs = getUnknownAttributes(child, knownColAttrs);
              if (unknownChildAttrs.length > 0) {
                this.renderPreservedAttrsNotice(card, unknownChildAttrs);
              }
              colBody.append(card);
            }
          }

          detailsEl.append(colBody);
          detail.append(detailsEl);
        }

        this.renderUnknownNotice(detail, getUnknownChildTags(record, knownChildTags));
      },
    );
  }

  private renderMultisell(body: HTMLElement, root: XmlElement, content: string): void {
    const itemNames = new Map(
      this.callbacks.getIndex().definitions.items.map((entry) => [entry.id, entry.name]),
    );
    const tradeItems = findChildElements(root, "item");
    const items = tradeItems.map((entry, idx) => ({
      title: getMultisellSummary(entry, itemNames),
      subtitle: `Entry #${idx + 1}`,
      rawText: findChildElements(entry)
        .map((c) => getAttr(c, "id") ?? "")
        .join(" "),
    }));

    this.renderMasterDetail(
      body,
      items,
      "Add Trade Entry",
      () => {
        this.selectedRecordIndex = tradeItems.length;
        this.callbacks.onApplyEdit(
          addRecordToParent(
            content,
            root,
            `<item>\n\t<ingredient id="57" count="1000"/>\n\t<production id="1" count="1"/>\n</item>`,
          ),
        );
      },
      (detail, idx) => {
        const entry = tradeItems[idx]!;
        const npcsEl = findChildElements(root, "npcs")[0] ?? null;
        const npcNodes = npcsEl ? findChildElements(npcsEl, "npc") : [];

        const titleBar = document.createElement("div");
        titleBar.className = "form-detail-header";
        titleBar.innerHTML = `<h3>${escapeHtml(items[idx]!.title)}</h3>`;
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "button form-danger-btn";
        removeBtn.textContent = "Remove entry";
        removeBtn.addEventListener("click", () => {
          this.selectedRecordIndex = Math.max(0, idx - 1);
          this.callbacks.onApplyEdit(removeRecord(content, entry));
        });
        titleBar.append(removeBtn);
        detail.append(titleBar);

        this.renderKeyValuePairSection(
          detail,
          "Ingredients",
          findChildElements(entry, "ingredient"),
          "id",
          "count",
          "Item ID",
          "Count",
          "items",
          () => {
            this.callbacks.onApplyEdit(
              addRecordToParent(content, entry, `<ingredient id="57" count="1"/>`),
            );
          },
          (el, attr, val) => {
            this.callbacks.onApplyEdit(updateRecordAttribute(content, el, attr, val));
          },
          (el) => {
            this.callbacks.onApplyEdit(removeRecord(content, el));
          },
        );

        this.renderKeyValuePairSection(
          detail,
          "Production",
          findChildElements(entry, "production"),
          "id",
          "count",
          "Item ID",
          "Count",
          "items",
          () => {
            this.callbacks.onApplyEdit(
              addRecordToParent(content, entry, `<production id="1" count="1"/>`),
            );
          },
          (el, attr, val) => {
            this.callbacks.onApplyEdit(updateRecordAttribute(content, el, attr, val));
          },
          (el) => {
            this.callbacks.onApplyEdit(removeRecord(content, el));
          },
        );

        // Allowed NPCs at shop level
        const npcSection = document.createElement("div");
        npcSection.className = "form-subcard";
        npcSection.innerHTML = `<div class="form-section-header"><h4>Shop NPCs (${npcNodes.length})</h4></div>`;
        const npcWrap = document.createElement("div");
        npcWrap.className = "form-chip-list";
        for (const npcNode of npcNodes) {
          const npcId = getElementText(npcNode).trim();
          const npcName = this.lookupName("npcs", npcId);
          const chip = document.createElement("span");
          chip.className = "form-chip";
          chip.innerHTML = `<span>${escapeHtml(npcId)}${npcName ? ` · ${escapeHtml(npcName)}` : ""}</span>`;
          const del = document.createElement("button");
          del.type = "button";
          del.className = "form-chip-del";
          del.textContent = "×";
          del.title = "Remove NPC";
          del.addEventListener("click", () => {
            this.callbacks.onApplyEdit(removeRecord(content, npcNode));
          });
          chip.append(del);
          npcWrap.append(chip);
        }
        npcSection.append(npcWrap);

        const addNpcRow = document.createElement("div");
        addNpcRow.className = "form-inline-add";
        const npcInput = document.createElement("input");
        npcInput.type = "number";
        npcInput.className = "form-input";
        npcInput.placeholder = "NPC ID (e.g. 30006)";
        const addNpcBtn = document.createElement("button");
        addNpcBtn.type = "button";
        addNpcBtn.className = "button button-quiet";
        addNpcBtn.textContent = "+ Add NPC";
        addNpcBtn.addEventListener("click", () => {
          if (!npcInput.value.trim()) return;
          this.callbacks.onApplyEdit(addMultisellNpc(content, root, npcInput.value.trim()));
        });
        addNpcRow.append(npcInput, addNpcBtn);
        npcSection.append(addNpcRow);
        detail.append(npcSection);
      },
    );
  }

  private renderItems(body: HTMLElement, root: XmlElement, content: string): void {
    const itemEls = findChildElements(root, "item");
    const items = itemEls.map((el) => ({
      title: getAttr(el, "name") || `Item #${getAttr(el, "id") ?? "?"}`,
      subtitle: `#${getAttr(el, "id") ?? "?"} · ${getAttr(el, "type") ?? "Item"}`,
      rawText: `${getAttr(el, "id") ?? ""} ${getAttr(el, "name") ?? ""} ${getAttr(el, "type") ?? ""}`,
    }));

    this.renderMasterDetail(
      body,
      items,
      "Add Item",
      () => {
        this.selectedRecordIndex = itemEls.length;
        this.callbacks.onApplyEdit(
          addRecordToParent(
            content,
            root,
            `<item id="99999" type="EtcItem" name="New Item">\n\t<set name="weight" val="100" />\n</item>`,
          ),
        );
      },
      (detail, idx) => {
        const itemEl = itemEls[idx]!;
        const titleBar = document.createElement("div");
        titleBar.className = "form-detail-header";
        titleBar.innerHTML = `<h3>${escapeHtml(items[idx]!.title)}</h3>`;
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "button form-danger-btn";
        removeBtn.textContent = "Remove item";
        removeBtn.addEventListener("click", () => {
          if (this.callbacks.prepareRemoval && !this.callbacks.prepareRemoval(itemEl)) return;
          this.selectedRecordIndex = Math.max(0, idx - 1);
          this.callbacks.onApplyEdit(removeRecord(content, itemEl));
        });
        titleBar.append(removeBtn);
        detail.append(titleBar);

        const coreGrid = document.createElement("div");
        coreGrid.className = "form-grid";
        for (const field of ITEM_CORE_FIELDS) {
          coreGrid.append(
            this.createFieldControl(field, getAttr(itemEl, field.attr) ?? "", (val) => {
              this.callbacks.onApplyEdit(updateRecordAttribute(content, itemEl, field.attr, val));
            }),
          );
        }
        detail.append(coreGrid);

        this.renderKeyValuePairSection(
          detail,
          "Properties (<set name val>)",
          getSetEntries(itemEl),
          "name",
          "val",
          "Property",
          "Value",
          undefined,
          () => {
            this.callbacks.onApplyEdit(
              addRecordToParent(content, itemEl, `<set name="new_property" val="0" />`),
            );
          },
          (el, attr, val) => {
            this.callbacks.onApplyEdit(updateRecordAttribute(content, el, attr, val));
          },
          (el) => {
            this.callbacks.onApplyEdit(removeRecord(content, el));
          },
        );

        const { stats } = getForStatEntries(itemEl);
        this.renderKeyValuePairSection(
          detail,
          "Stats (<for><set stat val>)",
          stats,
          "stat",
          "val",
          "Stat",
          "Value",
          undefined,
          () => {
            this.callbacks.onApplyEdit(addItemStat(content, itemEl, "pAtk", "0"));
          },
          (el, attr, val) => {
            this.callbacks.onApplyEdit(updateRecordAttribute(content, el, attr, val));
          },
          (el) => {
            this.callbacks.onApplyEdit(removeRecord(content, el));
          },
        );

        this.renderUnknownNotice(detail, getUnknownChildTags(itemEl, new Set(["set", "for"])));
      },
      itemEls,
    );
  }

  private renderNpcs(body: HTMLElement, root: XmlElement, content: string): void {
    const npcEls = findChildElements(root, "npc");
    const items = npcEls.map((el) => ({
      title: getAttr(el, "name") || `NPC #${getAttr(el, "id") ?? "?"}`,
      subtitle: `#${getAttr(el, "id") ?? "?"}${getAttr(el, "title") ? ` · ${getAttr(el, "title")}` : ""}`,
      rawText: `${getAttr(el, "id") ?? ""} ${getAttr(el, "name") ?? ""} ${getAttr(el, "title") ?? ""}`,
    }));

    this.renderMasterDetail(
      body,
      items,
      "Add NPC",
      () => {
        this.selectedRecordIndex = npcEls.length;
        this.callbacks.onApplyEdit(
          addRecordToParent(
            content,
            root,
            `<npc id="99999" name="New NPC" title="">\n\t<set name="level" val="1"/>\n\t<ai type="DEFAULT" ssCount="0" ssRate="0" spsCount="0" spsRate="0" aggro="0" canMove="true" seedable="false"/>\n</npc>`,
          ),
        );
      },
      (detail, idx) => {
        const npcEl = npcEls[idx]!;
        const titleBar = document.createElement("div");
        titleBar.className = "form-detail-header";
        titleBar.innerHTML = `<h3>${escapeHtml(items[idx]!.title)}</h3>`;
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "button form-danger-btn";
        removeBtn.textContent = "Remove NPC";
        removeBtn.addEventListener("click", () => {
          if (this.callbacks.prepareRemoval && !this.callbacks.prepareRemoval(npcEl)) return;
          this.selectedRecordIndex = Math.max(0, idx - 1);
          this.callbacks.onApplyEdit(removeRecord(content, npcEl));
        });
        titleBar.append(removeBtn);
        detail.append(titleBar);

        const coreGrid = document.createElement("div");
        coreGrid.className = "form-grid";
        for (const field of NPC_CORE_FIELDS) {
          coreGrid.append(
            this.createFieldControl(field, getAttr(npcEl, field.attr) ?? "", (val) => {
              this.callbacks.onApplyEdit(
                updateRecordAttribute(content, npcEl, field.attr, val, field.optional),
              );
            }),
          );
        }
        detail.append(coreGrid);

        const aiEl = findChildElements(npcEl, "ai")[0];
        if (aiEl) {
          const aiSection = document.createElement("div");
          aiSection.className = "form-subcard";
          aiSection.innerHTML = `<div class="form-section-header"><h4>AI Settings</h4></div>`;
          const aiGrid = document.createElement("div");
          aiGrid.className = "form-grid";
          for (const field of NPC_AI_FIELDS) {
            aiGrid.append(
              this.createFieldControl(field, getAttr(aiEl, field.attr) ?? "", (val) => {
                this.callbacks.onApplyEdit(updateRecordAttribute(content, aiEl, field.attr, val));
              }),
            );
          }
          aiSection.append(aiGrid);
          detail.append(aiSection);
        }

        const skillsEl = findChildElements(npcEl, "skills")[0];
        const skillNodes = skillsEl ? findChildElements(skillsEl, "skill") : [];
        this.renderKeyValuePairSection(
          detail,
          "Skills",
          skillNodes,
          "id",
          "level",
          "Skill ID",
          "Level",
          "skills",
          () => {
            this.callbacks.onApplyEdit(addNpcSkill(content, npcEl, "4121", "1"));
          },
          (el, attr, val) => {
            this.callbacks.onApplyEdit(updateRecordAttribute(content, el, attr, val));
          },
          (el) => {
            this.callbacks.onApplyEdit(removeRecord(content, el));
          },
        );

        this.renderKeyValuePairSection(
          detail,
          "Properties (<set name val>)",
          getSetEntries(npcEl),
          "name",
          "val",
          "Property",
          "Value",
          undefined,
          () => {
            this.callbacks.onApplyEdit(
              addRecordToParent(content, npcEl, `<set name="level" val="1"/>`),
            );
          },
          (el, attr, val) => {
            this.callbacks.onApplyEdit(updateRecordAttribute(content, el, attr, val));
          },
          (el) => {
            this.callbacks.onApplyEdit(removeRecord(content, el));
          },
        );

        this.renderUnknownNotice(
          detail,
          getUnknownChildTags(npcEl, new Set(["set", "ai", "skills"])),
        );
      },
      npcEls,
    );
  }

  private applySafeSkillEdit(detail: HTMLElement, fn: () => string): void {
    try {
      this.callbacks.onApplyEdit(fn());
    } catch (err) {
      const existing = detail.querySelector(".form-skill-error");
      existing?.remove();
      const notice = document.createElement("div");
      notice.className = "form-error-detail form-skill-error";
      notice.textContent = err instanceof Error ? err.message : "Could not apply edit safely.";
      detail.prepend(notice);
    }
  }

  private renderSkills(body: HTMLElement, root: XmlElement, content: string): void {
    const skillEls = findChildElements(root, "skill");
    const items = skillEls.map((el) => ({
      title: getAttr(el, "name") || `Skill #${getAttr(el, "id") ?? "?"}`,
      subtitle: `#${getAttr(el, "id") ?? "?"} · ${getAttr(el, "levels") ?? "?"} lvls`,
      rawText: `${getAttr(el, "id") ?? ""} ${getAttr(el, "name") ?? ""} ${getAttr(el, "levels") ?? ""}`,
    }));

    const knownSkillAttrs = new Set(SKILL_CORE_FIELDS.map((f) => f.attr));

    this.renderMasterDetail(
      body,
      items,
      "Add Skill",
      () => {
        this.selectedRecordIndex = skillEls.length;
        this.callbacks.onApplyEdit(
          addRecordToParent(
            content,
            root,
            `<skill id="99999" levels="1" name="New Skill">\n\t<set name="target" val="SELF"/>\n\t<set name="skillType" val="BUFF"/>\n\t<set name="operateType" val="ACTIVE"/>\n</skill>`,
          ),
        );
      },
      (detail, idx) => {
        const skillEl = skillEls[idx]!;
        const titleBar = document.createElement("div");
        titleBar.className = "form-detail-header";
        titleBar.innerHTML = `<h3>${escapeHtml(items[idx]!.title)}</h3>`;
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "button form-danger-btn";
        removeBtn.textContent = "Remove skill";
        removeBtn.addEventListener("click", () => {
          if (this.callbacks.prepareRemoval && !this.callbacks.prepareRemoval(skillEl)) return;
          this.selectedRecordIndex = Math.max(0, idx - 1);
          this.callbacks.onApplyEdit(removeRecord(content, skillEl));
        });
        titleBar.append(removeBtn);
        detail.append(titleBar);

        const coreGrid = document.createElement("div");
        coreGrid.className = "form-grid";
        for (const field of SKILL_CORE_FIELDS) {
          coreGrid.append(
            this.createFieldControl(field, getAttr(skillEl, field.attr) ?? "", (val) => {
              this.callbacks.onApplyEdit(
                updateRecordAttribute(content, skillEl, field.attr, val, field.optional),
              );
            }),
          );
        }
        detail.append(coreGrid);

        const unknownSkillAttrs = getUnknownAttributes(skillEl, knownSkillAttrs);
        if (unknownSkillAttrs.length > 0) {
          this.renderPreservedAttrsNotice(detail, unknownSkillAttrs);
        }

        this.renderSkillPropertiesSection(detail, skillEl, content);
        this.renderSkillTablesSection(detail, skillEl, content);
        this.renderSkillEnchantSection(detail, skillEl, content, 1);
        this.renderSkillEnchantSection(detail, skillEl, content, 2);

        this.renderSkillTreeSection(detail, skillEl, content, "for", "Effects (<for>)");
        this.renderSkillTreeSection(detail, skillEl, content, "cond", "Conditions (<cond>)");
        this.renderSkillTreeSection(
          detail,
          skillEl,
          content,
          "enchant1for",
          "Enchant 1 Effects (<enchant1for>)",
        );
        this.renderSkillTreeSection(
          detail,
          skillEl,
          content,
          "enchant2for",
          "Enchant 2 Effects (<enchant2for>)",
        );

        this.renderUnknownNotice(detail, getUnknownChildTags(skillEl, SKILL_KNOWN_DIRECT_TAGS));
      },
      skillEls,
    );
  }

  private renderSkillPropertiesSection(
    detail: HTMLElement,
    skillEl: XmlElement,
    content: string,
  ): void {
    const sets = getSetEntries(skillEl);
    const section = document.createElement("div");
    section.className = "form-subcard";

    const header = document.createElement("div");
    header.className = "form-section-header";
    header.innerHTML = `<h4>Properties (&lt;set name val&gt;) (${sets.length})</h4>`;
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "button button-quiet";
    addBtn.textContent = "+ Add";
    addBtn.addEventListener("click", () => {
      this.applySafeSkillEdit(detail, () => addSkillSet(content, skillEl));
    });
    header.append(addBtn);
    section.append(header);

    if (sets.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-copy";
      empty.textContent = "None defined.";
      section.append(empty);
      detail.append(section);
      return;
    }

    const rows = document.createElement("div");
    rows.className = "form-kv-list";
    for (const el of sets) {
      const nameVal = getAttr(el, "name") ?? "";
      const valVal = getAttr(el, "val") ?? "";

      const rowWrap = document.createElement("div");
      rowWrap.className = "skill-set-entry";

      const row = document.createElement("div");
      row.className = "form-kv-row";

      const nameInput = document.createElement("input");
      nameInput.className = "form-input";
      nameInput.type = "text";
      nameInput.value = nameVal;
      nameInput.placeholder = "Property";
      nameInput.addEventListener("change", () => {
        this.applySafeSkillEdit(detail, () => updateSkillNodeAttr(content, el, "name", nameInput.value));
      });

      const valInput = document.createElement("input");
      valInput.className = "form-input";
      valInput.type = "text";
      valInput.value = valVal;
      valInput.placeholder = "Value";
      valInput.addEventListener("change", () => {
        this.applySafeSkillEdit(detail, () => updateSkillNodeAttr(content, el, "val", valInput.value));
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "button form-danger-btn small";
      delBtn.textContent = "×";
      delBtn.title = "Remove property";
      delBtn.addEventListener("click", () => {
        this.applySafeSkillEdit(detail, () => removeSkillElement(content, el));
      });

      row.append(nameInput, valInput, delBtn);
      rowWrap.append(row);

      if (isWhitespaceArraySet(nameVal)) {
        const tokens = tokenizeWhitespaceArray(valVal);
        const tokenBar = document.createElement("div");
        tokenBar.className = "skill-token-editor";

        const chipList = document.createElement("div");
        chipList.className = "form-chip-list";
        for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
          const token = tokens[tIdx]!;
          const chip = document.createElement("span");
          chip.className = "form-chip";
          chip.append(document.createTextNode(token));
          const chipDel = document.createElement("button");
          chipDel.type = "button";
          chipDel.className = "form-chip-del";
          chipDel.textContent = "×";
          chipDel.title = `Remove ${token}`;
          chipDel.addEventListener("click", () => {
            const nextTokens = tokens.filter((_, i) => i !== tIdx);
            this.applySafeSkillEdit(detail, () =>
              updateSkillNodeAttr(content, el, "val", serializeWhitespaceArray(nextTokens)),
            );
          });
          chip.append(chipDel);
          chipList.append(chip);
        }

        const addTokenRow = document.createElement("div");
        addTokenRow.className = "form-inline-add";
        const tokenInput = document.createElement("input");
        tokenInput.type = "text";
        tokenInput.className = "form-input";
        tokenInput.placeholder = "Add token (e.g. BLEED)";
        const addTokenBtn = document.createElement("button");
        addTokenBtn.type = "button";
        addTokenBtn.className = "button button-quiet";
        addTokenBtn.textContent = "+ Token";
        const commitAddToken = () => {
          const next = tokenInput.value.trim();
          if (!next) return;
          const nextTokens = [...tokens, ...tokenizeWhitespaceArray(next)];
          this.applySafeSkillEdit(detail, () =>
            updateSkillNodeAttr(content, el, "val", serializeWhitespaceArray(nextTokens)),
          );
        };
        addTokenBtn.addEventListener("click", commitAddToken);
        tokenInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitAddToken();
          }
        });
        addTokenRow.append(tokenInput, addTokenBtn);
        tokenBar.append(chipList, addTokenRow);
        rowWrap.append(tokenBar);
      }

      rows.append(rowWrap);
    }

    section.append(rows);
    detail.append(section);
  }

  private renderSkillTablesSection(
    detail: HTMLElement,
    skillEl: XmlElement,
    content: string,
  ): void {
    const tables = getSkillTables(skillEl);
    const section = document.createElement("div");
    section.className = "form-subcard";

    const header = document.createElement("div");
    header.className = "form-section-header";
    header.innerHTML = `<h4>Tables (&lt;table name&gt;) (${tables.length})</h4>`;
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "button button-quiet";
    addBtn.textContent = "+ Add";
    addBtn.addEventListener("click", () => {
      this.applySafeSkillEdit(detail, () => addSkillTable(content, skillEl));
    });
    header.append(addBtn);
    section.append(header);

    if (tables.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-copy";
      empty.textContent = "No tables defined.";
      section.append(empty);
      detail.append(section);
      return;
    }

    const rows = document.createElement("div");
    rows.className = "form-kv-list";
    for (const tableEl of tables) {
      const tableName = getAttr(tableEl, "name") ?? "";
      const rawText = getElementText(tableEl);
      const tokenCount = tokenizeWhitespaceArray(rawText).length;

      const row = document.createElement("div");
      row.className = "skill-table-row";

      const nameInput = document.createElement("input");
      nameInput.className = "form-input";
      nameInput.type = "text";
      nameInput.value = tableName;
      nameInput.placeholder = "#tableName";
      nameInput.addEventListener("change", () => {
        this.applySafeSkillEdit(detail, () => updateSkillNodeAttr(content, tableEl, "name", nameInput.value));
      });

      const textInput = document.createElement("input");
      textInput.className = "form-input skill-table-values";
      textInput.type = "text";
      textInput.value = rawText;
      textInput.placeholder = "Space-separated values";
      textInput.title = `${tokenCount} value${tokenCount === 1 ? "" : "s"}`;
      textInput.addEventListener("change", () => {
        this.applySafeSkillEdit(detail, () => updateSkillTableText(content, tableEl, textInput.value));
      });

      const countBadge = document.createElement("span");
      countBadge.className = "form-unknown-badge";
      countBadge.textContent = `${tokenCount}`;
      countBadge.title = `${tokenCount} tokenized values`;

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "button form-danger-btn small";
      delBtn.textContent = "×";
      delBtn.title = "Remove table";
      delBtn.addEventListener("click", () => {
        this.applySafeSkillEdit(detail, () => removeSkillElement(content, tableEl));
      });

      row.append(nameInput, textInput, countBadge, delBtn);
      rows.append(row);
    }

    section.append(rows);
    detail.append(section);
  }

  private renderSkillEnchantSection(
    detail: HTMLElement,
    skillEl: XmlElement,
    content: string,
    slot: 1 | 2,
  ): void {
    const entries = getSkillEnchantEntries(skillEl, slot);
    const section = document.createElement("div");
    section.className = "form-subcard";

    const header = document.createElement("div");
    header.className = "form-section-header";
    header.innerHTML = `<h4>Enchant ${slot} (&lt;enchant${slot}&gt;) (${entries.length})</h4>`;
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "button button-quiet";
    addBtn.textContent = `+ Add Enchant ${slot}`;
    addBtn.addEventListener("click", () => {
      this.applySafeSkillEdit(detail, () => addSkillEnchantEntry(content, skillEl, slot));
    });
    header.append(addBtn);
    section.append(header);

    if (entries.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-copy";
      empty.textContent = `No Enchant ${slot} entries defined.`;
      section.append(empty);
      detail.append(section);
      return;
    }

    const rows = document.createElement("div");
    rows.className = "form-kv-list";
    for (const el of entries) {
      const row = document.createElement("div");
      row.className = "form-kv-row";

      const nameInput = document.createElement("input");
      nameInput.className = "form-input";
      nameInput.type = "text";
      nameInput.value = getAttr(el, "name") ?? "";
      nameInput.placeholder = "Property";
      nameInput.addEventListener("change", () => {
        this.applySafeSkillEdit(detail, () => updateSkillNodeAttr(content, el, "name", nameInput.value));
      });

      const valInput = document.createElement("input");
      valInput.className = "form-input";
      valInput.type = "text";
      valInput.value = getAttr(el, "val") ?? "";
      valInput.placeholder = "Value";
      valInput.addEventListener("change", () => {
        this.applySafeSkillEdit(detail, () => updateSkillNodeAttr(content, el, "val", valInput.value));
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "button form-danger-btn small";
      delBtn.textContent = "×";
      delBtn.title = `Remove Enchant ${slot} entry`;
      delBtn.addEventListener("click", () => {
        this.applySafeSkillEdit(detail, () => removeSkillElement(content, el));
      });

      row.append(nameInput, valInput, delBtn);
      rows.append(row);
    }

    section.append(rows);
    detail.append(section);
  }

  private renderSkillTreeSection(
    detail: HTMLElement,
    skillEl: XmlElement,
    content: string,
    sectionTag: "for" | "enchant1for" | "enchant2for" | "cond",
    title: string,
  ): void {
    const sectionEls = findChildElements(skillEl, sectionTag);
    const sectionEl = sectionEls[0] ?? null;
    const childEls = sectionEl ? findChildElements(sectionEl) : [];
    const family = SKILL_NODE_FAMILIES[sectionTag]!;
    const colKey = `skills:${sectionTag}`;

    const detailsEl = document.createElement("details");
    detailsEl.className = "form-collapsible";
    detailsEl.open = !this.collapsedCollections.has(colKey);
    detailsEl.addEventListener("toggle", () => {
      if (detailsEl.open) {
        this.collapsedCollections.delete(colKey);
      } else {
        this.collapsedCollections.add(colKey);
      }
    });

    const summary = document.createElement("summary");
    summary.className = "form-collapsible-summary";
    const summaryTitle = document.createElement("span");
    summaryTitle.className = "form-collapsible-title";
    summaryTitle.textContent = `${title} (${childEls.length})`;

    const controls = document.createElement("div");
    controls.className = "skill-section-controls";

    const addSelect = document.createElement("select");
    addSelect.className = "skill-tag-select";
    for (const allowed of family.allowedChildren) {
      const opt = document.createElement("option");
      opt.value = allowed;
      opt.textContent = `<${allowed}>`;
      addSelect.append(opt);
    }

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "button button-quiet";
    addBtn.textContent = "+ Add";
    addBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.collapsedCollections.delete(colKey);
      this.applySafeSkillEdit(detail, () =>
        addSkillSectionChild(content, skillEl, sectionTag, addSelect.value),
      );
    });
    addSelect.addEventListener("click", (e) => e.stopPropagation());

    controls.append(addSelect, addBtn);
    if (sectionEl) {
      const removeSecBtn = document.createElement("button");
      removeSecBtn.type = "button";
      removeSecBtn.className = "button form-danger-btn small";
      removeSecBtn.textContent = "Remove section";
      removeSecBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.applySafeSkillEdit(detail, () => removeSkillElement(content, sectionEl));
      });
      controls.append(removeSecBtn);
    }

    summary.append(summaryTitle, controls);
    detailsEl.append(summary);

    const colBody = document.createElement("div");
    colBody.className = "form-collapsible-body";

    if (!sectionEl) {
      const empty = document.createElement("p");
      empty.className = "empty-copy";
      empty.textContent = `No <${sectionTag}> section defined.`;
      colBody.append(empty);
    } else {
      const safety = canSafelyEditSkillNode(sectionEl);
      if (!safety.safe) {
        const preserved = document.createElement("div");
        preserved.className = "form-preserved-notice";
        preserved.textContent = safety.reason ?? "Preserved content.";
        colBody.append(preserved);
      } else {
        if (family.knownAttrs.length > 0) {
          this.renderSkillNodeAttrs(colBody, detail, sectionEl, family.knownAttrs, content);
        }
        const unknownAttrs = getUnknownAttributes(sectionEl, new Set(family.knownAttrs));
        if (unknownAttrs.length > 0) {
          this.renderPreservedAttrsNotice(colBody, unknownAttrs);
        }

        if (childEls.length === 0) {
          const empty = document.createElement("p");
          empty.className = "empty-copy";
          empty.textContent = `No child nodes in <${sectionTag}>.`;
          colBody.append(empty);
        } else {
          for (const child of childEls) {
            this.renderSkillTreeNode(colBody, detail, child, content, 0);
          }
        }
      }
    }

    detailsEl.append(colBody);
    detail.append(detailsEl);
  }

  private renderSkillNodeAttrs(
    container: HTMLElement,
    detail: HTMLElement,
    nodeEl: XmlElement,
    knownAttrs: string[],
    content: string,
  ): void {
    const knownSet = new Set(knownAttrs);
    const presentKnown = nodeEl.attrs.filter((a) => knownSet.has(a.name));
    const missingKnown = knownAttrs.filter((name) => !nodeEl.attrs.some((a) => a.name === name));

    if (presentKnown.length > 0 || missingKnown.length > 0) {
      const attrGrid = document.createElement("div");
      attrGrid.className = "skill-attr-grid";

      for (const attr of presentKnown) {
        const fieldWrap = document.createElement("label");
        fieldWrap.className = "skill-attr-field";
        const lbl = document.createElement("span");
        lbl.className = "form-field-label";
        lbl.textContent = attr.name;

        const input = document.createElement("input");
        input.className = "form-input";
        input.type = "text";
        input.value = attr.value;
        input.addEventListener("change", () => {
          this.applySafeSkillEdit(detail, () =>
            updateSkillNodeAttr(content, nodeEl, attr.name, input.value),
          );
        });
        fieldWrap.append(lbl, input);
        attrGrid.append(fieldWrap);
      }

      if (missingKnown.length > 0) {
        const addAttrWrap = document.createElement("div");
        addAttrWrap.className = "skill-add-attr";
        const select = document.createElement("select");
        select.className = "skill-tag-select";
        for (const name of missingKnown) {
          const opt = document.createElement("option");
          opt.value = name;
          opt.textContent = name;
          select.append(opt);
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "button button-quiet";
        btn.textContent = "+ Attr";
        btn.addEventListener("click", () => {
          this.applySafeSkillEdit(detail, () =>
            updateSkillNodeAttr(content, nodeEl, select.value, ""),
          );
        });
        addAttrWrap.append(select, btn);
        attrGrid.append(addAttrWrap);
      }

      container.append(attrGrid);
    }
  }

  private renderSkillTreeNode(
    container: HTMLElement,
    detail: HTMLElement,
    nodeEl: XmlElement,
    content: string,
    depth: number,
  ): void {
    const safety = canSafelyEditSkillNode(nodeEl);
    if (!safety.safe) {
      const preserved = document.createElement("div");
      preserved.className = "form-preserved-notice skill-preserved-node";
      const attrSummary = nodeEl.attrs.map((a) => `${a.name}="${a.value}"`).join(" ");
      preserved.innerHTML = `
        <strong>Preserved <code>&lt;${escapeHtml(nodeEl.name)}&gt;</code></strong>
        ${attrSummary ? `<code>${escapeHtml(attrSummary)}</code> ` : ""}
        <span>${escapeHtml(safety.reason ?? "Preserved unchanged; edit in Code mode.")}</span>
      `;
      container.append(preserved);
      return;
    }

    const family = SKILL_NODE_FAMILIES[nodeEl.name]!;
    const card = document.createElement("div");
    card.className = "skill-tree-node";
    if (depth > 0) {
      card.dataset.depth = String(depth);
    }

    const top = document.createElement("div");
    top.className = "skill-tree-node-top";

    const tagBadge = document.createElement("span");
    tagBadge.className = "skill-node-tag";
    tagBadge.textContent = `<${nodeEl.name}>`;

    const summaryText = nodeEl.attrs
      .slice(0, 3)
      .map((a) => `${a.name}="${a.value}"`)
      .join(" ");
    const summarySpan = document.createElement("span");
    summarySpan.className = "skill-node-summary";
    summarySpan.textContent = summaryText;

    const actions = document.createElement("div");
    actions.className = "skill-node-actions";

    if (family.allowedChildren.length > 0) {
      const childSelect = document.createElement("select");
      childSelect.className = "skill-tag-select";
      for (const allowed of family.allowedChildren) {
        const opt = document.createElement("option");
        opt.value = allowed;
        opt.textContent = `<${allowed}>`;
        childSelect.append(opt);
      }
      const addChildBtn = document.createElement("button");
      addChildBtn.type = "button";
      addChildBtn.className = "button button-quiet";
      addChildBtn.textContent = "+ Child";
      addChildBtn.addEventListener("click", () => {
        this.applySafeSkillEdit(detail, () =>
          addChildToSkillNode(content, nodeEl, childSelect.value),
        );
      });
      actions.append(childSelect, addChildBtn);
    }

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "button form-danger-btn small";
    delBtn.textContent = "Remove";
    delBtn.addEventListener("click", () => {
      this.applySafeSkillEdit(detail, () => removeSkillElement(content, nodeEl));
    });
    actions.append(delBtn);

    top.append(tagBadge, summarySpan, actions);
    card.append(top);

    this.renderSkillNodeAttrs(card, detail, nodeEl, family.knownAttrs, content);

    const unknownAttrs = getUnknownAttributes(nodeEl, new Set(family.knownAttrs));
    if (unknownAttrs.length > 0) {
      this.renderPreservedAttrsNotice(card, unknownAttrs);
    }

    const children = findChildElements(nodeEl);
    if (children.length > 0) {
      const childWrap = document.createElement("div");
      childWrap.className = "skill-tree-children";
      for (const child of children) {
        this.renderSkillTreeNode(childWrap, detail, child, content, depth + 1);
      }
      card.append(childWrap);
    }

    container.append(card);
  }

  private renderKeyValuePairSection(
    detail: HTMLElement,
    title: string,
    elements: XmlElement[],
    keyAttr: string,
    valAttr: string,
    keyLabel: string,
    valLabel: string,
    keyRefKind: ReferenceKind | undefined,
    onAdd: () => void,
    onChange: (el: XmlElement, attr: string, val: string) => void,
    onRemove: (el: XmlElement) => void,
  ): void {
    const section = document.createElement("div");
    section.className = "form-subcard";

    const header = document.createElement("div");
    header.className = "form-section-header";
    header.innerHTML = `<h4>${escapeHtml(title)} (${elements.length})</h4>`;
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "button button-quiet";
    addBtn.textContent = "+ Add";
    addBtn.addEventListener("click", onAdd);
    header.append(addBtn);
    section.append(header);

    if (elements.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-copy";
      empty.textContent = "None defined.";
      section.append(empty);
    } else {
      const rows = document.createElement("div");
      rows.className = "form-kv-list";
      for (const el of elements) {
        const keyVal = getAttr(el, keyAttr) ?? "";
        const valVal = getAttr(el, valAttr) ?? "";
        const refName = keyRefKind ? this.lookupName(keyRefKind, keyVal) : null;

        const row = document.createElement("div");
        row.className = "form-kv-row";

        const keyInput = document.createElement("input");
        keyInput.className = "form-input";
        keyInput.type = "text";
        keyInput.value = keyVal;
        keyInput.placeholder = keyLabel;
        keyInput.title = refName ? `${keyLabel}: ${refName}` : keyLabel;
        keyInput.addEventListener("change", () => onChange(el, keyAttr, keyInput.value));

        const valInput = document.createElement("input");
        valInput.className = "form-input";
        valInput.type = "text";
        valInput.value = valVal;
        valInput.placeholder = valLabel;
        valInput.addEventListener("change", () => onChange(el, valAttr, valInput.value));

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "button form-danger-btn small";
        delBtn.textContent = "×";
        delBtn.title = "Remove";
        delBtn.addEventListener("click", () => onRemove(el));

        row.append(keyInput, valInput, delBtn);
        if (refName) {
          const hint = document.createElement("span");
          hint.className = "form-kv-hint";
          hint.textContent = refName;
          row.append(hint);
        }
        rows.append(row);
      }
      section.append(rows);
    }

    detail.append(section);
  }

  private renderUnknownNotice(detail: HTMLElement, unknownTags: string[]): void {
    if (!unknownTags.length) return;
    const notice = document.createElement("div");
    notice.className = "form-preserved-notice";
    notice.innerHTML = `
      <strong>Preserved XML sections:</strong>
      <span>${unknownTags.map((t) => `<code>&lt;${escapeHtml(t)}&gt;</code>`).join(", ")} — retained unchanged; edit in Code mode if needed.</span>
    `;
    detail.append(notice);
  }

  private renderPreservedAttrsNotice(detail: HTMLElement, unknownAttrs: string[]): void {
    if (!unknownAttrs.length) return;
    const notice = document.createElement("div");
    notice.className = "form-preserved-notice";
    notice.innerHTML = `
      <strong>Preserved attributes:</strong>
      <span>${unknownAttrs.map((a) => `<code>${escapeHtml(a)}</code>`).join(", ")} — retained unchanged; edit in Code mode if needed.</span>
    `;
    detail.append(notice);
  }
}

export { escapeXmlAttr };
