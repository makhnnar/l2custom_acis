import { expect, test } from "bun:test";
import { nextDetailSide } from "../src/forms/detail-tabs.ts";
import { effectiveRow, rowChanges } from "../src/tsv-row-view.ts";
import { keyColumns, records } from "../src/sync-model.ts";
import { TsvTable } from "../src/tsv.ts";

test("detail tabs support arrows and boundary keys", () => {
  expect(nextDetailSide("server", "ArrowRight")).toBe("client");
  expect(nextDetailSide("client", "ArrowLeft")).toBe("server");
  expect(nextDetailSide("client", "Home")).toBe("server");
  expect(nextDetailSide("server", "End")).toBe("client");
  expect(nextDetailSide("server", "Tab")).toBeNull();
});

test("row adapter preserves positions, fixed keys and explicit overrides", () => {
  const xml = '<list><item id="2" name="New"/></list>';
  const el = records(xml,"items").get(2)!;
  const old = records(xml.replace("New","Old"),"items").get(2)!;
  const header = ["id","name","desc","desc",""];
  const base = ["2","Old","a","b",""];
  const row = effectiveRow("itemname-e",header,base,[2],el,[],undefined,old);
  expect(row).toEqual(["2","New","a","b",""]);
  const edits = rowChanges("itemname-e",header,row,"2\tNew\ta\tchanged\t");
  expect(edits).toEqual([{table:"itemname-e",column:3,header:"desc",value:"changed"}]);
  expect(effectiveRow("itemname-e",header,base,[2],el,
    [{table:"itemname-e",column:1,header:"name",value:"Override"}],undefined,old)[1]).toBe("Override");
  expect(() => rowChanges("itemname-e",header,row,"3\tNew\ta\tb\t")).toThrow("Key");
  expect(() => rowChanges("itemname-e",header,row,"2\tNew")).toThrow("columns");
  expect(() => rowChanges("itemname-e",header,row,"2\tNew\ta\nb\tb\t")).toThrow();
  expect(() => effectiveRow("itemname-e",header,[],[2],el,[])).toThrow("Missing");
});

test("skill row keys and XML values follow selected enchant level", () => {
  const el = records('<list><skill id="7" levels="2" enchantLevels1="1"><set name="mpConsume" val="5"/></skill></list>',"skills").get(7)!;
  const header = ["skill_id","skill_level","other","mp_consume","x","y","hit_time"];
  const row = effectiveRow("skillgrp",header,["7","101","","1","","",""],[7,101],el,[],101);
  expect(row[3]).toBe("5");
  expect(rowChanges("skillgrp",header,row,row.join("\t").replace("\t5\t","\t8\t"),101)[0]?.level).toBe(101);
  expect(() => rowChanges("skillgrp",header,row,row.join("\t").replace("101","102"),101)).toThrow("Key");
});

test("GRP rows resolve named ID columns independently of their positions", () => {
  for (const table of ["weapongrp", "armorgrp", "etcitemgrp"] as const) {
    const header = ["tag", "weight", "id", ...Array.from({length: 17}, (_, i) => `other${i}`)];
    expect(keyColumns(table, header)).toEqual([2]);
    const cells = ["0", "10", "42", ...Array(17).fill("")];
    const t = new TsvTable(Buffer.from(header.join("\t") + "\n" + cells.join("\t") + "\n"), [1], ["id"]);
    expect(t.index().get("42")?.cells[0]).toBe("0");
    const el = records('<list><item id="43" type="Weapon"><set name="weight" val="15"/></item></list>',"items").get(43)!;
    const row = effectiveRow(table, header, cells, [43], el, []);
    expect(row.slice(0, 3)).toEqual(["0", "15", "43"]);
    expect(() => rowChanges(table, header, row, row.join("\t").replace("43", "44"))).toThrow("Key");
  }
  expect(keyColumns("skillgrp", ["skill_level", "tag", "skill_id"])).toEqual([2, 0]);
  expect(() => keyColumns("weapongrp", ["tag", "skill_id"])).toThrow("id");
  expect(() => keyColumns("armorgrp", ["id", "id"])).toThrow("id");
});
