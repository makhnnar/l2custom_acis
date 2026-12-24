export type Reference = { id: string; name: string };
export type ReferenceKind = "items" | "skills" | "npcs";

export type ReferenceIndex = {
  definitions: Record<ReferenceKind, Reference[]>;
  tags: string[];
  attributesByElement: Record<string, string[]>;
  valuesByContext: Record<string, string[]>;
};

export type OpenFile = {
  path: string;
  content: string;
  version: string;
  modifiedAt: string;
};

export type Suggestion = {
  value: string;
  label?: string;
  kind: string;
};

export type Completion = {
  start: number;
  end: number;
  options: Suggestion[];
  title: string;
};

export type EditorMode = "code" | "form";

export type ValidationResult = {
  valid: boolean;
  message: string;
  detail?: string;
};

export type DocumentSymbol = {
  kind: ReferenceKind;
  id: string;
  name: string;
};
