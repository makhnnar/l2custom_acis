import { createHash } from "node:crypto";
import { isAbsolute, relative, sep } from "node:path";
import type { Reference, ReferenceIndex, ReferenceKind } from "./types.ts";

export type FileContribution = {
  definitions: Record<ReferenceKind, Reference[]>;
  tags: Set<string>;
  attributesByElement: Map<string, Set<string>>;
  valuesByContext: Map<string, Map<string, number>>;
};

export function isInsideRoot(realRoot: string, candidatePath: string): boolean {
  const fromRoot = relative(realRoot, candidatePath);
  return (
    fromRoot === "" ||
    (!fromRoot.startsWith(`..${sep}`) && fromRoot !== ".." && !isAbsolute(fromRoot))
  );
}

export async function findXmlFiles(directory: string, prefix = ""): Promise<string[]> {
  const entries = await Array.fromAsync(
    new Bun.Glob("**/*.xml").scan({
      cwd: directory,
      onlyFiles: true,
      followSymlinks: false,
    }),
  );
  return entries
    .map((entry) => `${prefix}${entry.replaceAll("\\", "/")}`)
    .sort((a, b) => a.localeCompare(b));
}

export function hashContent(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function countValue(values: Map<string, number>, value: string): void {
  if (!value || value.length > 48 || value.includes("\n") || value.includes("\r")) return;
  values.set(value, (values.get(value) ?? 0) + 1);
}

export function inspectXml(content: string): FileContribution {
  const definitions: Record<ReferenceKind, Reference[]> = { items: [], skills: [], npcs: [] };
  const tags = new Set<string>();
  const attributesByElement = new Map<string, Set<string>>();
  const valuesByContext = new Map<string, Map<string, number>>();
  const source = content.replace(/<!--[\s\S]*?-->/g, "");
  const tagPattern = /<([A-Za-z_][\w:.-]*)(\s[^<>]*?)?\/?>/g;
  let tagMatch: RegExpExecArray | null;

  while ((tagMatch = tagPattern.exec(source)) !== null) {
    const tag = tagMatch[1];
    tags.add(tag);
    const attributes = tagMatch[2] ?? "";
    const parsedAttributes = new Map<string, string>();
    const attributePattern = /([A-Za-z_:][\w:.-]*)\s*=\s*(["'])(.*?)\2/gs;
    let attributeMatch: RegExpExecArray | null;
    while ((attributeMatch = attributePattern.exec(attributes)) !== null) {
      parsedAttributes.set(attributeMatch[1], attributeMatch[3]);
      let tagAttributes = attributesByElement.get(tag);
      if (!tagAttributes) attributesByElement.set(tag, (tagAttributes = new Set()));
      tagAttributes.add(attributeMatch[1]);

      if (attributeMatch[1] !== "id" && attributeMatch[1] !== "name" && attributeMatch[1] !== "title") {
        const context = `${tag}.${attributeMatch[1]}`;
        let contextValues = valuesByContext.get(context);
        if (!contextValues) valuesByContext.set(context, (contextValues = new Map()));
        countValue(contextValues, attributeMatch[3]);
      }
    }

    const id = parsedAttributes.get("id");
    const name = parsedAttributes.get("name");
    if (id && name && (tag === "item" || tag === "skill" || tag === "npc")) {
      const kind = `${tag}s` as ReferenceKind;
      definitions[kind].push({ id, name });
    }
  }

  return { definitions, tags, attributesByElement, valuesByContext };
}

export function compileIndex(contributions: Map<string, FileContribution>): ReferenceIndex {
  const definitions: Record<ReferenceKind, Map<string, string>> = {
    items: new Map(),
    skills: new Map(),
    npcs: new Map(),
  };
  const tags = new Set<string>();
  const attributesByElement = new Map<string, Set<string>>();
  const valuesByContext = new Map<string, Map<string, number>>();

  for (const contribution of contributions.values()) {
    for (const kind of Object.keys(definitions) as ReferenceKind[]) {
      for (const entry of contribution.definitions[kind]) {
        if (!definitions[kind].has(entry.id)) definitions[kind].set(entry.id, entry.name);
      }
    }
    for (const tag of contribution.tags) tags.add(tag);
    for (const [tag, attributes] of contribution.attributesByElement) {
      let allAttributes = attributesByElement.get(tag);
      if (!allAttributes) attributesByElement.set(tag, (allAttributes = new Set()));
      for (const attribute of attributes) allAttributes.add(attribute);
    }
    for (const [context, values] of contribution.valuesByContext) {
      let contextValues = valuesByContext.get(context);
      if (!contextValues) valuesByContext.set(context, (contextValues = new Map()));
      for (const [value, count] of values) {
        contextValues.set(value, (contextValues.get(value) ?? 0) + count);
      }
    }
  }

  return {
    definitions: Object.fromEntries(
      Object.entries(definitions).map(([kind, entries]) => [
        kind,
        [...entries].map(([id, name]) => ({ id, name })).sort((a, b) => Number(a.id) - Number(b.id)),
      ]),
    ) as Record<ReferenceKind, Reference[]>,
    tags: [...tags].sort(),
    attributesByElement: Object.fromEntries(
      [...attributesByElement].map(([tag, attributes]) => [tag, [...attributes].sort()]),
    ),
    valuesByContext: Object.fromEntries(
      [...valuesByContext].map(([context, values]) => [
        context,
        [...values].sort((a, b) => b[1] - a[1]).slice(0, 120).map(([value]) => value),
      ]),
    ),
  };
}
