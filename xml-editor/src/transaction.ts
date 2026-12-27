import { mkdir, readFile, writeFile, rename, rm, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

export async function readOptional(path: string): Promise<Buffer | null> {
  try { return await readFile(path); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
}
type Entry = { path: string; backup: string | null; stage: string };
async function restore(dir: string, entries: Entry[]) {
  for (const entry of entries) {
    if (entry.backup === null) await rm(entry.path, { force: true });
    else await writeFile(entry.path, await readFile(join(dir, entry.backup)));
    await rm(entry.stage, { force: true });
  }
}
// A manifest is published before any destination is replaced. Recovery is idempotent.
export async function recoverTransactions(journalRoot: string) {
  let dirs: string[];
  try { dirs = await readdir(journalRoot); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return; throw e; }
  for (const name of dirs) {
    const dir = join(journalRoot, name);
    const manifest = await readOptional(join(dir, "manifest.json"));
    if (manifest) await restore(dir, JSON.parse(manifest.toString()));
    await rm(dir, { recursive: true, force: true });
  }
}
export async function writeTransaction(
  journalRoot: string, writes: Map<string, Buffer | null>,
  afterReplace?: (index: number) => void | Promise<void>,
) {
  const id = randomUUID(), dir = join(journalRoot, id);
  await mkdir(dir, { recursive: true });
  const entries: Entry[] = [];
  let published = false;
  try {
    for (const [path, content] of writes) {
      await mkdir(dirname(path), { recursive: true });
      const original = await readOptional(path);
      const backup = original === null ? null : `backup-${entries.length}`;
      const stage = `${path}.${id}.stage`;
      entries.push({ path, backup, stage });
      if (backup) await writeFile(join(dir, backup), original!);
      if (content !== null) await writeFile(stage, content);
    }
    await writeFile(join(dir, "manifest.tmp"), JSON.stringify(entries));
    await rename(join(dir, "manifest.tmp"), join(dir, "manifest.json"));
    published = true;
    let i = 0;
    for (const entry of entries) {
      if (writes.get(entry.path) === null) await rm(entry.path, { force: true });
      else await rename(entry.stage, entry.path);
      await afterReplace?.(i++);
    }
    // Removing the manifest commits the transaction.
    await rm(join(dir, "manifest.json"));
    published = false;
  } catch (error) {
    if (published) {
      await restore(dir, entries);
      published = false;
    } else for (const entry of entries) await rm(entry.stage, { force: true });
    throw error;
  } finally {
    if (!published) await rm(dir, { recursive: true, force: true });
  }
}
