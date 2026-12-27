import { createHash } from "node:crypto";
import { readdir, realpath, stat, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, resolve, relative, extname, isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { Package } from "./reader.ts";
import { textureIndex, paletteColors, type Texture } from "./texture.ts";
import { decode, png, DECODER_VERSION } from "./decode.ts";
const hash = (v: string | Uint8Array) => createHash("sha256").update(v).digest("hex");
const inside = (root: string, path: string) => { const r=relative(root,path); return r !== ".." && !r.startsWith("../") && !isAbsolute(r); };
type Entry = { id: string; path: string; fingerprint: string; stamp: string; textures: Texture[]; error?: string };
export class TextureLibrary {
  private entries = new Map<string,Entry>();
  private packages = new Map<string,Package>();
  private cacheDir: string;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private roots: string[], cacheDir = join(tmpdir(),"aden-utx-cache"),
    private references = new Map<string,Set<string>>()) { this.cacheDir=cacheDir; }
  private async root(i: number) {
    if (!Number.isInteger(i) || !this.roots[i]) throw new Error("Unknown texture root");
    return realpath(this.roots[i]!);
  }
  async files() {
    const roots = await Promise.all(this.roots.map(async (path,i) => {
      const files: string[] = [];
      try {
        const root=await this.root(i);
        const walk=async (dir: string, depth: number) => {
          if (depth > 12 || files.length >= 10000) return;
          for (const item of await readdir(dir,{withFileTypes:true})) {
            if (files.length >= 10000) break;
            const full=join(dir,item.name);
            if (item.isDirectory()) await walk(full,depth+1);
            else if (item.isFile() && extname(item.name).toLowerCase()===".utx") files.push(relative(root,full));
          }
        };
        await walk(root,0);
        return {id:i,path,files:files.sort()};
      } catch (e) { return {id:i,path,files,error:String(e)}; }
    }));
    return {roots};
  }
  private async load(path: string) {
    const st=await stat(path);
    if (!st.isFile() || st.size > 256*1024*1024) throw new Error("Invalid or oversized UTX file");
    const bytes=await readFile(path);
    return {pkg:new Package(bytes,basename(path)), fingerprint:hash(bytes), stamp:st.size+":"+st.mtimeMs};
  }
  async register(rootId: number, file: string) {
    const root=await this.root(rootId);
    if (typeof file !== "string" || isAbsolute(file) || extname(file).toLowerCase() !== ".utx") throw new Error("Invalid UTX path");
    const path=await realpath(resolve(root,file));
    if (!inside(root,path)) throw new Error("File outside configured root");
    const id=hash(path).slice(0,24);
    try {
      const {pkg,fingerprint,stamp}=await this.load(path);
      const indexFile=join(this.cacheDir,hash([fingerprint,DECODER_VERSION,basename(path)].join(":"))+".json");
      let textures: Texture[];
      try { textures=JSON.parse(await readFile(indexFile,"utf8")) as Texture[]; }
      catch {
        textures=textureIndex(pkg,basename(path));
        try { await mkdir(this.cacheDir,{recursive:true}); await writeFile(indexFile,JSON.stringify(textures)); } catch {}
      }
      this.entries.set(id,{id,path,fingerprint,stamp,textures});
      this.packages.delete(id); this.keep(id,pkg);
    } catch (e) {
      this.entries.set(id,{id,path,fingerprint:"",stamp:"",textures:[],error:String(e)});
      this.packages.delete(id);
    }
    return this.summary(this.entries.get(id)!);
  }
  private keep(id: string,pkg: Package) {
    this.packages.delete(id); this.packages.set(id,pkg);
    while (this.packages.size > 2) this.packages.delete(this.packages.keys().next().value!);
  }
  private summary(e: Entry) { return {id:e.id,name:basename(e.path),count:e.textures.length,error:e.error}; }
  list() { return [...this.entries.values()].map(e=>this.summary(e)); }
  async refresh(id: string) {
    const e=this.entries.get(id); if (!e) throw new Error("Unknown package");
    // Revalidate the canonical path against the configured roots on every refresh.
    for (let i=0;i<this.roots.length;i++) {
      try {
        const root=await this.root(i);
        if (inside(root,e.path)) return await this.register(i,relative(root,e.path));
      } catch { /* try another root */ }
    }
    throw new Error("Package unavailable");
  }
  remove(id: string) { this.packages.delete(id); return this.entries.delete(id); }
  search(q: string, id: string, cursor: number, limit: number, exact = false) {
    const matches: (Omit<Texture,"offset"|"size"|"palette"> & {packageId:string;referenceCheck:string;packageReference?:string})[] = [];
    const query=q.toLowerCase();
    let total=0;
    for (const e of this.entries.values()) {
      if (id && e.id !== id) continue;
      for (const t of e.textures) {
        if (exact ? t.reference.toLowerCase() !== query : !t.reference.toLowerCase().includes(query)) continue;
        if (total >= cursor && matches.length < limit) {
          const {offset,size,palette,...meta}=t;
          const known=this.references.get(t.reference.toLowerCase());
          const canonical=known?.size===1 ? [...known][0] : undefined;
          const referenceCheck=known?.has(t.reference) ? "Exact match in GRP" :
            canonical ? "Using existing GRP spelling" :
            known?.size ? "Multiple GRP spellings: "+[...known].join(", ") : "No matching GRP reference";
          matches.push({...meta,reference:canonical ?? t.reference,
            ...(canonical && canonical!==t.reference ? {packageReference:t.reference} : {}),
            packageId:e.id,referenceCheck});
        }
        total++;
      }
    }
    return {textures:matches,total,next:cursor+matches.length < total ? cursor+matches.length : null};
  }
  preview(packageId: string, textureId: string, size: number): Promise<Buffer> {
    const run=async () => {
      const e=this.entries.get(packageId);
      const t=e?.textures.find(t=>t.id===textureId);
      if (!e || !t) throw new Error("Unknown texture");
      if (t.warning || t.offset === undefined || t.size === undefined) throw new Error(t.warning ?? "No mipmap");
      const st=await stat(e.path);
      if (st.size+":"+st.mtimeMs !== e.stamp) throw new Error("Package changed. Refresh the library entry.");
      const key=hash([e.fingerprint,DECODER_VERSION,textureId,size].join(":"));
      const dest=join(this.cacheDir,key+".png");
      try { return await readFile(dest); } catch {}
      let pkg=this.packages.get(packageId);
      if (!pkg) {
        const loaded=await this.load(e.path);
        if (loaded.fingerprint !== e.fingerprint) throw new Error("Package changed. Refresh the library entry.");
        pkg=loaded.pkg;
      }
      this.keep(packageId,pkg);
      const pixels=decode(t.format,pkg.data.subarray(t.offset,t.offset+t.size),t.width,t.height,paletteColors(pkg,t.palette));
      const image=png(pixels,t.width,t.height,size);
      try { await mkdir(this.cacheDir,{recursive:true}); await writeFile(dest,image); } catch {}
      return image;
    };
    const result=this.queue.then(run,run); this.queue=result.catch(()=>{}); return result;
  }
}
export function textureRoutes(library: TextureLibrary, request: Request, url: URL): Promise<Response> | undefined {
  if (!url.pathname.startsWith("/api/textures")) return;
  const json=(v: unknown,status=200)=>Response.json(v,{status,headers:{"Cache-Control":"no-store"}});
  return (async()=>{
    try {
      const path=url.pathname, method=request.method;
      if (path==="/api/textures/roots" && method==="GET") return json(await library.files());
      if (path==="/api/textures/packages" && method==="GET") return json({packages:library.list()});
      if (path==="/api/textures/packages" && method==="POST") {
        const body=await request.json() as {files?: {root:number;file:string}[]};
        if (!Array.isArray(body.files) || body.files.length > 100) throw new Error("Select up to 100 packages");
        const packages=[];
        for (const f of body.files) {
          try { packages.push(await library.register(f.root,f.file)); }
          catch (e) { packages.push({name:f.file,error:String(e)}); }
        }
        return json({packages});
      }
      const pkg=path.match(/^\/api\/textures\/packages\/([a-f0-9]{24})(\/refresh)?$/);
      if (pkg && method==="POST" && pkg[2]) return json(await library.refresh(pkg[1]!));
      if (pkg && method==="DELETE" && !pkg[2]) return json({removed:library.remove(pkg[1]!)});
      if (path==="/api/textures" && method==="GET") {
        const integer=(name:string, fallback:number,max:number)=>{
          const v=Number(url.searchParams.get(name) ?? fallback);
          return Number.isSafeInteger(v) && v>=0 ? Math.min(v,max) : fallback;
        };
        return json(library.search((url.searchParams.get("q")??"").slice(0,256),url.searchParams.get("package")??"",
          integer("cursor",0,100000000),Math.max(1,integer("limit",60,200)),url.searchParams.get("exact")==="true"));
      }
      const preview=path.match(/^\/api\/textures\/([a-f0-9]{24})-(\d+)\/preview$/);
      if (preview && method==="GET") {
        const size=Number(url.searchParams.get("size")??128);
        if (![64,128,256,512,1024].includes(size)) throw new Error("Unsupported preview size");
        const image=await library.preview(preview[1]!,preview[2]!,size);
        return new Response(new Uint8Array(image),{headers:{"Content-Type":"image/png","Cache-Control":"no-store"}});
      }
      return json({error:"Not found"},404);
    } catch (e) { return json({error:e instanceof Error ? e.message : String(e)},400); }
  })();
}

export async function readGrpReferences(system: string) {
  const mapping: Record<string,string[]> = {
    weapongrp:["icon[0]"], armorgrp:["icon[0]"], etcitemgrp:["icon[0]"],
    skillgrp:["icon_name"], npcgrp:["tex1[0]"],
  };
  const refs=new Map<string,Set<string>>();
  for (const [table,headers] of Object.entries(mapping)) {
    let text: string;
    try { text=await readFile(join(system,table+".tsv"),"latin1"); } catch { continue; }
    const lines=text.replace(/^\xef\xbb\xbf/,"").split(/\r?\n/);
    const columns=(lines.shift()??"").split("\t");
    const indices=columns.flatMap((h,i)=>headers.includes(h)?[i]:[]);
    for (const line of lines) {
      const cells=line.split("\t");
      for (const i of indices) {
        const ref=cells[i];
        if (!ref || !ref.includes(".")) continue;
        const key=ref.toLowerCase();
        if (!refs.has(key)) refs.set(key,new Set());
        refs.get(key)!.add(ref);
      }
    }
  }
  return refs;
}
