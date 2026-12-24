import { parseCompletion } from "./completions.ts";
import { $, escapeHtml, formatBytes } from "./dom.ts";
import type { Completion, ReferenceIndex } from "./types.ts";

export type CodeEditorCallbacks = {
  getIndex: () => ReferenceIndex;
  hasOpenedFile: () => boolean;
  onContentChanged: (value: string) => void;
  onSaveRequested: () => void;
};

export class CodeEditorController {
  private selectedSuggestion = 0;
  private completion: Completion | null = null;

  constructor(
    private readonly editor: HTMLTextAreaElement,
    private readonly lineNumbers: HTMLElement,
    private readonly suggestionsElement: HTMLElement,
    private readonly suggestionTitle: HTMLElement,
    private readonly callbacks: CodeEditorCallbacks,
  ) {
    this.bindEvents();
  }

  get value(): string {
    return this.editor.value;
  }

  setValue(value: string, disabled = false): void {
    this.editor.value = value;
    this.editor.disabled = disabled;
    this.updateLineNumbers();
    this.updateCursor();
    this.updateSuggestions();
  }

  insertText(text: string): void {
    const start = this.editor.selectionStart;
    this.editor.setRangeText(text, start, this.editor.selectionEnd, "end");
    this.editor.focus();
    this.callbacks.onContentChanged(this.editor.value);
    this.updateLineNumbers();
    this.updateCursor();
    this.updateSuggestions();
  }

  updateLineNumbers(): void {
    const lines = this.editor.value.split("\n").length;
    this.lineNumbers.textContent = Array.from({ length: lines }, (_, index) => String(index + 1)).join("\n");
    $("#line-count").textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
    if (this.callbacks.hasOpenedFile()) {
      $("#document-meta").textContent = `${formatBytes(new Blob([this.editor.value]).size)}  ·  ${lines} lines`;
    }
    this.lineNumbers.scrollTop = this.editor.scrollTop;
  }

  updateCursor(): void {
    const before = this.editor.value.slice(0, this.editor.selectionStart);
    const lines = before.split("\n");
    $("#cursor-position").textContent = `Ln ${lines.length}, Col ${lines.at(-1)!.length + 1}`;
  }

  updateSuggestions(): void {
    this.completion = parseCompletion(
      this.editor.value,
      this.editor.selectionStart,
      this.callbacks.getIndex(),
    );
    this.selectedSuggestion = 0;
    this.suggestionsElement.innerHTML = "";
    if (!this.completion) {
      this.suggestionTitle.textContent = "SMART SUGGESTIONS";
      this.suggestionsElement.innerHTML = `<span class="suggestion-empty">Type an XML tag, attribute, or reference ID to see suggestions.</span>`;
      return;
    }

    this.suggestionTitle.textContent = this.completion.title;
    const fragment = document.createDocumentFragment();
    this.completion.options.forEach((option, position) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "suggestion-chip";
      button.role = "option";
      button.setAttribute("aria-selected", String(position === this.selectedSuggestion));
      button.innerHTML = `<span>${escapeHtml(option.value)}</span>${option.label ? `<span class="suggestion-label">${escapeHtml(option.label)}</span>` : ""}`;
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        this.applySuggestion(position);
      });
      fragment.append(button);
    });
    this.suggestionsElement.append(fragment);
  }

  private applySuggestion(position: number): void {
    if (!this.completion || !this.callbacks.hasOpenedFile()) return;
    const option = this.completion.options[position];
    if (!option) return;
    const { start, end } = this.completion;
    this.editor.setRangeText(option.value, start, end, "end");
    this.editor.focus();
    this.callbacks.onContentChanged(this.editor.value);
    this.updateLineNumbers();
    this.updateCursor();
    this.updateSuggestions();
  }

  private updateSuggestionsSelection(): void {
    this.suggestionsElement
      .querySelectorAll<HTMLElement>(".suggestion-chip")
      .forEach((element, position) => {
        element.setAttribute("aria-selected", String(position === this.selectedSuggestion));
      });
  }

  private bindEvents(): void {
    this.editor.addEventListener("input", () => {
      this.callbacks.onContentChanged(this.editor.value);
      this.updateLineNumbers();
      this.updateCursor();
      this.updateSuggestions();
    });
    this.editor.addEventListener("click", () => {
      this.updateCursor();
      this.updateSuggestions();
    });
    this.editor.addEventListener("keyup", (event) => {
      if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key)) {
        this.updateCursor();
        this.updateSuggestions();
      }
    });
    this.editor.addEventListener("scroll", () => {
      this.lineNumbers.scrollTop = this.editor.scrollTop;
    });
    this.editor.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        this.callbacks.onSaveRequested();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.code === "Space") {
        event.preventDefault();
        this.updateSuggestions();
        return;
      }
      if (!this.completion) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        this.selectedSuggestion =
          (this.selectedSuggestion +
            (event.key === "ArrowDown" ? 1 : this.completion.options.length - 1)) %
          this.completion.options.length;
        this.updateSuggestionsSelection();
      } else if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        this.applySuggestion(this.selectedSuggestion);
      } else if (event.key === "Escape") {
        this.completion = null;
        this.suggestionsElement.innerHTML = `<span class="suggestion-empty">Suggestions dismissed.</span>`;
      }
    });
  }
}
