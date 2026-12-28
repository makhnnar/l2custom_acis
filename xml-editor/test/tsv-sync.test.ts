import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TsvTable } from "../src/tsv.ts";
import { records, skillLevels, skillValue, type SyncRequest } from "../src/sync-model.ts";
import { syncContext, planSync, commitSync } from "../src/sync-service.ts";
import { writeTransaction, recoverTransactions } from "../src/transaction.ts";
import { parseExtra, serializeExtra } from "../src/extras.ts";
import { fields, xmlValue } from "../src/registry.ts";

const bytes = (s: string) => Buffer.from(s);
describe("TSV preservation", () => {
  test("CRLF, BOM, duplicate labels, trailing cells and Unicode round trip", () => {
    const source = Buffer.concat([Buffer.from([239,187,191]), bytes("tag\ttex\ttex\tlast\r\n2\té\t雪\t\r\n8\tx\ty\t")]);
    const table = new TsvTable(source, [0], ["tag"]);
    expect(table.bytes()).toEqual(source);
    expect(table.header).toEqual(["tag","tex","tex","last"]);
    expect(table.upsert([1], ["1","a","b",""])).toBe("insert");
    table.upsert([5], ["5","c","d",""]);
    table.upsert([10], ["10","e","f",""]);
    expect(table.rows.map(r => r.cells[0])).toEqual(["1","2","5","8","10"]);
    expect(table.remove([5])).toBe(true);
    expect(table.index().has("2")).toBe(true);
  });
  test("wide armor and original single-byte encoding", () => {
    const h = ["id", ...Array.from({length:331}, (_, i) => `slot${i}`)];
    const r = ["2", "é", ...Array(330).fill("")];
    const source = Buffer.from(h.join("\t")+"\n"+r.join("\t")+"\n", "latin1");
    expect(new TsvTable(source,[0],["id"]).bytes()).toEqual(source);
  });
  test("composite keys, duplicates, widths and update preservation", () => {
    const t = new TsvTable(bytes("id\tlvl\tx\n1\t1\ta\n1\t101\tb\n"), [0,1], ["id","lvl"]);
    t.upsert([1,2], ["1","2","c"]);
    expect(t.rows.map(r => r.cells[1])).toEqual(["1","2","101"]);
    expect(t.upsert([1,1], ["1","1","z"])).toBe("update");
    expect(() => new TsvTable(bytes("id\n1\n1\n"),[0],["id"])).toThrow();
    expect(() => new TsvTable(bytes("id\tx\n1\n"),[0],["id"])).toThrow();
  });
});
describe("skill and extras mapping", () => {
  test("base and enchant ranges, table and literal values, independent enchant values", () => {
    const el = records('<list><skill id="1" name="A" levels="2" enchantLevels1="2" enchantLevels2="1"><table name="#mp">5 7</table><table name="#ench">9 11</table><set name="mpConsume" val="#mp"/><set name="hitTime" val="1733"/><enchant1 name="mpConsume" val="#ench"/></skill></list>',"skills").get(1)!;
    expect(skillLevels(el)).toEqual([1,2,101,102,141]);
    expect(skillValue(el,"mpConsume",2)).toBe("7");
    expect(skillValue(el,"mpConsume",102)).toBe("11");
    expect(skillValue(el,"mpConsume",141)).toBe("7");
    expect(xmlValue(el,"hitTime",101)).toBe("1.733000");
  });
  test("positional extras escape values and preserve duplicate labels", () => {
    const e = {id:4, cells:[{table:"npcgrp" as const,column:10,header:"tex1[0]",value:'a&"b'}]};
    expect(parseExtra(serializeExtra(e),4)).toEqual(e);
    const f = fields("npcgrp", ["tag","class","mesh","cnt_tex1","tex1[0]","cnt_tex2","tex1[0]"]);
    expect(f.filter(x => x.header === "tex1[0]").map(x => x.column)).toEqual([4,6]);
  });
});

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(),"xml-sync-"));
  const roots = {system:join(dir,"system"), extras:join(dir,"extras"), journal:join(dir,"journal")};
  await mkdir(roots.system);
  const header = ["tag","id",...Array.from({length:18},(_,i)=>i===0?"icon[0]":i===17?"weight":`col${i}`)];
  const row = (id:number) => ["0",String(id),"icon.test",...Array(16).fill(""),"10"].join("\t");
  const group = header.join("\t")+"\r\n"+row(2)+"\r\n"+row(9)+"\r\n";
  for (const t of ["weapongrp","armorgrp","etcitemgrp"]) await writeFile(join(roots.system,t+".tsv"),t==="weapongrp"?group:header.join("\t")+"\r\n");
  await writeFile(join(roots.system,"itemname-e.tsv"),"id\tname\tdescription\n2\tOld\tkeep\n9\tOther\tuntouched\n");
  const xml = '<list><item id="2" type="Weapon" name="Old"><set name="weight" val="10"/></item></list>';
  const ctx = await syncContext(roots,"items/test.xml",xml);
  const request: SyncRequest = {path:"items/test.xml",content:xml.replace('name="Old"','name="New"'),version:"",versions:ctx.versions,extraVersions:ctx.extraVersions,extras:{}};
  return {dir,roots,xml,ctx,request};
}
describe("synchronization", () => {
  test("first save migrates client-only fields and preserves unrelated rows", async () => {
    const f = await fixture();
    try {
      const p = await planSync(f.roots,f.request,f.xml);
      expect(p.conflicts).toEqual([]);
      expect(p.changes).toContainEqual({table:"itemname-e",key:[2],action:"update"});
      await commitSync(f.roots,p.writes);
      const names = await readFile(join(f.roots.system,"itemname-e.tsv"),"utf8");
      expect(names).toContain("2\tNew\tkeep");
      expect(names).toContain("9\tOther\tuntouched");
      const extra = parseExtra(await readFile(join(f.roots.extras,"items/2.xml"),"utf8"),2);
      expect(extra.cells).toContainEqual({table:"itemname-e",column:2,header:"description",value:"keep"});
    } finally { await rm(f.dir,{recursive:true,force:true}); }
  });
  test("texture override round trips through extras without changing other cells", async () => {
    const f=await fixture();
    try {
      f.request.content=f.xml;
      f.request.extras[2]={id:2,cells:[{table:"weapongrp",column:2,header:"icon[0]",value:"icon.NewTexture"}]};
      const plan=await planSync(f.roots,f.request,f.xml);
      expect(plan.conflicts).toEqual([]);
      await commitSync(f.roots,plan.writes);
      const table=await readFile(join(f.roots.system,"weapongrp.tsv"),"utf8");
      expect(table).toContain("0\t2\ticon.NewTexture");
      expect(table).toContain("0\t9\ticon.test");
      const extra=parseExtra(await readFile(join(f.roots.extras,"items/2.xml"),"utf8"),2);
      expect(extra.cells).toContainEqual({table:"weapongrp",column:2,header:"icon[0]",value:"icon.NewTexture"});
    } finally { await rm(f.dir,{recursive:true,force:true}); }
  });
  test("client-only override, conflict detection and targeted deletion", async () => {
    const f = await fixture();
    try {
      f.request.content = f.xml;
      f.request.extras[2] = {id:2,cells:[{table:"itemname-e",column:2,header:"description",value:"Edited"}]};
      const p = await planSync(f.roots,f.request,f.xml);
      await commitSync(f.roots,p.writes);
      expect(await readFile(join(f.roots.system,"itemname-e.tsv"),"utf8")).toContain("2\tOld\tEdited");
      expect((await planSync(f.roots,f.request,f.xml)).conflicts.length).toBeGreaterThan(0);
      const ctx = await syncContext(f.roots,f.request.path,f.xml);
      const del = await planSync(f.roots,{...f.request, content:"<list/>",versions:ctx.versions,extraVersions:ctx.extraVersions,extras:{}},f.xml);
      await commitSync(f.roots,del.writes);
      expect(await readFile(join(f.roots.system,"itemname-e.tsv"),"utf8")).toContain("9\tOther\tuntouched");
    } finally { await rm(f.dir,{recursive:true,force:true}); }
  });
  test("new rows require donors and collisions are rejected", async () => {
    const f = await fixture();
    try {
      const content = f.xml.replace("</list>",'<item id="5" type="Weapon" name="Added"/></list>');
      await expect(planSync(f.roots,{...f.request,content},f.xml)).rejects.toThrow("donor");
      const p = await planSync(f.roots,{...f.request,content,extras:{5:{id:5,donors:{"itemname-e":[2],weapongrp:[2]},cells:[]}}},f.xml);
      expect(p.changes).toContainEqual({table:"weapongrp",key:[5],action:"insert"});
      await expect(planSync(f.roots,{...f.request,content:content.replace('id="5"','id="9"'),extras:{9:{id:9,cells:[]}}},f.xml)).rejects.toThrow("collision");
    } finally { await rm(f.dir,{recursive:true,force:true}); }
  });
  test("failed multi-file writes roll back and journal recovery is idempotent", async () => {
    const dir = await mkdtemp(join(tmpdir(),"xml-txn-"));
    try {
      const a=join(dir,"a"), b=join(dir,"b"), journal=join(dir,"journal");
      await writeFile(a,"old");
      await expect(writeTransaction(journal,new Map([[a,bytes("new")],[b,bytes("created")]]),i=>{if(i===1) throw Error("interrupted");})).rejects.toThrow();
      expect(await readFile(a,"utf8")).toBe("old");
      await expect(readFile(b)).rejects.toThrow();
      const j=join(journal,"interrupted");
      await mkdir(j,{recursive:true});
      await writeFile(join(j,"backup-0"),"original");
      await writeFile(join(j,"manifest.json"),JSON.stringify([{path:a,backup:"backup-0",stage:a+".stage"}]));
      await recoverTransactions(journal); await recoverTransactions(journal);
      expect(await readFile(a,"utf8")).toBe("original");
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
});

describe("migration boundaries", () => {
  test("ID migration moves managed keys and rejects shared IDs", async () => {
    const f = await fixture();
    try {
      const request = {...f.request, content:f.xml.replace('id="2"','id="5"'), migrations:{2:5}};
      await expect(planSync(f.roots,request,f.xml,new Set([2]))).rejects.toThrow("shared");
      const p = await planSync(f.roots,request,f.xml);
      expect(p.changes).toContainEqual({table:"weapongrp",key:[2],action:"delete"});
      expect(p.changes).toContainEqual({table:"weapongrp",key:[5],action:"insert"});
      await commitSync(f.roots,p.writes);
      expect(await readFile(join(f.roots.system,"itemname-e.tsv"),"utf8")).toContain("5\tOld\tkeep");
    } finally { await rm(f.dir,{recursive:true,force:true}); }
  });
  test("ambiguous item groups require a choice and preserve other groups", async () => {
    const f = await fixture();
    try {
      await writeFile(join(f.roots.system,"armorgrp.tsv"),await readFile(join(f.roots.system,"weapongrp.tsv")));
      const ctx = await syncContext(f.roots,f.request.path,f.xml);
      const request = {...f.request, versions:ctx.versions, extraVersions:ctx.extraVersions};
      await expect(planSync(f.roots,request,f.xml)).rejects.toThrow("Ambiguous");
      const p = await planSync(f.roots,{...request,extras:{2:{id:2,group:"weapongrp",cells:[]}}},f.xml);
      expect(p.changes.some(c=>c.table==="armorgrp")).toBe(false);
    } finally { await rm(f.dir,{recursive:true,force:true}); }
  });
  test("skill expansion and reduction preserve independent descriptions and unrelated levels", async () => {
    const dir = await mkdtemp(join(tmpdir(),"skill-sync-"));
    const roots = {system:dir,extras:join(dir,"extras"),journal:join(dir,"journal")};
    try {
      await writeFile(join(dir,"skillgrp.tsv"),"skill_id\tskill_level\toper_type\tmp_consume\tcast_range\tcast_style\thit_time\ticon_name\r\n1\t1\t0\t5\t0\t0\t1.000000\ticon.a\r\n1\t101\t0\t6\t0\t0\t1.000000\ticon.a\r\n8\t1\t0\t1\t0\t0\t1.000000\ticon.b\r\n");
      await writeFile(join(dir,"skillname-e.tsv"),"id\tlevel\tname\tdescription\r\n1\t1\tA\tbase\r\n1\t101\tA\tenchanted\r\n8\t1\tB\tother\r\n");
      const xml = '<list><skill id="1" name="A" levels="1" enchantLevels1="1"><set name="mpConsume" val="5"/></skill></list>';
      const ctx = await syncContext(roots,"skills/a.xml",xml);
      const request: SyncRequest = {path:"skills/a.xml",content:xml.replace('levels="1"','levels="2"'),version:"",versions:ctx.versions,extraVersions:ctx.extraVersions,
        extras:{1:{id:1,donors:{skillgrp:[1,1],"skillname-e":[1,1]},cells:[{table:"skillname-e",level:2,column:3,header:"description",value:"second"}]}}};
      const p = await planSync(roots,request,xml);
      await commitSync(roots,p.writes);
      const names = await readFile(join(dir,"skillname-e.tsv"),"utf8");
      expect(names).toContain("1\t2\tA\tsecond\r\n1\t101\tA\tenchanted");
      const ctx2 = await syncContext(roots,"skills/a.xml",request.content);
      const p2 = await planSync(roots,{...request,content:xml,versions:ctx2.versions,extraVersions:ctx2.extraVersions,extras:{}},request.content);
      expect(p2.changes).toContainEqual({table:"skillname-e",key:[1,2],action:"delete"});
      await commitSync(roots,p2.writes);
      expect(await readFile(join(dir,"skillname-e.tsv"),"utf8")).toContain("8\t1\tB\tother");
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
  test("NPC join uses tag and duplicate texture positions independently", async () => {
    const dir = await mkdtemp(join(tmpdir(),"npc-sync-"));
    const roots = {system:dir,extras:join(dir,"extras"),journal:join(dir,"journal")};
    try {
      await writeFile(join(dir,"npcgrp.tsv"),"tag\tclass\tmesh\tcnt_tex1\ttex1[0]\tcnt_tex2\ttex1[0]\n3\tClass\tMesh\t1\tA\t1\tB\n9\tOther\tOther\t0\t\t0\t\n");
      const xml = '<list><npc id="3" name="NPC"/></list>';
      const ctx = await syncContext(roots,"npcs/a.xml",xml);
      const p = await planSync(roots,{path:"npcs/a.xml",content:xml,version:"",versions:ctx.versions,extraVersions:ctx.extraVersions,
        extras:{3:{id:3,cells:[{table:"npcgrp",column:6,header:"tex1[0]",value:"C"}]}}},xml);
      await commitSync(roots,p.writes);
      expect(await readFile(join(dir,"npcgrp.tsv"),"utf8")).toContain("3\tClass\tMesh\t1\tA\t1\tC");
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
});

describe("explicit client choices", () => {
  test("type migration requires a group choice and donor", async () => {
    const f = await fixture();
    try {
      await writeFile(join(f.roots.system,"armorgrp.tsv"),await readFile(join(f.roots.system,"weapongrp.tsv")));
      // Use a separate donor key so the migrated key does not collide.
      const armor = await readFile(join(f.roots.system,"armorgrp.tsv"),"utf8");
      await writeFile(join(f.roots.system,"armorgrp.tsv"),armor.replace("0\t2\t","0\t7\t"));
      const ctx = await syncContext(f.roots,f.request.path,f.xml);
      const request = {...f.request,content:f.xml.replace('type="Weapon"','type="Armor"'),
        versions:ctx.versions,extraVersions:ctx.extraVersions};
      await expect(planSync(f.roots,request,f.xml)).rejects.toThrow("group");
      const p = await planSync(f.roots,{...request,extras:{2:{id:2,group:"armorgrp",donors:{armorgrp:[7]},cells:[]}}},f.xml);
      expect(p.changes).toContainEqual({table:"weapongrp",key:[2],action:"delete"});
      expect(p.changes).toContainEqual({table:"armorgrp",key:[2],action:"insert"});
      expect(p.changes.some(c=>c.table==="itemname-e" && c.action==="delete")).toBe(false);
    } finally { await rm(f.dir,{recursive:true,force:true}); }
  });
  test("explicit XML overrides survive later XML edits", async () => {
    const f = await fixture();
    try {
      const p = await planSync(f.roots,{...f.request,extras:{2:{id:2,cells:[
        {table:"itemname-e",column:1,header:"name",value:"Client name"}]}}},f.xml);
      await commitSync(f.roots,p.writes);
      const ctx = await syncContext(f.roots,f.request.path,f.request.content);
      const p2 = await planSync(f.roots,{...f.request,content:f.request.content.replace('name="New"','name="Later"'),
        versions:ctx.versions,extraVersions:ctx.extraVersions,extras:{}},f.request.content);
      await commitSync(f.roots,p2.writes);
      expect(await readFile(join(f.roots.system,"itemname-e.tsv"),"utf8")).toContain("2\tClient name\tkeep");
    } finally { await rm(f.dir,{recursive:true,force:true}); }
  });
  test("rejects edited texture counts while preserving legacy counts", async () => {
    const dir = await mkdtemp(join(tmpdir(),"npc-count-"));
    const roots = {system:dir,extras:join(dir,"extras"),journal:join(dir,"journal")};
    try {
      await writeFile(join(dir,"npcgrp.tsv"),"tag\tclass\tmesh\tcnt_tex1\ttex1[0]\ttex1[1]\n3\tClass\tMesh\t1\t\t\n");
      const xml = '<list><npc id="3" name="NPC"/></list>';
      const ctx = await syncContext(roots,"npcs/a.xml",xml);
      const request: SyncRequest = {path:"npcs/a.xml",content:xml,version:"",versions:ctx.versions,
        extraVersions:ctx.extraVersions,extras:{3:{id:3,cells:[{table:"npcgrp",column:3,header:"cnt_tex1",value:"2"}]}}};
      await expect(planSync(roots,request,xml)).rejects.toThrow("count");
      request.extras[3] = {id:3,cells:[{table:"npcgrp",column:1,header:"class",value:"New"}]};
      expect((await planSync(roots,request,xml)).changes).toContainEqual({table:"npcgrp",key:[3],action:"update"});
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
});

test("Form and XML Code drafts produce identical sync previews and writes", async () => {
  const f = await fixture();
  try {
    const { DocumentDraft } = await import("../src/draft.ts");
    const { updateRecordAttribute } = await import("../src/forms/families.ts");
    const form = new DocumentDraft(), code = new DocumentDraft();
    const file = { path: f.request.path, content: f.xml, version: "", modifiedAt: "" };
    form.open(file); code.open(file);
    form.setMode("form");
    form.updateContent(updateRecordAttribute(f.xml, records(f.xml,"items").get(2)!, "name", "New"));
    code.setMode("code");
    code.updateContent(f.xml.replace('name="Old"', 'name="New"'));
    form.setMode("code"); code.setMode("form");
    const a = await planSync(f.roots,{...f.request,content:form.content},f.xml);
    const b = await planSync(f.roots,{...f.request,content:code.content},f.xml);
    expect(a.changes).toEqual(b.changes);
    expect(a.writes).toEqual(b.writes);
    // A preview alone leaves the fixture unchanged.
    expect(await readFile(join(f.roots.system,"itemname-e.tsv"),"utf8")).toContain("2\tOld");
    await commitSync(f.roots,b.writes);
    expect(await readFile(join(f.roots.system,"itemname-e.tsv"),"utf8")).toContain("2\tNew\tkeep");
  } finally { await rm(f.dir,{recursive:true,force:true}); }
});

test("item sync looks up id by header even when tag and id positions change", async () => {
  const f = await fixture();
  try {
    const path = join(f.roots.system, "weapongrp.tsv");
    const source = await readFile(path, "utf8");
    const swapped = source.split("\r\n").map(line => {
      if (!line) return line;
      const cells = line.split("\t");
      [cells[0], cells[1]] = [cells[1]!, cells[0]!];
      return cells.join("\t");
    }).join("\r\n");
    await writeFile(path, swapped);
    const ctx = await syncContext(f.roots, f.request.path, f.xml);
    expect(ctx.rows.weapongrp?.["2"]?.slice(0, 2)).toEqual(["2", "0"]);
    const request = {...f.request, versions:ctx.versions, extraVersions:ctx.extraVersions,
      content:f.xml.replace('val="10"', 'val="12"')};
    const plan = await planSync(f.roots, request, f.xml);
    await commitSync(f.roots, plan.writes);
    const table = await readFile(path, "utf8");
    expect(table).toContain("2\t0\ticon.test");
    expect(table).toContain("\t12\r\n");
    expect(table).toContain("9\t0\ticon.test");
  } finally { await rm(f.dir,{recursive:true,force:true}); }
});
