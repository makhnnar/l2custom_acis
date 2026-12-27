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
