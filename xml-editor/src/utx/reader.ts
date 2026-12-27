import { basename } from "node:path";

export class Reader {
  constructor(public data: Uint8Array, public pos = 0, public end = data.length) {
    if (pos < 0 || end < pos || end > data.length) throw new Error("Invalid binary range");
  }
  take(n: number) {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.end - this.pos) throw new Error("Truncated binary data");
    const b = this.data.subarray(this.pos, this.pos + n); this.pos += n; return b;
  }
  u8() { return this.take(1)[0]!; }
  u16() { const b = this.take(2); return b[0]! | b[1]! << 8; }
  i32() { const b = this.take(4); return new DataView(b.buffer,b.byteOffset,4).getInt32(0,true); }
  compact() {
    const first = this.u8(); let value = first & 63, shift = 6, more = first & 64;
    for (let i = 1; more; i++) {
      if (i > 4) throw new Error("Invalid compact integer");
      const b = this.u8();
      if (i === 4 && (b & 0xe0)) throw new Error("Compact integer overflow");
      value += (b & (i === 4 ? 31 : 127)) * 2 ** shift;
      more = i < 4 ? b & 128 : 0; shift += 7;
    }
    if (value > 0x7fffffff + (first & 128 ? 1 : 0)) throw new Error("Compact integer overflow");
    return first & 128 ? -value : value;
  }
  string() {
    const n = this.compact();
    if (Math.abs(n) > 1048576) throw new Error("Unreal string too long");
    if (!n) return "";
    const b = this.take(Math.abs(n) * (n < 0 ? 2 : 1));
    if (b.at(-1) !== 0 || (n < 0 && b.at(-2) !== 0)) throw new Error("Unterminated Unreal string");
    return new TextDecoder(n < 0 ? "utf-16le" : "windows-1252").decode(b.subarray(0, b.length - (n < 0 ? 2 : 1)));
  }
}
export type Export = { name: string; outer: number; cls: number; size: number; offset: number };
type Import = { name: string; outer: number };
export class Package {
  data: Uint8Array; names: string[] = []; exports: Export[] = []; imports: Import[] = [];
  version: number; licensee: number; name: string;
  constructor(input: Uint8Array, filename: string) {
    this.name = basename(filename).replace(/\.utx$/i, "");
    const header = new TextDecoder("utf-16le").decode(input.subarray(0,28));
    if (header.startsWith("Lineage2Ver")) {
      if (header !== "Lineage2Ver121") throw new Error("Unsupported wrapper " + header);
      const key = [...basename(filename).toLowerCase()].reduce((sum, c) => sum + c.charCodeAt(0), 0) & 255;
      this.data = Uint8Array.from(input.subarray(28), b => b ^ key);
    } else this.data = input;
    const r = new Reader(this.data);
    if ((r.i32() >>> 0) !== 0x9e2a83c1) throw new Error("Invalid Unreal signature");
    this.version = r.u16(); this.licensee = r.u16(); r.i32();
    if (this.version < 61 || this.version > 129) throw new Error("Unsupported Unreal version " + this.version);
    const nc = r.i32(), no = r.i32(), ec = r.i32(), eo = r.i32(), ic = r.i32(), io = r.i32();
    for (const count of [nc,ec,ic]) if (count < 0 || count > 1000000) throw new Error("Invalid table count");
    const names = new Reader(this.data,no);
    for (let i=0;i<nc;i++) { this.names.push(names.string()); names.i32(); }
    const nameAt = (idx: number) => {
      const s = this.names[idx]; if (s === undefined) throw new Error("Invalid name index " + idx); return s;
    };
    const im = new Reader(this.data,io);
    for (let i=0;i<ic;i++) { nameAt(im.compact()); nameAt(im.compact()); const outer = im.i32(); this.imports.push({outer,name:nameAt(im.compact())}); }
    const ex = new Reader(this.data,eo);
    for (let i=0;i<ec;i++) {
      const cls = ex.compact(); ex.compact(); const outer = ex.i32(); const name = nameAt(ex.compact());
      ex.i32(); const size = ex.compact(); const offset = size > 0 ? ex.compact() : 0;
      if (size < 0 || offset < 0 || size > this.data.length - offset) throw new Error("Invalid export range");
      this.exports.push({cls,outer,name,size,offset});
    }
  }
  nameAt(i: number) { const s = this.names[i]; if (s === undefined) throw new Error("Invalid name index"); return s; }
  object(i: number): Export | Import | undefined {
    if (!i) return undefined;
    const entry = i > 0 ? this.exports[i-1] : this.imports[-i-1];
    if (!entry) throw new Error("Invalid object reference"); return entry;
  }
  reference(index: number) {
    const parts: string[] = []; const seen = new Set<number>();
    while (index) {
      if (seen.has(index) || seen.size > 256) throw new Error("Cyclic object reference");
      seen.add(index); const entry = this.object(index)!; parts.unshift(entry.name); index = entry.outer;
    }
    return [this.name,...parts].join(".");
  }
  raw(entry: Export) { return new Reader(this.data,entry.offset,entry.offset+entry.size); }
}
