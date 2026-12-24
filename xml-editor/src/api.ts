import type { OpenFile, ReferenceIndex } from "./types.ts";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? `Request failed (${response.status})`);
  return payload;
}

export function fetchFiles(): Promise<{ files: string[] }> {
  return requestJson<{ files: string[] }>("/api/files");
}

export function searchFiles(query: string): Promise<{ files: string[] }> {
  return requestJson<{ files: string[] }>(`/api/search?q=${encodeURIComponent(query)}`);
}

export function fetchIndex(): Promise<ReferenceIndex> {
  return requestJson<ReferenceIndex>("/api/index");
}

export function fetchFile(path: string): Promise<OpenFile> {
  return requestJson<OpenFile>(`/api/file?path=${encodeURIComponent(path)}`);
}

export function saveFileContent(
  path: string,
  content: string,
  version: string,
): Promise<Pick<OpenFile, "path" | "version" | "modifiedAt">> {
  return requestJson<Pick<OpenFile, "path" | "version" | "modifiedAt">>("/api/file", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, content, version }),
  });
}
