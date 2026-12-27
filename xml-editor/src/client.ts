import { fetchFile, fetchFiles, fetchIndex, saveFileContent, searchFiles } from "./api.ts";
import { CodeEditorController } from "./code-editor.ts";
import { $, escapeHtml, formatBytes, groupLabel } from "./dom.ts";
import { DocumentDraft } from "./draft.ts";
import { openTextureBrowser } from "./texture-browser.ts";
import { ClientDataDraft } from "./client-data.ts";
import { familyForPath, type Preview } from "./sync-model.ts";
import { FormViewController } from "./forms/form-view.ts";
import { renderReferences, renderSymbols, renderTree, syncTreeDirtyDot } from "./tree-ui.ts";
import type { EditorMode, ReferenceIndex, ReferenceKind } from "./types.ts";
import { validateXmlWellFormed } from "./xml-cst.ts";

const editor = $("#editor") as HTMLTextAreaElement;
const fileTree = $("#file-tree");
const searchInput = $("#file-search") as HTMLInputElement;
const fileCount = $("#file-count");
const emptyState = $("#empty-state");
const workspace = $("#editor-workspace");
const codeWorkspace = $("#code-workspace");
const formWorkspace = $("#form-workspace");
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
const modeCodeBtn = $("#mode-code") as HTMLButtonElement;
const modeFormBtn = $("#mode-form") as HTMLButtonElement;

$("#texture-library-button").addEventListener("click", () => openTextureBrowser());

const draft = new DocumentDraft();
const clientData = new ClientDataDraft();
let files: string[] = [];
let index: ReferenceIndex = {
  definitions: { items: [], skills: [], npcs: [] },
  tags: [],
  attributesByElement: {},
  valuesByContext: {},
};
let referenceKind: ReferenceKind = "items";
let toastTimer = 0;
let validationTimer = 0;
let searchTimer = 0;
let searchRequest = 0;
let saving = false;

async function updateFileSearch(): Promise<void> {
  const query = searchInput.value;
  const request = ++searchRequest;
  window.clearTimeout(searchTimer);
  if (!query.trim()) {
    renderTree(fileTree, files, draft.opened?.path ?? null, draft.dirty || clientData.dirty, (p) => void openFile(p));
    return;
  }
  searchTimer = window.setTimeout(async () => {
    try {
      const result = await searchFiles(query);
      if (request !== searchRequest || query !== searchInput.value) return;
      renderTree(fileTree, result.files, draft.opened?.path ?? null, draft.dirty || clientData.dirty, (p) => void openFile(p));
    } catch (error) {
      if (request === searchRequest) showToast(error instanceof Error ? error.message : "Could not search XML files", true);
    }
  }, 180);
}

function showToast(message: string, isError = false): void {
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3000);
}

function updateDirtyState(): void {
  const dirty = draft.dirty || clientData.dirty;
  saveButton.disabled = !draft.opened || !dirty;
  fileState.textContent = dirty ? "UNSAVED CHANGES" : "SAVED";
  fileState.classList.toggle("dirty", dirty);
  syncTreeDirtyDot(fileTree, draft.opened?.path ?? null, dirty);
}

function validateXml(): void {
  const result = validateXmlWellFormed(draft.content);
  xmlStatus.classList.toggle("invalid", !result.valid);
  xmlStatus.innerHTML = `<i></i> ${escapeHtml(result.message)}`;
  xmlStatus.title = result.detail ?? "";
}

function scheduleValidation(): void {
  window.clearTimeout(validationTimer);
  validationTimer = window.setTimeout(validateXml, 250);
}

function updateDocumentHeader(path: string, content: string): void {
  $("#document-name").textContent = path.split("/").at(-1) ?? path;
  $("#document-category").textContent = `${groupLabel(path).toUpperCase()} · XML`;
  const lines = content.split("\n").length;
  $("#document-meta").textContent = `${formatBytes(new Blob([content]).size)}  ·  ${lines} lines`;
  $("#line-count").textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
  $("#breadcrumbs").innerHTML = path
    .split("/")
    .map(
      (part, position, parts) =>
        `${position ? '<span class="crumb-separator">/</span>' : ""}<span class="${position === parts.length - 1 ? "crumb-current" : ""}">${escapeHtml(part)}</span>`,
    )
    .join("");
}

const codeEditor = new CodeEditorController(
  editor,
  lineNumbers,
  suggestionsElement,
  suggestionTitle,
  {
    getIndex: () => index,
    hasOpenedFile: () => Boolean(draft.opened),
    onContentChanged: (value) => {
      draft.updateContent(value);
      updateDirtyState();
      renderSymbols(documentSymbols, draft.opened ? draft.content : null, index);
      scheduleValidation();
    },
    onSaveRequested: () => void saveFile(),
  },
);

const formView = new FormViewController(formWorkspace, {
  getPath: () => draft.opened?.path ?? null,
  getContent: () => draft.content,
  getIndex: () => index,
  onApplyEdit: (nextContent) => {
    draft.updateContent(nextContent);
    codeEditor.setValue(nextContent, false);
    if (draft.opened) updateDocumentHeader(draft.opened.path, nextContent);
    updateDirtyState();
    renderSymbols(documentSymbols, draft.content, index);
    validateXml();
    formView.render();
  },
  onSwitchToCode: () => setMode("code"),
  renderClientData: (container, el) => clientData.render(container, el, draft.content),
  prepareRemoval: el => clientData.prepareRemoval(el),
});

clientData.onChange = updateDirtyState;

function setMode(mode: EditorMode): void {
  draft.setMode(mode);
  const isCode = mode === "code";
  modeCodeBtn.classList.toggle("active", isCode);
  modeCodeBtn.setAttribute("aria-selected", String(isCode));
  modeFormBtn.classList.toggle("active", !isCode);
  modeFormBtn.setAttribute("aria-selected", String(!isCode));
  codeWorkspace.hidden = !isCode;
  formWorkspace.hidden = isCode;

  if (isCode) {
    codeEditor.setValue(draft.content, !draft.opened);
  } else {
    formView.render();
  }
}

async function openFile(path: string): Promise<void> {
  if (saving) return;
  if ((draft.dirty || clientData.dirty) && !window.confirm("Discard your unsaved changes and open another file?")) {
    return;
  }
  try {
    const file = await fetchFile(path);
    draft.open(file);
    void clientData.open(path).then(() => {
      if (draft.opened?.path === path && draft.mode === "form") formView.render();
    }).catch(error => showToast(error.message ?? "Could not load client data", true));
    formView.resetSelection();
    emptyState.hidden = true;
    workspace.hidden = false;
    updateDocumentHeader(path, file.content);
    codeEditor.setValue(file.content, false);
    updateDirtyState();
    void updateFileSearch();
    renderSymbols(documentSymbols, draft.content, index);
    validateXml();
    if (draft.mode === "form") {
      formView.render();
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not open the XML file", true);
  }
}

async function saveFile(): Promise<void> {
  if (saving || !draft.opened || (!draft.dirty && !clientData.dirty)) return;
  saving = true;
  workspace.inert = true;
  fileTree.inert = true;
  saveButton.disabled = true;
  try {
    const opened = draft.opened;
    const content = draft.content;
    let result: { version: string; modifiedAt: string };
    if (familyForPath(opened.path)) {
      const send = async (dryRun: boolean) => {
        const response = await fetch("/api/sync", { method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(clientData.request(content, opened.version, dryRun)) });
        const body = await response.json();
        if (!response.ok) throw new Error([body.error, ...(body.paths ?? [])].join("\n"));
        return body;
      };
      const preview = await send(true) as Preview;
      const lines = preview.changes.map(c => `${c.action} ${c.table} ${c.key.join(":")}`);
      if (!window.confirm(`Review synchronization before saving.\n\nFiles:\n${preview.paths.join("\n")}\n\n${lines.join("\n") || "No TSV row changes"}`)) {
        updateDirtyState(); return;
      }
      result = await send(false);
    } else result = await saveFileContent(opened.path, content, opened.version);
    draft.markSaved(result.version, result.modifiedAt);
    if (familyForPath(opened.path)) {
      await clientData.open(opened.path);
      if (draft.mode === "form") formView.render();
    }
    updateDirtyState();
    showToast("Changes saved.");
    await loadIndex();
    renderSymbols(documentSymbols, draft.content, index);
    codeEditor.updateSuggestions();
  } catch (error) {
    updateDirtyState();
    showToast(error instanceof Error ? error.message : "Could not save changes", true);
    window.alert(error instanceof Error ? error.message : "Could not save changes");
  } finally {
    saving = false;
    workspace.inert = false;
    fileTree.inert = false;
    updateDirtyState();
  }
}

async function loadIndex(): Promise<void> {
  index = await fetchIndex();
  renderReferences(referenceList, referenceSearch, referenceKind, index, insertReference);
}

function insertReference(id: string): void {
  if (!draft.opened) {
    showToast("Open an XML file before inserting a reference.", true);
    return;
  }
  if (draft.mode !== "code") {
    showToast("Switch to Code mode to insert a reference ID at the cursor.", true);
    return;
  }
  codeEditor.insertText(id);
}

async function refreshFiles(): Promise<void> {
  if ((draft.dirty || clientData.dirty) && !window.confirm("Refresh the file list and discard your unsaved changes?")) {
    return;
  }
  const result = await fetchFiles();
  files = result.files;
  fileCount.textContent = String(files.length);
  if (draft.opened && !files.includes(draft.opened.path)) {
    draft.close();
    codeEditor.setValue("", true);
    formWorkspace.innerHTML = "";
    workspace.hidden = true;
    emptyState.hidden = false;
    updateDirtyState();
    renderSymbols(documentSymbols, null, index);
  }
  void updateFileSearch();
}

modeCodeBtn.addEventListener("click", () => setMode("code"));
modeFormBtn.addEventListener("click", () => setMode("form"));
saveButton.addEventListener("click", () => void saveFile());

$("#refresh-button").addEventListener("click", () => {
  void Promise.all([refreshFiles(), loadIndex()]).catch((error: unknown) =>
    showToast(error instanceof Error ? error.message : "Could not refresh the workspace", true),
  );
});

$("#reload-button").addEventListener("click", async () => {
  if (!draft.opened) return;
  if ((draft.dirty || clientData.dirty) && !window.confirm("Reload this file from disk and discard your unsaved changes?")) {
    return;
  }
  await openFile(draft.opened.path);
});

$("#browse-button").addEventListener("click", () => searchInput.focus());
searchInput.addEventListener("input", () => void updateFileSearch());
referenceSearch.addEventListener("input", () =>
  renderReferences(referenceList, referenceSearch, referenceKind, index, insertReference),
);

document.querySelectorAll<HTMLButtonElement>(".reference-tab").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector(".reference-tab.active")?.classList.remove("active");
    button.classList.add("active");
    referenceKind = button.dataset.reference as ReferenceKind;
    renderReferences(referenceList, referenceSearch, referenceKind, index, insertReference);
  });
});

window.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    if (draft.opened && (draft.dirty || clientData.dirty)) {
      event.preventDefault();
      void saveFile();
    }
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
});

function loadWorkspace(): void {
  void Promise.all([
    fetchFiles().then((result) => {
      files = result.files;
      fileCount.textContent = String(files.length);
      renderTree(fileTree, files, null, false, (p) => void openFile(p));
    }),
    loadIndex(),
  ]).catch((error: unknown) =>
    showToast(error instanceof Error ? error.message : "Could not load the XML workspace", true),
  );
}

loadWorkspace();
