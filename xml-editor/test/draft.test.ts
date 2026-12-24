import { describe, expect, test } from "bun:test";
import { DocumentDraft } from "../src/draft.ts";

describe("DocumentDraft", () => {
  test("tracks dirty state across edits, mode switches, and saves", () => {
    const draft = new DocumentDraft();
    expect(draft.dirty).toBe(false);
    expect(draft.mode).toBe("code");

    draft.open({
      path: "armorSets.xml",
      content: "<list/>",
      version: "v1",
      modifiedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(draft.dirty).toBe(false);

    draft.setMode("form");
    expect(draft.mode).toBe("form");
    expect(draft.dirty).toBe(false);

    draft.updateContent("<list><armorset name='Test'/></list>");
    expect(draft.dirty).toBe(true);

    draft.setMode("code");
    expect(draft.content).toBe("<list><armorset name='Test'/></list>");
    expect(draft.dirty).toBe(true);

    draft.markSaved("v2", "2026-01-01T00:01:00.000Z");
    expect(draft.dirty).toBe(false);
    expect(draft.opened?.version).toBe("v2");

    draft.close();
    expect(draft.opened).toBeNull();
    expect(draft.dirty).toBe(false);
  });
});
