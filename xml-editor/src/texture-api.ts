import type { Texture } from "./utx/texture.ts";
export type TextureMeta = Omit<Texture,"offset"|"size"|"palette"> & { packageId: string; referenceCheck: string; packageReference?: string };
export type PackageSummary = { id: string; name: string; count: number; error?: string };
export type TextureRoot = { id: number; path: string; files: string[]; error?: string };
async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response=await fetch(url,{method,headers:body ? {"Content-Type":"application/json"} : undefined,
    body:body ? JSON.stringify(body) : undefined});
  const data=await response.json();
  if (!response.ok) throw new Error(data.error ?? "Texture request failed");
  return data as T;
}
export const textureApi = {
  packages: () => call<{packages:PackageSummary[]}>("/api/textures/packages"),
  roots: () => call<{roots:TextureRoot[]}>("/api/textures/roots"),
  register: (files: {root:number;file:string}[]) => call<{packages:PackageSummary[]}>("/api/textures/packages","POST",{files}),
  refresh: (id:string) => call<PackageSummary>("/api/textures/packages/"+id+"/refresh","POST"),
  remove: (id:string) => call<{removed:boolean}>("/api/textures/packages/"+id,"DELETE"),
  search: (q:string, pkg="", cursor=0, exact=false) => call<{textures:TextureMeta[];total:number;next:number|null}>(
    "/api/textures?"+new URLSearchParams({q,package:pkg,cursor:String(cursor),limit:"60",exact:String(exact)})),
  preview: (t:TextureMeta,size:number) => "/api/textures/"+t.packageId+"-"+t.id+"/preview?size="+size,
};
