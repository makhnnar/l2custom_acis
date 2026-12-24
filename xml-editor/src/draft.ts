import type { EditorMode, OpenFile } from "./types.ts";

export class DocumentDraft {
  opened: OpenFile | null = null;
  content = "";
  mode: EditorMode = "code";

  get dirty(): boolean {
    return Boolean(this.opened && this.content !== this.opened.content);
  }

  open(file: OpenFile): void {
    this.opened = file;
    this.content = file.content;
  }

  close(): void {
    this.opened = null;
    this.content = "";
  }

  updateContent(nextContent: string): void {
    if (!this.opened) return;
    this.content = nextContent;
  }

  markSaved(version: string, modifiedAt: string): void {
    if (!this.opened) return;
    this.opened = {
      ...this.opened,
      content: this.content,
      version,
      modifiedAt,
    };
  }

  setMode(mode: EditorMode): void {
    this.mode = mode;
  }
}
