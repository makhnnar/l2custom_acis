import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Reader, Package } from "../src/utx/reader.ts";
import { textureIndex } from "../src/utx/texture.ts";
import { decode, png } from "../src/utx/decode.ts";
import { TextureLibrary } from "../src/utx/library.ts";
const i32=(n:number)=>{const b=Buffer.alloc(4); b.writeInt32LE(n); return b;};
const u16=(n:number)=>{const b=Buffer.alloc(2); b.writeUInt16LE(n); return b;};
const compact=(n:number)=>{
  const negative=n<0; n=Math.abs(n);
  const a=[(n&63)|(negative?128:0)]; n=Math.floor(n/64);
  if(n) a[0]!|=64;
  while(n) { const b=n&127; n=Math.floor(n/128); a.push(b|(n?128:0)); }
  return Buffer.from(a);
};
const cat=(...parts:Uint8Array[])=>Buffer.concat(parts);
const str=(s:string)=>cat(compact(s.length+1),Buffer.from(s+"\0"));
function fixture() {
  const names=["None","Core","Class","Engine","Texture","Format","USize","VSize","Test","Shader"];
  const nt=cat(...names.map(n=>cat(str(n),i32(0))));
  const pixels=Buffer.from([0,248,0,0,0,0,0,0]);
  const raw=cat(compact(5),Buffer.from([0,3]),compact(6),Buffer.from([0x22]),i32(4),
    compact(7),Buffer.from([0x22]),i32(4),compact(0),compact(1),i32(0),compact(8),pixels,i32(4),i32(4),Buffer.from([2,2]));
  const offset=64+nt.length, eo=offset+raw.length;
  const exp=(cls:number,name:number,size:number,off:number)=>cat(compact(cls),compact(0),i32(0),compact(name),i32(0),compact(size),...(size?[compact(off)]:[]));
  const et=cat(exp(-1,8,raw.length,offset),exp(-2,9,0,0));
  const it=cat(cat(compact(3),compact(2),i32(0),compact(4)),cat(compact(3),compact(2),i32(0),compact(9)));
  const header=cat(i32(0x9e2a83c1|0),u16(126),u16(1),i32(0),i32(names.length),i32(64),i32(2),i32(eo),i32(2),i32(eo+et.length));
  return cat(header,Buffer.alloc(64-header.length),nt,raw,et,it);
}
function wrap(data:Uint8Array,name:string) {
  const key=[...name.toLowerCase()].reduce((n,c)=>n+c.charCodeAt(0),0)&255;
  return cat(Buffer.from("Lineage2Ver121","utf16le"),Uint8Array.from(data,b=>b^key));
}
describe("UTX reader",()=>{
  test("compact integers and strings are bounded",()=>{
    for(const n of [0,1,-1,63,64,-8192,2147483647,-2147483648]) expect(new Reader(compact(n)).compact()).toBe(n);
    expect(new Reader(str("Texture")).string()).toBe("Texture");
    expect(new Reader(cat(compact(-2),Buffer.from("雪\0","utf16le"))).string()).toBe("雪");
    expect(()=>new Reader(Buffer.from([64])).compact()).toThrow();
    expect(()=>new Reader(Buffer.from([5,1])).string()).toThrow();
  });
  test("wrapped and unwrapped tables, references and mipmaps",()=>{
    const bytes=fixture();
    for(const data of [bytes,wrap(bytes,"sample.utx")]) {
      const p=new Package(data,"sample.utx"), ts=textureIndex(p,"sample.utx");
      expect(ts.length).toBe(1);
      expect(ts[0]).toMatchObject({reference:"sample.Test",width:4,height:4,format:"DXT1",mipmaps:1});
      expect(ts[0]!.warning).toBeUndefined();
    }
    expect(()=>new Package(bytes.subarray(0,40),"bad.utx")).toThrow();
    expect(()=>new Package(Buffer.from("Lineage2Ver122","utf16le"),"bad.utx")).toThrow();
  });
});
describe("texture decoding",()=>{
  test("DXT1 transparent mode and RGB565",()=>{
    const red=decode("DXT1",Buffer.from([0,248,0,0,0,0,0,0]),4,4);
    expect([...red.subarray(0,4)]).toEqual([255,0,0,255]);
    const transparent=decode("DXT1",Buffer.from([0,0,255,255,255,255,255,255]),4,4);
    expect([...transparent.subarray(0,4)]).toEqual([0,0,0,0]);
  });
  test("DXT3 and DXT5 alpha",()=>{
    const color=Buffer.from([0,248,0,0,0,0,0,0]);
    expect(decode("DXT3",cat(Buffer.alloc(8,0x77),color),4,4)[3]).toBe(119);
    expect(decode("DXT5",cat(Buffer.from([255,0,0,0,0,0,0,0]),color),4,4)[3]).toBe(255);
  });
  test("palette, BGRA and grayscale",()=>{
    expect([...decode("P8",Buffer.from([1]),1,1,Buffer.from([0,0,0,0,10,20,30,40]))]).toEqual([10,20,30,40]);
    expect([...decode("RGBA8",Buffer.from([3,2,1,4]),1,1)]).toEqual([1,2,3,4]);
    expect([...decode("G16",Buffer.from([0,100]),1,1)]).toEqual([100,100,100,255]);
    expect(()=>decode("DXT5",Buffer.alloc(2),4,4)).toThrow();
    expect(png(Buffer.from([1,2,3,4]),1,1,64).subarray(0,8)).toEqual(Buffer.from([137,80,78,71,13,10,26,10]));
  });
});
test("library registration, search, refresh and removal preserve source",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"utx-test-"));
  try {
    const root=join(dir,"sample.utx");
    await writeFile(root,wrap(fixture(),"sample.utx"));
    const lib=new TextureLibrary([dir],join(dir,"cache"));
    const pkg=await lib.register(0,"sample.utx");
    expect(pkg.count).toBe(1);
    const found=lib.search("sample.test","",0,10,true);
    expect(found.total).toBe(1);
    expect((await lib.preview(pkg.id,"0",64))[0]).toBe(137);
    expect((await lib.refresh(pkg.id)).count).toBe(1);
    await expect(lib.register(0,"../outside.utx")).rejects.toThrow();
    expect(lib.remove(pkg.id)).toBe(true);
    expect((await Bun.file(root).exists())).toBe(true);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test("library uses existing GRP spelling and rejects changed previews",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"utx-reference-"));
  try {
    await writeFile(join(dir,"sample.utx"),fixture());
    const refs=new Map([["sample.test",new Set(["sample.test"])]]);
    const lib=new TextureLibrary([dir],join(dir,"cache"),refs);
    const pkg=await lib.register(0,"sample.utx");
    expect(lib.search("sample.test","",0,1,true).textures[0]).toMatchObject({
      reference:"sample.test",packageReference:"sample.Test",referenceCheck:"Using existing GRP spelling"
    });
    await writeFile(join(dir,"sample.utx"),Buffer.alloc(10));
    await expect(lib.preview(pkg.id,"0",64)).rejects.toThrow("changed");
    expect((await lib.refresh(pkg.id)).error).toBeDefined();
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test.skipIf(!process.env.UTX_SAMPLE)("supplied sample contains 123 textures and one shader",async()=>{
  const path=process.env.UTX_SAMPLE!;
  const p=new Package(await Bun.file(path).bytes(),path);
  const ts=textureIndex(p,path);
  expect(ts.length).toBe(123);
  expect(p.exports.length).toBe(124);
  expect(p.object(p.exports[0]!.cls)?.name).toBe("Shader");
  expect(ts.every(t=>!t.warning && t.width>0 && t.height>0)).toBe(true);
});
