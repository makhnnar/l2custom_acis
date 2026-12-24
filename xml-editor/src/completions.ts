import type { Completion, DocumentSymbol, ReferenceIndex, ReferenceKind, Suggestion } from "./types.ts";

export function referenceKindFor(element: string, attribute: string): ReferenceKind | null {
  const lowerElement = element.toLowerCase();
  const lowerAttribute = attribute.toLowerCase();
  if (
    ["ingredient", "production", "drop", "item", "armor", "weapon"].includes(lowerElement) &&
    lowerAttribute === "id"
  ) {
    return "items";
  }
  if (
    lowerAttribute.includes("item") ||
    ["chest", "legs", "head", "gloves", "feet", "shield"].includes(lowerAttribute)
  ) {
    return "items";
  }
  if (lowerAttribute.includes("skill")) return "skills";
  if (lowerAttribute.includes("npc") && lowerAttribute !== "npcname") return "npcs";
  return null;
}

export function referenceOptions(
  index: ReferenceIndex,
  kind: ReferenceKind,
  prefix: string,
): Suggestion[] {
  const normalized = prefix.trim().toLowerCase();
  return index.definitions[kind]
    .filter(
      ({ id, name }) =>
        !normalized ||
        id.toLowerCase().startsWith(normalized) ||
        name.toLowerCase().includes(normalized),
    )
    .slice(0, 9)
    .map(({ id, name }) => ({ value: id, label: name, kind: kind.slice(0, -1) }));
}

export function parseCompletion(
  value: string,
  cursor: number,
  index: ReferenceIndex,
): Completion | null {
  const before = value.slice(0, cursor);
  const openTag = before.match(/<([A-Za-z_][\w:.-]*)\s+([^<>]*)$/);
  if (openTag) {
    const element = openTag[1]!;
    const attributes = openTag[2]!;
    const valueMatch = attributes.match(/([A-Za-z_:][\w:.-]*)\s*=\s*(["'])([^"']*)$/);
    if (valueMatch) {
      const attribute = valueMatch[1]!;
      const prefix = valueMatch[3]!;
      const start = cursor - prefix.length;
      const kind = referenceKindFor(element, attribute);
      let options = kind ? referenceOptions(index, kind, prefix) : [];
      const title = kind ? `${kind.toUpperCase()} · ID — NAME` : "VALUES FROM THIS XML WORKSPACE";
      if (!kind) {
        const values = index.valuesByContext[`${element}.${attribute}`] ?? [];
        options = values
          .filter((entry) => !prefix || entry.toLowerCase().includes(prefix.toLowerCase()))
          .slice(0, 9)
          .map((entry) => ({ value: entry, kind: "value" }));
      }
      return options.length ? { start, end: cursor, options, title } : null;
    }

    const attributeMatch = attributes.match(/([A-Za-z_:][\w:.-]*)$/);
    if (attributeMatch) {
      const prefix = attributeMatch[1]!.toLowerCase();
      const options = (index.attributesByElement[element] ?? [])
        .filter((attribute) => attribute.toLowerCase().startsWith(prefix))
        .slice(0, 9)
        .map((attribute) => ({ value: attribute, kind: "attribute" }));
      return options.length
        ? { start: cursor - attributeMatch[1]!.length, end: cursor, options, title: `ATTRIBUTES · <${element}>` }
        : null;
    }
  }

  const textReference = before.match(/<npc>\s*([0-9]*)$/);
  if (textReference) {
    const prefix = textReference[1]!;
    const options = referenceOptions(index, "npcs", prefix);
    return options.length
      ? { start: cursor - prefix.length, end: cursor, options, title: "NPCS · ID — NAME" }
      : null;
  }

  const tagMatch = before.match(/<([A-Za-z_:][\w:.-]*)$/);
  if (!tagMatch) return null;
  const prefix = tagMatch[1]!.toLowerCase();
  const options = index.tags
    .filter((tag) => tag.toLowerCase().startsWith(prefix))
    .slice(0, 9)
    .map((tag) => ({ value: tag, kind: "tag" }));
  return options.length
    ? { start: cursor - tagMatch[1]!.length, end: cursor, options, title: "XML ELEMENTS" }
    : null;
}

export function extractDocumentSymbols(
  content: string,
  index: ReferenceIndex,
): DocumentSymbol[] {
  const ids = new Map<ReferenceKind, Set<string>>([
    ["items", new Set()],
    ["skills", new Set()],
    ["npcs", new Set()],
  ]);
  const matches = content.matchAll(/<(?:item|skill|npc)\b[^>]*\bid=["']([^"']+)["'][^>]*>/g);
  for (const match of matches) {
    const element = match[0].match(/^<([a-z]+)/i)?.[1]?.toLowerCase();
    if (element === "item" || element === "skill" || element === "npc") {
      ids.get(`${element}s` as ReferenceKind)?.add(match[1]!);
    }
  }

  const entries: DocumentSymbol[] = [];
  for (const kind of ["items", "skills", "npcs"] as const) {
    const definitionById = new Map(index.definitions[kind].map((entry) => [entry.id, entry.name]));
    for (const id of ids.get(kind) ?? []) {
      entries.push({ kind, id, name: definitionById.get(id) ?? "Name unavailable" });
    }
  }
  return entries;
}
