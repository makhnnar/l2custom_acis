export type Key = number[];
export type TsvLine = { cells: string[]; end: string };
export type TsvFormat = { encoding: "utf8" | "latin1"; bom: boolean };
export const compareKeys = (a: Key, b: Key): number => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return a.length - b.length;
};
export const keyString = (key: Key) => key.join(":");

export class TsvTable {
  private indexed?: Map<string, TsvLine>;
  readonly keyColumns: number[];
  readonly header: string[];
  readonly rows: TsvLine[];
  readonly headerEnd: string;
  readonly newline: string;
  readonly format: TsvFormat;
  constructor(bytes: Uint8Array, _defaultKeyColumns: number[], expected: string[]) {
    const buf = Buffer.from(bytes);
    const bom = buf.subarray(0, 3).equals(Buffer.from([239, 187, 191]));
    const raw = bom ? buf.subarray(3) : buf;
    const utf = raw.toString("utf8");
    const encoding = Buffer.from(utf, "utf8").equals(raw) ? "utf8" : "latin1";
    this.format = { encoding, bom };
    const source = raw.toString(encoding);
    const lines: TsvLine[] = [];
    const re = /([^\r\n]*)(\r\n|\n|\r|$)/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) && match[0].length) {
      lines.push({ cells: match[1]!.split("\t"), end: match[2]! });
    }
    const first = lines.shift();
    if (!first) throw new Error("Empty TSV");
    this.header = first.cells;
    this.headerEnd = first.end;
    this.newline = first.end || "\n";
    this.keyColumns = expected.map(name => {
      const col = this.header.indexOf(name);
      if (col < 0 || this.header.lastIndexOf(name) !== col) throw new Error(`Expected one key column named ${name}`);
      return col;
    });
    this.rows = lines;
    this.index();
  }
  key(cells: string[]): Key {
    return this.keyColumns.map(col => {
      const value = cells[col];
      if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error("Invalid TSV key");
      return Number(value);
    });
  }
  index(): Map<string, TsvLine> {
    if (this.indexed) return this.indexed;
    const result = new Map<string, TsvLine>();
    for (const row of this.rows) {
      if (row.cells.length !== this.header.length) throw new Error(`TSV width ${row.cells.length}, expected ${this.header.length}`);
      const key = keyString(this.key(row.cells));
      if (result.has(key)) throw new Error(`Duplicate TSV key ${key}`);
      result.set(key, row);
    }
    this.indexed = result;
    return result;
  }
  upsert(key: Key, cells: string[]): "insert" | "update" | "unchanged" {
    if (cells.length !== this.header.length || cells.some(c => /[\t\r\n]/.test(c)) || compareKeys(this.key(cells), key)) throw new Error("Invalid row");
    const old = this.index().get(keyString(key));
    if (old) {
      if (old.cells.every((c, i) => c === cells[i])) return "unchanged";
      old.cells = [...cells];
      return "update";
    }
    // Preserve the relative order of all existing rows, including unsorted files.
    const at = this.rows.findIndex(row => compareKeys(this.key(row.cells), key) > 0);
    if (!this.headerEnd) throw new Error("TSV header requires a line ending before insertion");
    if (at < 0) {
      const last = this.rows.at(-1);
      const end = last && !last.end ? "" : this.newline;
      if (last && !last.end) last.end = this.newline;
      this.rows.push({ cells: [...cells], end });
    } else this.rows.splice(at, 0, { cells: [...cells], end: this.newline });
    this.indexed = undefined;
    return "insert";
  }
  remove(key: Key): boolean {
    const row = this.index().get(keyString(key));
    if (!row) return false;
    this.rows.splice(this.rows.indexOf(row), 1);
    this.indexed = undefined;
    return true;
  }
  bytes(): Buffer {
    const source = this.header.join("\t") + this.headerEnd + this.rows.map(r => r.cells.join("\t") + r.end).join("");
    if (this.format.encoding === "latin1" && [...source].some(c => c.codePointAt(0)! > 255)) throw new Error("Text cannot be represented in original encoding");
    const data = Buffer.from(source, this.format.encoding);
    return this.format.bom ? Buffer.concat([Buffer.from([239, 187, 191]), data]) : data;
  }
}
