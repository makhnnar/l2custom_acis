import { createHash } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

type Reference = { id: string; name: string };
type ReferenceKind = "items" | "skills" | "npcs";
type FileContribution = {
  definitions: Record<ReferenceKind, Reference[]>;
  tags: Set<string>;
  attributesByElement: Map<string, Set<string>>;
  valuesByContext: Map<string, Map<string, number>>;
};

const xmlRoot = resolve(
  process.env.XML_DIR ?? resolve(import.meta.dir, "../../src/main/resources/data/xml"),
);
const realXmlRoot = await realpath(xmlRoot);
const isInsideRoot = (path: string) => {
  const fromRoot = relative(realXmlRoot, path);
  return fromRoot === "" || (!fromRoot.startsWith(`..${sep}`) && fromRoot !== ".." && !isAbsolute(fromRoot));
};

async function findXmlFiles(directory: string, prefix = ""): Promise<string[]> {
  const entries = await Array.fromAsync(new Bun.Glob("**/*.xml").scan({
    cwd: directory,
    onlyFiles: true,
    followSymlinks: false,
  }));
  return entries
    .map((entry) => `${prefix}${entry.replaceAll("\\", "/")}`)
    .sort((a, b) => a.localeCompare(b));
}

function hashContent(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function countValue(values: Map<string, number>, value: string): void {
  if (!value || value.length > 48 || value.includes("\n") || value.includes("\r")) return;
  values.set(value, (values.get(value) ?? 0) + 1);
}

function inspectXml(content: string): FileContribution {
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

function compileIndex(contributions: Map<string, FileContribution>) {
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
      for (const [value, count] of values) contextValues.set(value, (contextValues.get(value) ?? 0) + count);
    }
  }

  return {
    definitions: Object.fromEntries(
      Object.entries(definitions).map(([kind, entries]) => [
        kind,
        [...entries].map(([id, name]) => ({ id, name })).sort((a, b) => Number(a.id) - Number(b.id)),
      ]),
    ),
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

const files = await findXmlFiles(realXmlRoot);
if (files.length === 0) throw new Error(`No XML files found in ${realXmlRoot}`);
const contributions = new Map<string, FileContribution>();
await Promise.all(
  files.map(async (path) => {
    const content = await Bun.file(resolve(realXmlRoot, path)).text();
    contributions.set(path, inspectXml(content));
  }),
);
let referenceIndex = compileIndex(contributions);

const clientBuild = await Bun.build({
  entrypoints: [resolve(import.meta.dir, "client.ts")],
  target: "browser",
  minify: true,
});
if (!clientBuild.success) {
  throw new AggregateError(clientBuild.logs, "Could not build the XML editor client");
}
const clientBundle = clientBuild.outputs[0];
const port = Number(process.env.PORT ?? 3000);
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/files" && request.method === "GET") return json({ files });
    if (url.pathname === "/api/index" && request.method === "GET") return json(referenceIndex);
    if (url.pathname === "/api/file" && request.method === "GET") {
      const path = url.searchParams.get("path") ?? "";
      if (!files.includes(path)) return json({ error: "XML file not found" }, 404);
      const target = resolve(realXmlRoot, path);
      const actualPath = await realpath(target);
      if (!isInsideRoot(actualPath)) return json({ error: "File is outside the XML directory" }, 403);
      const [content, fileStat] = await Promise.all([Bun.file(actualPath).text(), stat(actualPath)]);
      return json({ path, content, version: hashContent(content), modifiedAt: fileStat.mtime.toISOString() });
    }
    if (url.pathname === "/api/file" && request.method === "PUT") {
      let body: { path?: unknown; content?: unknown; version?: unknown };
      try {
        body = await request.json();
      } catch {
        return json({ error: "Request body must be valid JSON" }, 400);
      }
      if (
        typeof body.path !== "string" ||
        typeof body.content !== "string" ||
        typeof body.version !== "string" ||
        !files.includes(body.path)
      ) {
        return json({ error: "A valid XML path, content, and file version are required" }, 400);
      }
      const target = resolve(realXmlRoot, body.path);
      const actualPath = await realpath(target);
      if (!isInsideRoot(actualPath)) return json({ error: "File is outside the XML directory" }, 403);
      const currentContent = await Bun.file(actualPath).text();
      if (hashContent(currentContent) !== body.version) {
        return json({ error: "This file changed on disk. Reload it before saving your edits." }, 409);
      }
      await Bun.write(actualPath, body.content);
      contributions.set(body.path, inspectXml(body.content));
      referenceIndex = compileIndex(contributions);
      return json({
        path: body.path,
        version: hashContent(body.content),
        modifiedAt: (await stat(actualPath)).mtime.toISOString(),
      });
    }
    if (url.pathname === "/app.js" && request.method === "GET") {
      return new Response(clientBundle, { headers: { "Content-Type": "text/javascript; charset=utf-8" } });
    }
    if (url.pathname === "/styles.css" && request.method === "GET") {
      return new Response(Bun.file(resolve(import.meta.dir, "styles.css")), {
        headers: { "Content-Type": "text/css; charset=utf-8" },
      });
    }
    if ((url.pathname === "/" || url.pathname === "/index.html") && request.method === "GET") {
      return new Response(Bun.file(resolve(import.meta.dir, "index.html")), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    return json({ error: "Not found" }, 404);
  },
});

console.log(`XML editor ready at http://127.0.0.1:${port}`);
