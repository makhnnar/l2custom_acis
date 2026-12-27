import { Package, Reader } from "./reader.ts";
export const formats = ["P8","RGBA7","RGB16","DXT1","RGB8","RGBA8","NODATA","DXT3","DXT5","L8","G16","RRRGGGBBB"];
export type Texture = {
  id: string; reference: string; name: string; packageName: string; source: string;
  width: number; height: number; format: string; mipmaps: number; warning?: string;
  offset?: number; size?: number; palette?: number;
};
export function textureIndex(pkg: Package, source: string): Texture[] {
  const result: Texture[] = [];
  pkg.exports.forEach((entry,i) => {
    const cls = pkg.object(entry.cls);
    if (cls?.name !== "Texture") return;
    const t: Texture = {id:String(i), reference:pkg.reference(i+1), name:entry.name,
      packageName:pkg.name, source, width:0,height:0,format:"Unknown",mipmaps:0};
    result.push(t);
    try {
      const r = pkg.raw(entry); let format = 0;
      for (let count=0;;count++) {
        if (count > 4096) throw new Error("Too many texture properties");
        const name = pkg.nameAt(r.compact()); if (name === "None") break;
        const info = r.u8(), type = info & 15, sizeType = (info >> 4) & 7;
        if (type === 10) r.compact();
        const size = sizeType < 5 ? [1,2,4,12,16][sizeType]! : sizeType === 5 ? r.u8() : sizeType === 6 ? r.u16() : r.i32();
        if ((info & 128) && type !== 3) r.compact();
        const bytes = r.take(size); const v = new Reader(bytes);
        if (name === "Format") format = v.u8();
        if (name === "USize") t.width = v.i32();
        if (name === "VSize") t.height = v.i32();
        if (name === "Palette") t.palette = v.compact();
      }
      t.format = formats[format] ?? "Unknown " + format;
      if (pkg.licensee > 10 && pkg.licensee <= 28) r.i32();
      else if (pkg.licensee > 28) throw new Error("Unsupported texture licensee " + pkg.licensee);
      const count = r.compact();
      if (count < 1 || count > 32) throw new Error("Invalid mipmap count " + count);
      t.mipmaps = count;
      for (let m=0;m<count;m++) {
        r.i32(); const size = r.compact(); const offset = r.pos; r.take(size);
        const w = r.i32(), h = r.i32(); r.u8(); r.u8();
        if (m === 0) { t.offset = offset; t.size = size; if (!t.width) t.width = w; if (!t.height) t.height = h; }
      }
      if (t.width < 1 || t.height < 1 || t.width > 8192 || t.height > 8192 || t.width*t.height > 16777216)
        throw new Error("Unsupported texture dimensions");
      if (!["DXT1","DXT3","DXT5","RGBA8","P8","G16"].includes(t.format))
        t.warning="Unsupported format "+t.format;
    } catch (error) { t.warning = String(error instanceof Error ? error.message : error); }
  });
  return result;
}
export function paletteColors(pkg: Package, ref?: number): Uint8Array | undefined {
  if (!ref || ref < 0) return;
  const entry = pkg.exports[ref-1]; if (!entry) return;
  const r = pkg.raw(entry);
  if (pkg.nameAt(r.compact()) !== "None") throw new Error("Unsupported palette properties");
  const count = r.compact(); if (count < 1 || count > 256) throw new Error("Invalid palette");
  return r.take(count*4);
}
