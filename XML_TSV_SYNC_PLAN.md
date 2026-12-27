# XML editor and TSV synchronization plan

## Goal

Extend the XML editor so editing an item, skill or NPC can also edit its client data. Keep server fields in the existing XML and client-only fields in per-record extras under `src/main/resources/extras/xml/`. Generate the necessary changes to `src/main/resources/system/*.tsv` from both sources on save. Keep direct TSV editing out of the normal workflow.

## 1. Define ownership and keys

- Add `extras/xml/items/<id>.xml`, `skills/<id>.xml` and `npcs/<id>.xml` with a versioned, documented schema. Store only client-only values and explicit overrides, grouped by destination table. Keep skill values keyed by level, including enchant levels. Use column positions plus expected header labels for duplicate names and indexed slots.
- Define a field registry per table: key columns, expected headers, editable fields, XML sources, conversions, defaults and validation. Mark each field as XML-derived, extras-only or unknown/preserved. Share the registry between the form and row builder.
- Items use one shared `itemname-e` row and the appropriate `weapongrp`, `armorgrp` or `etcitemgrp` row. Treat XML type as the proposed group, inspect existing rows across all three groups, and require an explicit choice for ambiguous legacy records. Never assume names or textures belong to a single common group.
- Skills use (ID, level) in both skill tables. Follow `DocumentSkill` base and enchant numbering and table expansion, including gaps. NPCs join `npcgrp.tag` to XML ID. Leave quest and entry-event tables outside the initial scope until their relationships are established.
- Map only verified fields. Names and weight are candidates; enum codes, unit conversions and client combat display values need explicit mappings. Do not infer client stats from similarly named XML values.

## 2. Build the data layer

- Implement a TSV reader/writer that preserves literal tabs, trailing empty cells, original encoding, line endings, headers and untouched rows. Validate widths and detect duplicate keys. Preserve duplicate header positions and unknown values.
- Index rows by table key and XML records by ID. Read existing client rows into the editor as a migration view when extras are absent. On first save, persist client-only values into extras without discarding unknown columns. Avoid a bulk rewrite or mass migration.
- For new records, allow a compatible donor row or explicit template. Copy unknown fields and texture slots only with a visible donor choice; validate required assets, count fields and defaults. Reject incomplete rows rather than silently inventing values.
- Build a change set from the original and edited XML plus extras. Insert new rows in numeric ID order, then numeric level for skills. Inspect existing ordering first and insert relative to keys without globally reordering unrelated rows. Update matching rows in place. Delete only the explicitly removed record's managed keys, with a preview of affected tables. Preserve unrelated client-only rows.
- Handle ID changes, item group changes and skill level reductions as explicit migrations with collision checks and a preview. Detect shared or ambiguous keys before deleting any rows.

## 3. Integrate the form

- Extend the existing items, skills and NPC forms with a Client data section. Show source badges for XML, derived values and extras. Keep XML-owned fields editable in their existing controls and display their resulting client values where useful.
- Group item client fields into shared name data and type-specific appearance. Provide texture, mesh, icon and sound slots with their associated counts. Provide skill level selection and level-specific descriptions and overrides. Show NPC appearance separately from server stats.
- Keep unverified fields preserved by default in an advanced positional view. Add missing-row and conflict indicators, a donor selector for new rows, and a preview of insertions, updates and deletions.
- Keep a combined draft for XML and extras. Refresh derived values as XML changes in either Code or Form mode. Warn about unsaved changes when switching files. Do not overwrite explicit client overrides with recalculated values.

## 4. Save and recovery

- Add a server-side synchronization endpoint accepting XML content, extras changes and original versions. Compute and validate the change set on the server. Keep the existing XML-only save behavior available for unsupported families.
- Check versions of every affected XML, extras and TSV file before writing. On conflict, return the affected paths and preserve the draft for review. Serialize overlapping saves within the editor.
- Stage validated output and use a recoverable multi-file write with a journal or backups and rollback on failure. Show the full change preview before committing destructive changes. Update the editor index only after a successful save.
- Provide an optional dry-run preview and report changed paths and keys. Leave client packaging and distribution to the existing workflow.

## 5. Verification and rollout

1. Test TSV round trips with CRLF, empty trailing cells, duplicate headers, wide armor rows and non-ASCII text.
2. Test numeric insertion before, between and after existing IDs, composite skill keys, duplicate collisions, update preservation and targeted deletion.
3. Test shared item names, type changes, ambiguous legacy groups, missing donor data and texture count validation.
4. Test skill base and enchant ranges, literal and table values, level changes and independent descriptions. Test NPC ID joins and positional texture fields.
5. Test first-save migration, XML-only changes, client-only changes, overrides, disk conflicts and interrupted writes using temporary fixtures.
6. Roll out items first, then skills and NPCs. Validate a small sample against actual client assets and the project's client packaging process before enabling broad use.

## Acceptance criteria

A user can create, edit and delete supported XML records through the editor, edit client-only values in the same form, and save consistent extras and TSV rows in numeric key order. Existing unrelated records, unknown columns and file formatting survive unchanged. Ambiguous mappings and incomplete data are visible before saving. Automated tests cover round trips, key expansion, deletion scope and recovery.
