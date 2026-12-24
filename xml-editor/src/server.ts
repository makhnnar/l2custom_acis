import { realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";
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

console.log(`XML editor ready at http://127.0.0.1:${port}`);
