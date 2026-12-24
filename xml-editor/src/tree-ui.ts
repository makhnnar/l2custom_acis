import { extractDocumentSymbols } from "./completions.ts";
import { $, escapeHtml, groupLabel } from "./dom.ts";
import type { ReferenceIndex, ReferenceKind } from "./types.ts";

export function renderTree(
  fileTree: HTMLElement,
  files: string[],
  openedPath: string | null,
  dirty: boolean,
  onOpenFile: (path: string) => void,
  query = "",
): void {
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
    details.open = Boolean(needle) || group === groupLabel(openedPath ?? "");
    const summary = document.createElement("summary");
    summary.innerHTML = `<span class="tree-chevron">›</span><span class="folder-icon">▱</span><span>${escapeHtml(group)}</span><span class="folder-count">${paths.length}</span>`;
    details.append(summary);

    const fileContainer = document.createElement("div");
    fileContainer.className = "tree-files";
    for (const path of paths) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `file-row${openedPath === path ? " active" : ""}`;
      const fileName = path.split("/").at(-1) ?? path;
      const isDirty = openedPath === path && dirty;
      button.innerHTML = `<span class="file-icon">⌑</span><span>${escapeHtml(fileName)}</span>${isDirty ? '<i class="dirty-dot"></i>' : ""}`;
      button.title = path;
      button.addEventListener("click", () => onOpenFile(path));
      fileContainer.append(button);
    }
    details.append(fileContainer);
    fragment.append(details);
  }
  fileTree.append(fragment);
}

export function syncTreeDirtyDot(
  fileTree: HTMLElement,
  openedPath: string | null,
  dirty: boolean,
): void {
  const activeFile = Array.from(fileTree.querySelectorAll<HTMLButtonElement>(".file-row")).find(
    (button) => button.title === openedPath,
  );
  if (!activeFile) return;
  let dirtyDot = activeFile.querySelector(".dirty-dot");
  if (dirty && !dirtyDot) {
    dirtyDot = document.createElement("i");
    dirtyDot.className = "dirty-dot";
    activeFile.append(dirtyDot);
  } else if (!dirty) {
    dirtyDot?.remove();
  }
}

export function renderSymbols(
  documentSymbols: HTMLElement,
  content: string | null,
  index: ReferenceIndex,
): void {
  if (content === null) {
    documentSymbols.innerHTML = `<p class="empty-copy">Open a file to inspect its references.</p>`;
    return;
  }
  const entries = extractDocumentSymbols(content, index);
  if (!entries.length) {
    documentSymbols.innerHTML = `<p class="empty-copy">No item, skill, or NPC definitions found in this file.</p>`;
    return;
  }
  documentSymbols.innerHTML = entries
    .slice(0, 8)
    .map(
      (entry) =>
        `<div class="symbol-row"><span class="symbol-kind">${entry.kind.slice(0, -1)}</span><span class="symbol-name" title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</span><span class="symbol-id">${escapeHtml(entry.id)}</span></div>`,
    )
    .join("");
}

export function renderReferences(
  referenceList: HTMLElement,
  referenceSearch: HTMLInputElement,
  referenceKind: ReferenceKind,
  index: ReferenceIndex,
  onInsertReference: (id: string) => void,
): void {
  const query = referenceSearch.value.trim().toLowerCase();
  const results = index.definitions[referenceKind]
    .filter(
      ({ id, name }) =>
        !query || id.toLowerCase().includes(query) || name.toLowerCase().includes(query),
    )
    .slice(0, 80);

  $("#reference-count").textContent = query
    ? String(results.length)
    : String(index.definitions[referenceKind].length);

  if (!results.length) {
    referenceList.innerHTML = `<div class="reference-empty">No ${referenceKind} match this search.</div>`;
    return;
  }

  referenceList.innerHTML = results
    .map(
      ({ id, name }) =>
        `<button class="reference-row" type="button" data-id="${escapeHtml(id)}" title="${escapeHtml(name)}"><span class="reference-id">${escapeHtml(id)}</span><span class="reference-name">${escapeHtml(name)}</span></button>`,
    )
    .join("");

  referenceList.querySelectorAll<HTMLButtonElement>(".reference-row").forEach((button) => {
    button.addEventListener("click", () => onInsertReference(button.dataset.id ?? ""));
  });
}
