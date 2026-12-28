import { realpath, stat } from "node:fs/promises";
import { resolve, relative, delimiter } from "node:path";
import { TextureLibrary, textureRoutes, readGrpReferences } from "./utx/library.ts";
import { syncContext, planSync, commitSync, donorRow } from "./sync-service.ts";
import { recoverTransactions } from "./transaction.ts";
import { familyForPath, TABLES, type TableName, type SyncRequest } from "./sync-model.ts";
import {
  compileIndex,
  findXmlFiles,
  hashContent,
  inspectXml,
  isInsideRoot,
  type FileContribution,
} from "./server-index.ts";

const xmlRoot = resolve(
  process.env.XML_DIR ?? resolve(import.meta.dir, "../../src/main/resources/data/xml"),
);
const realXmlRoot = await realpath(xmlRoot);
const resourceRoot = resolve(realXmlRoot, "../..");
const roots = {
  system: resolve(process.env.SYSTEM_DIR ?? resolve(resourceRoot, "system")),
  extras: resolve(process.env.EXTRAS_DIR ?? resolve(resourceRoot, "extras/xml")),
  journal: resolve(process.env.EXTRAS_DIR ?? resolve(resourceRoot, "extras/xml"), ".transactions"),
};
const textureLibrary = new TextureLibrary(process.env.UTX_DIRS
  ? process.env.UTX_DIRS.split(delimiter).filter(Boolean).map(p => resolve(p))
  : [resolve(resourceRoot, "textures")], undefined, await readGrpReferences(roots.system));
await recoverTransactions(roots.journal);
let saveQueue: Promise<unknown> = Promise.resolve();
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const result = saveQueue.then(work, work);
  saveQueue = result.catch(() => {});
  return result;
}

let files = await findXmlFiles(realXmlRoot);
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
  throw new AggregateError(clientBuild.logs, "Could not build the DATA Editor client");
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
    const textureResponse = textureRoutes(textureLibrary, request, url);
    if (textureResponse) return textureResponse;
    if (url.pathname === "/api/files" && request.method === "GET") {
      files = await findXmlFiles(realXmlRoot);
      return json({ files });
    }
    if (url.pathname === "/api/search" && request.method === "GET") {
      files = await findXmlFiles(realXmlRoot);
      const query = (url.searchParams.get("q") ?? "").trim().toLocaleLowerCase();
      if (!query) return json({ files });
      const matches = await Promise.all(
        files.map(async (path) => {
          if (path.toLocaleLowerCase().includes(query)) return path;
          const content = await Bun.file(resolve(realXmlRoot, path)).text();
          return content.toLocaleLowerCase().includes(query) ? path : null;
        }),
      );
      return json({ files: matches.filter((path): path is string => path !== null) });
    }
    if (url.pathname === "/api/index" && request.method === "GET") return json(referenceIndex);
    if (url.pathname === "/api/sync-row" && request.method === "GET") {
      const table = url.searchParams.get("table") ?? "";
      if (!Object.hasOwn(TABLES, table)) return json({ error: "Unknown table" }, 400);
      try {
        const key = (url.searchParams.get("key") ?? "").split(":").map(Number);
        return json({ cells: await donorRow(roots, table as TableName, key) });
      } catch (error) { return json({ error: String(error) }, 400); }
    }
    if (url.pathname === "/api/sync-context" && request.method === "GET") {
      const path = url.searchParams.get("path") ?? "";
      if (!files.includes(path) || !familyForPath(path)) return json({ error: "Unsupported XML file" }, 404);
      try {
        const content = await Bun.file(resolve(realXmlRoot, path)).text();
        return json(await syncContext(roots, path, content));
      } catch (error) { return json({ error: String(error) }, 400); }
    }
    if (url.pathname === "/api/sync" && request.method === "POST") {
      let body: SyncRequest;
      try { body = await request.json() as SyncRequest; }
      catch { return json({ error: "Invalid JSON" }, 400); }
      if (!body || typeof body.path !== "string" || !files.includes(body.path) ||
          !familyForPath(body.path) || typeof body.content !== "string" ||
          typeof body.version !== "string" || !body.versions || !body.extraVersions || !body.extras)
        return json({ error: "Invalid synchronization request" }, 400);
      return serialized(async () => {
        try {
          const target = await realpath(resolve(realXmlRoot, body.path));
          if (!isInsideRoot(realXmlRoot, target)) return json({ error: "Invalid XML path" }, 403);
          const original = await Bun.file(target).text();
          if (hashContent(original) !== body.version)
            return json({ error: "XML changed on disk", paths: [body.path] }, 409);
          const family = familyForPath(body.path)!;
          const sharedIds = new Set<number>();
          for (const [path, contribution] of contributions) {
            if (path === body.path || familyForPath(path) !== family) continue;
            for (const entry of contribution.definitions[family]) sharedIds.add(Number(entry.id));
          }
          const plan = await planSync(roots, body, original, sharedIds);
          if (plan.conflicts.length) return json({ error: "Files changed on disk", paths: [...new Set(plan.conflicts)] }, 409);
          const paths = [...plan.writes.keys()].map(p => relative(resourceRoot, p));
          if (body.content !== original) paths.unshift(body.path);
          if (body.dryRun) return json({ changes: plan.changes, paths });
          if (body.content !== original) plan.writes.set(target, Buffer.from(body.content));
          await commitSync(roots, plan.writes);
          contributions.set(body.path, inspectXml(body.content));
          referenceIndex = compileIndex(contributions);
          return json({ changes: plan.changes, paths, path: body.path,
            version: hashContent(body.content), modifiedAt: (await stat(target)).mtime.toISOString() });
        } catch (error) { return json({ error: error instanceof Error ? error.message : String(error) }, 400); }
      });
    }
    if (url.pathname === "/api/file" && request.method === "GET") {
      const path = url.searchParams.get("path") ?? "";
      if (!files.includes(path)) return json({ error: "XML file not found" }, 404);
      const target = resolve(realXmlRoot, path);
      const actualPath = await realpath(target);
      if (!isInsideRoot(realXmlRoot, actualPath)) {
        return json({ error: "File is outside the XML directory" }, 403);
      }
      const [content, fileStat] = await Promise.all([
        Bun.file(actualPath).text(),
        stat(actualPath),
      ]);
      return json({
        path,
        content,
        version: hashContent(content),
        modifiedAt: fileStat.mtime.toISOString(),
      });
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
      if (familyForPath(body.path))
        return json({ error: "Use synchronization to save this XML family" }, 400);
      return serialized(async () => {
      const target = resolve(realXmlRoot, body.path);
      const actualPath = await realpath(target);
      if (!isInsideRoot(realXmlRoot, actualPath)) {
        return json({ error: "File is outside the XML directory" }, 403);
      }
      const currentContent = await Bun.file(actualPath).text();
      if (hashContent(currentContent) !== body.version) {
        return json(
          { error: "This file changed on disk. Reload it before saving your edits." },
          409,
        );
      }
      await Bun.write(actualPath, body.content);
      contributions.set(body.path, inspectXml(body.content));
      referenceIndex = compileIndex(contributions);
      return json({
        path: body.path,
        version: hashContent(body.content),
        modifiedAt: (await stat(actualPath)).mtime.toISOString(),
      });
      });
    }
    if (url.pathname === "/app.js" && request.method === "GET") {
      return new Response(clientBundle, {
        headers: { "Content-Type": "text/javascript; charset=utf-8" },
      });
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

console.log(`DATA Editor ready at http://127.0.0.1:${port}`);
