import { expect, test } from "bun:test";
import { ClientDataDraft } from "../src/client-data.ts";
test("texture cell overrides retain table, column, header and skill level",()=>{
  const draft=new ClientDataDraft();
  draft["setCell"](7,"skillgrp",101,10,"icon_name","icon.first");
  draft["setCell"](7,"skillgrp",102,10,"icon_name","icon.second");
  draft["setCell"](7,"skillgrp",101,10,"icon_name","icon.updated");
  expect(draft.dirty).toBe(true);
  expect(draft.edits[7]!.cells).toEqual([
    {table:"skillgrp",level:102,column:10,header:"icon_name",value:"icon.second"},
    {table:"skillgrp",level:101,column:10,header:"icon_name",value:"icon.updated"},
  ]);
});

test("item requests select the XML type group for edited records", () => {
  const draft = new ClientDataDraft();
  draft["path"] = "items/test.xml";
  draft.context = { versions: {}, extraVersions: {}, extras: {
    2: { id: 2, group: "weapongrp", cells: [] }
  }, headers: {}, rows: {} };
  const original = '<list><item id="2" type="Weapon"/><item id="3" type="EtcItem"/></list>';
  const content = original.replace('type="Weapon"', 'type="Armor"');
  const request = draft.request(content, "", true, original);
  expect(request.extras[2]?.group).toBe("armorgrp");
  expect(request.extras[3]).toBeUndefined();
  expect(draft.dirty).toBe(false);
});
