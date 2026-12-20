type Reference = { id: string; name: string };
type ReferenceKind = "items" | "skills" | "npcs";
type ReferenceIndex = {
  definitions: Record<ReferenceKind, Reference[]>;
  tags: string[];
  attributesByElement: Record<string, string[]>;
  valuesByContext: Record<string, string[]>;
};
type OpenFile = { path: string; content: string; version: string; modifiedAt: string };
type Suggestion = { value: string; label?: string; kind: string };
type Completion = { start: number; end: number; options: Suggestion[]; title: string };

const $ = <T extends HTMLElement>(selector: string) => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required editor element: ${selector}`);
  return element;
};

const editor = $("#editor") as HTMLTextAreaElement;
const fileTree = $("#file-tree");
const searchInput = $("#file-search") as HTMLInputElement;
const fileCount = $("#file-count");
const emptyState = $("#empty-state");
const workspace = $("#editor-workspace");
const saveButton = $("#save-button") as HTMLButtonElement;
const fileState = $("#file-state");
const lineNumbers = $("#line-numbers");
const suggestionsElement = $("#suggestions");
const suggestionTitle = $("#suggestion-title");
const xmlStatus = $("#xml-status");
const toast = $("#toast");
const referenceSearch = $("#reference-search") as HTMLInputElement;
const referenceList = $("#reference-list");
const documentSymbols = $("#document-symbols");

let files: string[] = [];
let index: ReferenceIndex = { definitions: { items: [], skills: [], npcs: [] }, tags: [], attributesByElement: {}, valuesByContext: {} };
let opened: OpenFile | null = null;
let dirty = false;
let selectedSuggestion = 0;
let completion: Completion | null = null;
let referenceKind: ReferenceKind = "items";
let toastTimer = 0;
let validationTimer = 0;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

function showToast(message: string, isError = false): void {
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3000);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? `Request failed (${response.status})`);
  return payload;
}

function groupLabel(path: string): string {
  const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "root files";
  return folder || "root files";
}

function renderTree(query = ""): void {
  const groups = new Map<string, string[]>();
  const needle = query.trim().toLowerCase();
  for (const path of files) {
    if (needle && !path.toLowerCase().includes(needle)) continue;
    const group = groupLabel(path);
    const entries = groups.get(group) ?? [];
    entries.push(path);
    groups.set(group, entries);
  }

  fileTree.innerHTML = "";
  if (groups.size === 0) {
    fileTree.innerHTML = `<p class="no-files">${files.length ? "No files match your search." : "No XML files found."}</p>`;
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const [group, paths] of groups) {
    const details = document.createElement("details");
    details.className = "tree-group";
    details.open = Boolean(needle) || group === groupLabel(opened?.path ?? "");
    const summary = document.createElement("summary");
    summary.innerHTML = `<span class="tree-chevron">›</span><span class="folder-icon">▱</span><span>${escapeHtml(group)}</span><span class="folder-count">${paths.length}</span>`;
    details.append(summary);
    const fileContainer = document.createElement("div");
    fileContainer.className = "tree-files";
    for (const path of paths) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `file-row${opened?.path === path ? " active" : ""}`;
      const fileName = path.split("/").at(-1) ?? path;
      const isDirty = opened?.path === path && dirty;
      button.innerHTML = `<span class="file-icon">⌑</span><span>${escapeHtml(fileName)}</span>${isDirty ? '<i class="dirty-dot"></i>' : ""}`;
      button.title = path;
      button.addEventListener("click", () => void openFile(path));
      fileContainer.append(button);
    }
    details.append(fileContainer);
    fragment.append(details);
  }
  fileTree.append(fragment);
}

function updateDirtyState(): void {
  dirty = Boolean(opened && editor.value !== opened.content);
  saveButton.disabled = !opened || !dirty;
  fileState.textContent = dirty ? "UNSAVED CHANGES" : "SAVED";
  fileState.classList.toggle("dirty", dirty);
  const activeFile = Array.from(fileTree.querySelectorAll<HTMLButtonElement>(".file-row"))
    .find((button) => button.title === opened?.path);
  if (activeFile) {
    let dirtyDot = activeFile.querySelector(".dirty-dot");
    if (dirty && !dirtyDot) {
      dirtyDot = document.createElement("i");
      dirtyDot.className = "dirty-dot";
      activeFile.append(dirtyDot);
    } else if (!dirty) {
      dirtyDot?.remove();
    }
  }
}

async function openFile(path: string): Promise<void> {
  if (dirty && !window.confirm("Discard your unsaved changes and open another file?")) return;
  try {
    const file = await requestJson<OpenFile>(`/api/file?path=${encodeURIComponent(path)}`);
    opened = file;
    editor.value = file.content;
    editor.disabled = false;
    emptyState.hidden = true;
    workspace.hidden = false;
    $("#document-name").textContent = path.split("/").at(-1) ?? path;
    $("#document-category").textContent = `${groupLabel(path).toUpperCase()} · XML`;
    $("#document-meta").textContent = `${formatBytes(new Blob([file.content]).size)}  ·  ${file.content.split("\n").length} lines`;
    $("#breadcrumbs").innerHTML = path.split("/").map((part, position, parts) =>
      `${position ? '<span class="crumb-separator">/</span>' : ""}<span class="${position === parts.length - 1 ? "crumb-current" : ""}">${escapeHtml(part)}</span>`,
    ).join("");
    updateDirtyState();
    updateLineNumbers();
    updateCursor();
    renderSymbols();
    updateSuggestions();
    scheduleValidation();
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not open the XML file", true);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function saveFile(): Promise<void> {
  if (!opened || !dirty) return;
  saveButton.disabled = true;
  try {
    const result = await requestJson<Pick<OpenFile, "path" | "version" | "modifiedAt">>("/api/file", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: opened.path, content: editor.value, version: opened.version }),
    });
    opened = { ...opened, content: editor.value, version: result.version, modifiedAt: result.modifiedAt };
    updateDirtyState();
    showToast("Changes saved to the XML file.");
    await loadIndex();
    renderSymbols();
    updateSuggestions();
  } catch (error) {
    saveButton.disabled = false;
    showToast(error instanceof Error ? error.message : "Could not save the XML file", true);
  }
}

function setLineCount(): void {
  const lines = editor.value.split("\n").length;
  lineNumbers.textContent = Array.from({ length: lines }, (_, index) => String(index + 1)).join("\n");
  $("#line-count").textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
  if (opened) $("#document-meta").textContent = `${formatBytes(new Blob([editor.value]).size)}  ·  ${lines} lines`;
}

function updateLineNumbers(): void {
  setLineCount();
  lineNumbers.scrollTop = editor.scrollTop;
}

function updateCursor(): void {
  const before = editor.value.slice(0, editor.selectionStart);
  const lines = before.split("\n");
  $("#cursor-position").textContent = `Ln ${lines.length}, Col ${lines.at(-1)!.length + 1}`;
}

function referenceKindFor(element: string, attribute: string): ReferenceKind | null {
  const lowerElement = element.toLowerCase();
  const lowerAttribute = attribute.toLowerCase();
  if (["ingredient", "production", "drop", "item", "armor", "weapon"].includes(lowerElement) && lowerAttribute === "id") return "items";
  if (lowerAttribute.includes("item") || ["chest", "legs", "head", "gloves", "feet", "shield"].includes(lowerAttribute)) return "items";
  if (lowerAttribute.includes("skill")) return "skills";
  if (lowerAttribute.includes("npc") && lowerAttribute !== "npcname") return "npcs";
  return null;
}

function referenceOptions(kind: ReferenceKind, prefix: string): Suggestion[] {
  const normalized = prefix.trim().toLowerCase();
  return index.definitions[kind]
    .filter(({ id, name }) => !normalized || id.toLowerCase().startsWith(normalized) || name.toLowerCase().includes(normalized))
    .slice(0, 9)
    .map(({ id, name }) => ({ value: id, label: name, kind: kind.slice(0, -1) }));
}

function parseCompletion(): Completion | null {
  const cursor = editor.selectionStart;
  const before = editor.value.slice(0, cursor);
  const openTag = before.match(/<([A-Za-z_][\w:.-]*)\s+([^<>]*)$/);
  if (openTag) {
    const element = openTag[1];
    const attributes = openTag[2];
    const valueMatch = attributes.match(/([A-Za-z_:][\w:.-]*)\s*=\s*(["'])([^"']*)$/);
    if (valueMatch) {
      const attribute = valueMatch[1];
      const prefix = valueMatch[3];
      const start = cursor - prefix.length;
      const kind = referenceKindFor(element, attribute);
      let options = kind ? referenceOptions(kind, prefix) : [];
      let title = kind ? `${kind.toUpperCase()} · ID — NAME` : "VALUES FROM THIS XML WORKSPACE";
      if (!kind) {
        const values = index.valuesByContext[`${element}.${attribute}`] ?? [];
        options = values
          .filter((value) => !prefix || value.toLowerCase().includes(prefix.toLowerCase()))
          .slice(0, 9)
          .map((value) => ({ value, kind: "value" }));
      }
      return options.length ? { start, end: cursor, options, title } : null;
    }

    const attributeMatch = attributes.match(/([A-Za-z_:][\w:.-]*)$/);
    if (attributeMatch) {
      const prefix = attributeMatch[1].toLowerCase();
      const options = (index.attributesByElement[element] ?? [])
        .filter((attribute) => attribute.toLowerCase().startsWith(prefix))
        .slice(0, 9)
        .map((attribute) => ({ value: attribute, kind: "attribute" }));
      return options.length
        ? { start: cursor - attributeMatch[1].length, end: cursor, options, title: `ATTRIBUTES · <${element}>` }
        : null;
    }
  }

  const textReference = before.match(/<npc>\s*([0-9]*)$/);
  if (textReference) {
    const prefix = textReference[1];
    const options = referenceOptions("npcs", prefix);
    return options.length
      ? { start: cursor - prefix.length, end: cursor, options, title: "NPCS · ID — NAME" }
      : null;
  }

  const tagMatch = before.match(/<([A-Za-z_:][\w:.-]*)$/);
  if (!tagMatch) return null;
  const prefix = tagMatch[1].toLowerCase();
  const options = index.tags
    .filter((tag) => tag.toLowerCase().startsWith(prefix))
    .slice(0, 9)
    .map((tag) => ({ value: tag, kind: "tag" }));
  return options.length
    ? { start: cursor - tagMatch[1].length, end: cursor, options, title: "XML ELEMENTS" }
    : null;
}

function updateSuggestions(): void {
  completion = parseCompletion();
  selectedSuggestion = 0;
  suggestionsElement.innerHTML = "";
  if (!completion) {
    suggestionTitle.textContent = "SMART SUGGESTIONS";
    suggestionsElement.innerHTML = `<span class="suggestion-empty">Type an XML tag, attribute, or reference ID to see suggestions.</span>`;
    return;
  }
  suggestionTitle.textContent = completion.title;
  const fragment = document.createDocumentFragment();
  completion.options.forEach((option, position) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "suggestion-chip";
    button.role = "option";
    button.setAttribute("aria-selected", String(position === selectedSuggestion));
    button.innerHTML = `<span>${escapeHtml(option.value)}</span>${option.label ? `<span class="suggestion-label">${escapeHtml(option.label)}</span>` : ""}`;
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      applySuggestion(position);
    });
    fragment.append(button);
  });
  suggestionsElement.append(fragment);
}

function applySuggestion(position: number): void {
  if (!completion || !opened) return;
  const option = completion.options[position];
  if (!option) return;
  const { start, end } = completion;
  const insert = option.value;
  editor.setRangeText(insert, start, end, "end");
  editor.focus();
  updateDirtyState();
  updateLineNumbers();
  updateCursor();
  updateSuggestions();
  scheduleValidation();
}

function scheduleValidation(): void {
  window.clearTimeout(validationTimer);
  validationTimer = window.setTimeout(validateXml, 400);
}

function validateXml(): void {
  const parsed = new DOMParser().parseFromString(editor.value, "application/xml");
  const error = parsed.querySelector("parsererror");
  xmlStatus.classList.toggle("invalid", Boolean(error));
  if (error) {
    xmlStatus.innerHTML = `<i></i> XML needs attention`;
    xmlStatus.title = error.textContent?.trim().slice(0, 400) ?? "XML parsing error";
  } else {
    xmlStatus.innerHTML = "<i></i> XML is well-formed";
    xmlStatus.title = "";
  }
}

function renderSymbols(): void {
  if (!opened) {
    documentSymbols.innerHTML = `<p class="empty-copy">Open a file to inspect its references.</p>`;
    return;
  }
  const ids = new Map<ReferenceKind, Set<string>>([
    ["items", new Set()],
    ["skills", new Set()],
    ["npcs", new Set()],
  ]);
  const matches = opened.content.matchAll(/<(?:item|skill|npc)\b[^>]*\bid=["']([^"']+)["'][^>]*>/g);
  for (const match of matches) {
    const element = match[0].match(/^<([a-z]+)/i)?.[1]?.toLowerCase();
    if (element === "item" || element === "skill" || element === "npc") ids.get(`${element}s` as ReferenceKind)?.add(match[1]);
  }

  const entries: Array<{ kind: ReferenceKind; id: string; name: string }> = [];
  for (const kind of ["items", "skills", "npcs"] as const) {
    const definitionById = new Map(index.definitions[kind].map((entry) => [entry.id, entry.name]));
    for (const id of ids.get(kind) ?? []) entries.push({ kind, id, name: definitionById.get(id) ?? "Name unavailable" });
  }
  if (!entries.length) {
    documentSymbols.innerHTML = `<p class="empty-copy">No item, skill, or NPC definitions found in this file.</p>`;
    return;
  }
  documentSymbols.innerHTML = entries.slice(0, 8).map((entry) =>
    `<div class="symbol-row"><span class="symbol-kind">${entry.kind.slice(0, -1)}</span><span class="symbol-name" title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</span><span class="symbol-id">${escapeHtml(entry.id)}</span></div>`,
  ).join("");
}

function renderReferences(): void {
  const query = referenceSearch.value.trim().toLowerCase();
  const results = index.definitions[referenceKind].filter(({ id, name }) =>
    !query || id.toLowerCase().includes(query) || name.toLowerCase().includes(query),
  ).slice(0, 80);
  $("#reference-count").textContent = query ? String(results.length) : String(index.definitions[referenceKind].length);
  if (!results.length) {
    referenceList.innerHTML = `<div class="reference-empty">No ${referenceKind} match this search.</div>`;
    return;
  }
  referenceList.innerHTML = results.map(({ id, name }) =>
    `<button class="reference-row" type="button" data-id="${escapeHtml(id)}" title="${escapeHtml(name)}"><span class="reference-id">${escapeHtml(id)}</span><span class="reference-name">${escapeHtml(name)}</span></button>`,
  ).join("");
  referenceList.querySelectorAll<HTMLButtonElement>(".reference-row").forEach((button) => {
    button.addEventListener("click", () => {
      if (!opened) {
        showToast("Open an XML file before inserting a reference.", true);
        return;
      }
      const id = button.dataset.id ?? "";
      const start = editor.selectionStart;
      editor.setRangeText(id, start, editor.selectionEnd, "end");
      editor.focus();
      updateDirtyState();
      updateLineNumbers();
      updateCursor();
      updateSuggestions();
      scheduleValidation();
    });
  });
}

async function loadIndex(): Promise<void> {
  index = await requestJson<ReferenceIndex>("/api/index");
  renderReferences();
}

async function refreshFiles(): Promise<void> {
  if (dirty && !window.confirm("Refresh the file list and discard your unsaved changes?")) return;
  const result = await requestJson<{ files: string[] }>("/api/files");
  files = result.files;
  fileCount.textContent = String(files.length);
  if (opened && !files.includes(opened.path)) {
    opened = null;
    editor.value = "";
    workspace.hidden = true;
    emptyState.hidden = false;
    editor.disabled = true;
  }
  renderTree(searchInput.value);
}

editor.addEventListener("input", () => {
  updateDirtyState();
  updateLineNumbers();
  updateCursor();
  updateSuggestions();
  renderSymbols();
  scheduleValidation();
});
editor.addEventListener("click", () => { updateCursor(); updateSuggestions(); });
editor.addEventListener("keyup", (event) => {
  if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key)) {
    updateCursor();
    updateSuggestions();
  }
});
editor.addEventListener("scroll", updateLineNumbers);
editor.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void saveFile();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.code === "Space") {
    event.preventDefault();
    updateSuggestions();
    return;
  }
  if (!completion) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    selectedSuggestion = (selectedSuggestion + (event.key === "ArrowDown" ? 1 : completion.options.length - 1)) % completion.options.length;
    updateSuggestionsSelection();
  } else if (event.key === "Enter" || event.key === "Tab") {
    event.preventDefault();
    applySuggestion(selectedSuggestion);
  } else if (event.key === "Escape") {
    completion = null;
    suggestionsElement.innerHTML = `<span class="suggestion-empty">Suggestions dismissed.</span>`;
  }
});

function updateSuggestionsSelection(): void {
  suggestionsElement.querySelectorAll<HTMLElement>(".suggestion-chip").forEach((element, position) => {
    element.setAttribute("aria-selected", String(position === selectedSuggestion));
  });
}

saveButton.addEventListener("click", () => void saveFile());
$("#refresh-button").addEventListener("click", () => {
  void Promise.all([refreshFiles(), loadIndex()]).catch((error: unknown) =>
    showToast(error instanceof Error ? error.message : "Could not refresh the workspace", true),
  );
});
$("#reload-button").addEventListener("click", async () => {
  if (!opened) return;
  if (dirty && !window.confirm("Reload this file from disk and discard your unsaved changes?")) return;
  await openFile(opened.path);
});
$("#browse-button").addEventListener("click", () => searchInput.focus());
searchInput.addEventListener("input", () => renderTree(searchInput.value));
referenceSearch.addEventListener("input", renderReferences);
document.querySelectorAll<HTMLButtonElement>(".reference-tab").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector(".reference-tab.active")?.classList.remove("active");
    button.classList.add("active");
    referenceKind = button.dataset.reference as ReferenceKind;
    renderReferences();
  });
});
window.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
});

function loadWorkspace(): void {
  void Promise.all([
    requestJson<{ files: string[] }>("/api/files").then((result) => {
      files = result.files;
      fileCount.textContent = String(files.length);
      renderTree();
    }),
    loadIndex(),
  ]).catch((error: unknown) => showToast(error instanceof Error ? error.message : "Could not load the XML workspace", true));
}

loadWorkspace();
