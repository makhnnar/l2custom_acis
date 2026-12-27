import { deflateSync } from "node:zlib";
export const DECODER_VERSION = "1";
function rgb565(v: number): number[] {
  const r = (v >> 11) & 31, g = (v >> 5) & 63, b = v & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2),255];
}
export function decode(format: string, data: Uint8Array, width: number, height: number, palette?: Uint8Array) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width*height > 16777216)
    throw new Error("Invalid dimensions");
  const out = new Uint8Array(width*height*4);
  const need = (n: number) => { if (data.length < n) throw new Error("Truncated texture data"); };
  if (format === "P8") {
    need(width*height); if (!palette) throw new Error("Missing palette");
    for (let i=0;i<width*height;i++) {
      const c = data[i]!*4; if (c+4 > palette.length) throw new Error("Invalid palette index");
      out.set(palette.subarray(c,c+4),i*4);
    }
  } else if (format === "RGBA8") {
    need(width*height*4);
    for (let i=0;i<out.length;i+=4) out.set([data[i+2]!,data[i+1]!,data[i]!,data[i+3]!],i);
  } else if (format === "G16") {
    need(width*height*2);
    for (let i=0;i<width*height;i++) { const v = data[i*2+1]!; out.set([v,v,v,255],i*4); }
  } else if (["DXT1","DXT3","DXT5"].includes(format)) {
    const block = format === "DXT1" ? 8 : 16;
    const nx = Math.ceil(width/4), ny = Math.ceil(height/4); need(nx*ny*block);
    const dv = new DataView(data.buffer,data.byteOffset,data.byteLength);
    for (let by=0;by<ny;by++) for (let bx=0;bx<nx;bx++) {
      const off = (by*nx+bx)*block, co = off + (block === 8 ? 0 : 8);
      const a = dv.getUint16(co,true), b = dv.getUint16(co+2,true);
      const c0 = rgb565(a), c1 = rgb565(b), colors = [c0,c1];
      const mix = (x: number,y: number,d: number) => [0,1,2].map(i => Math.floor((c0[i]!*x+c1[i]!*y)/d)).concat(255);
      if (a > b || format !== "DXT1") colors.push(mix(2,1,3),mix(1,2,3));
      else colors.push(mix(1,1,2),[0,0,0,0]);
      const bits = dv.getUint32(co+4,true);
      const alphas = [data[off]!,data[off+1]!];
      if (format === "DXT5") {
        if (alphas[0]! > alphas[1]!) for (let i=1;i<=6;i++) alphas.push(Math.floor(((7-i)*alphas[0]!+i*alphas[1]!)/7));
        else { for (let i=1;i<=4;i++) alphas.push(Math.floor(((5-i)*alphas[0]!+i*alphas[1]!)/5)); alphas.push(0,255); }
      }
      for (let j=0;j<16;j++) {
        const x=bx*4+(j%4), y=by*4+(j>>2); if (x>=width || y>=height) continue;
        const c=colors[(bits >>> (j*2)) & 3]!.slice();
        if (format === "DXT3") c[3] = ((data[off+(j>>1)]! >> ((j&1)*4)) & 15)*17;
        if (format === "DXT5") {
          let idx=0; for (let k=0;k<3;k++) { const bit=j*3+k; idx |= ((data[off+2+(bit>>3)]! >> (bit&7)) & 1)<<k; }
          c[3] = alphas[idx]!;
        }
        out.set(c,(y*width+x)*4);
      }
    }
  } else throw new Error("Unsupported format " + format);
  return out;
}
const crcTable = Uint32Array.from({length:256},(_,n) => {
  let c=n; for(let i=0;i<8;i++) c=c&1 ? 0xedb88320^(c>>>1) : c>>>1; return c>>>0;
});
function chunk(type: string, data: Uint8Array) {
  const name=Buffer.from(type), body=Buffer.concat([name,data]); let crc=0xffffffff;
  for (const b of body) crc=crcTable[(crc^b)&255]!^(crc>>>8);
  const len=Buffer.alloc(4), tail=Buffer.alloc(4); len.writeUInt32BE(data.length); tail.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([len,body,tail]);
}
export function png(rgba: Uint8Array, width: number, height: number, size: number) {
  const scale=Math.min(1,size/Math.max(width,height));
  const w=Math.max(1,Math.round(width*scale)), h=Math.max(1,Math.round(height*scale));
  const rows=Buffer.alloc((w*4+1)*h);
  for (let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const i=(Math.floor(y*height/h)*width+Math.floor(x*width/w))*4;
    rows.set(rgba.subarray(i,i+4),y*(w*4+1)+1+x*4);
  }
  const hdr=Buffer.alloc(13); hdr.writeUInt32BE(w); hdr.writeUInt32BE(h,4); hdr[8]=8; hdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",hdr),chunk("IDAT",deflateSync(rows)),chunk("IEND",Buffer.alloc(0))]);
}
