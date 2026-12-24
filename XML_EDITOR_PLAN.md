# XML Editor Improvement Plan

## Goal

Make the local XML editor easier to use without taking away direct XML editing,
fix the file-selection layout defect, and make the editor maintainable and
testable as its capabilities grow.

The Code and Form experiences must edit the same document draft. Users should
be able to choose the interface that suits the task, switch between them
without losing changes, and continue to save through the existing guarded file
API.

## Current state and constraints

- The editor lives in `xml-editor/`. Its browser behavior is concentrated in
  `src/client.ts`; `src/server.ts` is already a separate server entry point.
- `src/index.html` contains both the empty welcome state and the editor
  workspace. Opening a file sets the welcome element's `hidden` property.
- `src/styles.css` explicitly sets `.empty-state` to `display: flex`, but does
  not explicitly suppress that display when the element is hidden. This can
  override the browser's default hidden styling and leave the welcome state
  visible after a file is selected.
- The editor currently stores edits as source text in a textarea. Browser
  `DOMParser` validation is used, but there is no structured editing model.
- XML shapes vary: for example, item records have nested property and stat
  elements, NPCs have stats and skills, and teleport files contain groups of
  location records. Some records also carry comments and formatting that
  should not be casually rewritten.
- `xml-editor/package.json` has development and start scripts, but no test
  script or test suite. The editor is currently dependency-free and uses Bun.
- The server checks file paths and content hashes before saving. These
  safeguards, existing keyboard actions, completions, and code-editing behavior
  must remain intact.

## Phase 1 — Fix the file-selection and empty-state layout

### Work

1. Make hidden-state styling explicit for the welcome panel, following the
   existing explicit hidden rule for the editor workspace.
2. Verify the empty state is shown only when no document is open and the
   workspace is shown when a document is selected.
3. Check the same transitions after refreshing the file list, when the
   selected file disappears, and when opening a different file.
4. Check desktop and narrow viewport layouts so the fix does not introduce
   unwanted scrolling or hide the file browser.

### Acceptance criteria

- Selecting a file leaves the editor visible without the welcome panel below
  or alongside it.
- The welcome panel remains usable before a file is opened and returns if the
  open file is no longer available.
- Switching files and refreshing preserve the current unsaved-change
  confirmation behavior.

## Phase 2 — Establish test seams and split code by responsibility

### Work

1. Add a test script using Bun's built-in test runner; do not add a test
   framework unless a demonstrated test requirement cannot be covered without
   one.
2. Before moving code, add focused tests around pure, behavior-critical
   functions that can be isolated without a browser, such as XML validation
   results, reference matching, and serialization or source updates when that
   work begins.
3. Split the client into cohesive modules. A proposed responsibility boundary
   is:
   - shared editor and document types;
   - file and index API access;
   - document draft and dirty/save state;
   - file-tree and document UI rendering;
   - code-editor behavior, cursor, and line display;
   - completions and reference lookup;
   - XML parsing and validation;
   - application event wiring and startup.
4. Keep a small browser entry module that connects these pieces. Keep server
   startup separate, and extract server-side file catalog, index construction,
   file operations, or route handlers only where doing so creates a clear,
   testable responsibility.
5. Preserve current save conflict detection and error reporting; avoid
   restructuring unrelated game-server code.

### Acceptance criteria

- The editor has clear modules with one primary responsibility apiece rather
  than a single client module owning all UI and editor behavior.
- Tests run through a documented package script and cover extracted
  behavior—not implementation details or trivial accessors.
- Existing file browsing, open/save/reload, completions, references, keyboard
  shortcuts, and malformed-XML code editing continue to work.

## Phase 3 — Design a shared document model and add Code/Form mode switching

### Work

1. Add an accessible mode switch in the editor workspace with **Code** and
   **Form** choices. Code mode remains available for every XML file.
2. Introduce a document draft/state model that both modes read and update.
   Mode changes must not discard edits, reset the selected file, or change the
   existing unsaved-state and save behavior.
3. Decide and test a format-preserving XML editing strategy before implementing
   forms. Avoid parsing and serializing the entire file through a normalizing
   serializer unless tests demonstrate that comments, unknown elements,
   ordering, and formatting are preserved. Prefer targeted source-span edits
   or a demonstrably lossless representation for fields changed by a form.
4. Define safe behavior for malformed or unsupported XML:
   - Code mode stays usable.
   - Form mode explains why it cannot edit the current document and does not
     silently replace or discard source content.
   - Existing ability to save malformed source while editing in Code mode is
     retained unless a separate behavior change is approved.
5. Reuse the current file version/hash protection when saving changes from
   either mode; do not create a second save path.

### Acceptance criteria

- Code and Form modes operate on one draft; unsaved edits survive mode
   switching in both directions.
- Dirty state, save enablement, save confirmation, reload, and external-change
   conflict handling remain consistent across modes.
- A form edit does not alter unrelated comments, fields, ordering, or source
   formatting in covered round-trip cases.
- Unsupported or malformed documents are not presented as successfully
   editable forms.

## Phase 4 — Deliver structured forms incrementally

### Work

1. Inventory XML file families and identify the first useful form targets.
   Prioritize based on common editing tasks and achievable coverage rather than
   trying to create bespoke forms for every file at once.
2. Begin with a small pilot spanning distinct shapes—for example, a simple
   list of records and one nested entity family such as items or NPCs. Confirm
   the pilot before expanding coverage.
3. Use human-readable labels and suitable controls: text fields for names,
   numeric fields for numeric values, checkboxes for booleans, and dropdowns
   for known enumerated values. Where values are open-ended, allow custom
   values rather than forcing an incomplete choice list.
4. For nested/repeating data, provide clear add, edit, and remove actions.
   Keep identity and parent/child relationships visible so users can tell
   which record they are changing.
5. Display the selected record and its fields in a navigable form. Do not
   require users to infer XML tag structure just to locate common values.
6. Clearly mark unsupported sections or fields and retain them unchanged.
   Provide a direct route back to Code mode at all times.
7. Expand support to additional file families based on the inventory and
   feedback from the pilot.

### Acceptance criteria

- Users can complete the supported pilot editing tasks using controls rather
  than editing XML text.
- Form edits are reflected in Code mode and can be saved through the existing
  save flow.
- Add/edit/remove operations produce valid structure for supported cases and
  do not drop unsupported content.
- The UI clearly communicates which documents or sections have structured
  form support.

## Phase 5 — Regression coverage, documentation, and release checks

### Work

1. Add focused unit tests for document parsing/source updates, form conversion,
   mode synchronization, validation, and error cases.
2. Run an end-to-end browser smoke check for the original selection layout
   defect, file switching, Code/Form switching, dirty state, and saving.
3. Include cases for malformed XML, unsupported fields, comments, repeated
   children, and a file changed on disk while the editor has a draft.
4. Update `xml-editor/README.md` with the test command, mode behavior,
   supported form families, fallback behavior, and guidance for adding a new
   form.
5. Run the existing relevant checks and inspect the final diff for unrelated
   changes.

### Acceptance criteria

- The targeted test suite and browser smoke checks pass.
- The original UI defect and the core Code/Form workflows are covered by
  repeatable checks.
- Documentation describes what is supported and what remains Code-only.

## Execution order and decision points

- Phase 1 is a small, independent UI fix and can be completed first.
- Phase 2 should establish testable boundaries before adding the larger
  document model and form behaviors.
- Phase 3 must settle the format-preservation approach before forms are allowed
  to modify source; this is the primary technical risk.
- Phase 4 should start with an explicitly chosen pilot instead of claiming
  universal form support. The XML family inventory and pilot results determine
  the order of later forms.
- Phase 5 runs throughout implementation as focused regression tests are added,
  then closes with broader end-to-end checks and documentation.

## Follow-up — Recognize repeated XML structures beyond the current allowlist

### Problem and evidence

Form detection currently parses XML, requires a `<list>` root, and then
recognizes only a fixed set of filenames and directories. A structurally
regular file outside that allowlist therefore falls back to Code mode even
when it contains clear repeated records. The existing CST already exposes
element names, attributes, child elements, and source spans, so the principal
gap is form discovery and rendering rather than basic tree parsing.

The following files illustrate distinct unsupported shapes:

- `src/main/resources/data/xml/buyLists.xml`: repeated `<buyList id npcId>`
  records, each with repeated `<product id price>` children. This is the
  primary nested-list pilot.
- `src/main/resources/data/xml/instantTeleports.xml`: repeated
  `<telPosList npcId>` groups containing `<loc x y z>` children. Its structure
  resembles the supported `teleports.xml` family, but detection currently
  matches the exact filename `teleports.xml`.
- `src/main/resources/data/xml/bufferSkills.xml`: repeated `<category type>`
  groups with `<buff id desc>` children.
- `src/main/resources/data/xml/summonItems.xml`: a flat list of
  `<item id npcId summonType>` records, with comments that must be preserved.
- `src/main/resources/data/xml/recipes.xml`: repeated `<recipe>` records, but
  attributes such as `material` contain encoded lists. Such values must not be
  mistaken for ordinary scalar fields or silently decomposed without a
  dedicated definition.

### Work

1. Separate structural candidate discovery from semantic form-family
   selection. Inspect repeated sibling elements, their attribute sets, and
   repeated child elements. Treat paths and filenames as hints, not the sole
   criterion for whether a form can be rendered.
2. Introduce a small declarative form descriptor for known semantics:
   record element, field labels and types, child collections, default values,
   and known reference kinds. Prefer explicit descriptors when field meaning
   matters; do not infer item/NPC/skill references from an `id` name alone.
3. For high-confidence repeated-record shapes without a dedicated descriptor,
   provide a conservative generic form. Infer number or boolean controls only
   when observed values consistently support them; otherwise use text
   controls. Preserve unrecognized attributes and children and clearly mark
   fields whose semantics are unknown.
4. Render repeated nested children as collapsible sections with add, edit, and
   remove controls. For the buy-list pilot, show each buy list's `id` and
   `npcId`, with a Products section containing recognizable `id` and `price`
   inputs for each product.
5. Reuse targeted source-span edits. Reparse after each edit and preserve
   comments, source ordering, formatting, and unsupported sections. Do not
   normalize or reserialize the whole document.
6. Retain the Code-mode fallback for malformed XML, ambiguous structures, or
   content that cannot be safely represented. Explain why a template was not
   generated; do not silently omit data or imply that a partial form covers
   the whole file.
7. Add focused tests for structural detection and form operations using the
   buy-list, category/buff, flat-record, and encoded-recipe shapes. Cover
   add/edit/remove, empty collections, comments, unknown children, malformed
   XML, and preservation of unrelated source.
8. Document which forms are explicit templates, which are inferred, and
   which structures remain Code-only.

### Acceptance criteria

- `buyLists.xml` opens in Form mode with editable buy-list fields and a
  collapsible products collection; users can add and remove both levels.
- At least one other nested shape, such as `bufferSkills.xml`, is rendered
  through the same reusable collection pattern rather than a filename-only
  special case.
- A structurally equivalent file such as `instantTeleports.xml` is recognized
  based on its shape or an explicit descriptor, without relying only on an
  exact basename.
- Form edits round-trip to Code mode and preserve comments, unknown content,
  ordering, and formatting outside the edited spans.
- Ambiguous or encoded values such as recipe material lists are not presented
  as safely structured without an explicit field definition.

### Suggested implementation order

1. Add a structural inspector and tests for repeated sibling and nested
   collection detection.
2. Implement the buy-list template and collapsible nested-list UI as the pilot.
3. Validate source preservation and form/code synchronization on real files.
4. Add explicit descriptors for other clear patterns, then enable conservative
   generic forms where inference confidence is adequate.
5. Review the remaining XML inventory and retain Code-only fallback for
   irregular or semantically encoded data until a safe descriptor exists.

## Follow-up — Add structured forms for `skills/*.xml`

### Current behavior and root cause

The skills files are currently Code-only in Form mode, despite being present
in the editor's file tree and reference index:

- `detectFormFamily` has path-specific handling for `multisell/`, `items/`, and
  `npcs/`, but none for `skills/`.
- Generic inference sees the repeated `<skill>` children under `<list>`, then
  rejects them because skills contain nested structures such as `<for>`,
  effects, and conditions. This is the safe fallback, not a failure to parse
  XML.
- The generic record form only edits record attributes and shallow child
  elements with attributes. It cannot represent `<set name val>`, element text
  arrays in `<table>`, nested effect/condition trees, or the skill-specific
  enchantment structure.
- `FormViewController` has dedicated renderers for items, NPCs, and
  multisell, but no skills renderer. The existing XML CST and span-editing
  helpers are a useful base: they expose element/attribute/text spans and
  allow edits without serializing the whole document.

### Skill structure mapped from repository data

The checked-in `src/main/resources/data/xml/skills/` corpus has 40 files and
2,729 `<skill>` records. Each file uses a `<list>` root, with `<skill>` records
as its repeated direct children. The following describes observed data, not a
closed schema; unknown attributes and elements must remain preservable.

- **Skill identity and header:** `id`, `levels`, and `name` are on `<skill>`.
  `enchantLevels1` and `enchantLevels2` are optional skill attributes.
- **Properties:** direct `<set name="…" val="…"/>` children hold skill
  properties. There can be many per skill, and the same property name is
  repeated in a small number of existing skills, so the form must retain
  order and allow repeated names rather than treating properties as a map.
  Values are not all numeric scalars: expressions such as `#power` must remain
  text, and whitespace-separated values (for example `negateStats`) represent
  arrays. Other existing values use their own syntax, such as comma-separated
  weapon names; do not reinterpret those as whitespace arrays.
- **Tables:** optional direct `<table name="…"> … </table>` children contain
  whitespace-separated text values, often referenced from properties using
  `#name`. Preserve their text and association by table name. A table is not a
  `<set>` property.
- **Effects and operations:** an optional direct `<for>` is a container for
  ordered effect/operation nodes. Observed direct children include `<effect>`,
  `<mul>`, `<add>`, `<addMul>`, `<sub>`, `<subDiv>`, `<basemul>`, and
  occasional conditions or sets. Effect nodes can themselves contain
  operations and further nested entities such as `<using>`.
- **Conditions and other sections:** direct `<cond>` sections occur, and
  conditions also appear nested in effect trees. The observed vocabulary
  includes `<and>`, `<or>`, `<not>`, `<player>`, `<target>`, and `<game>`.
  Preserve any additional condition or nested tag even when the form does not
  yet provide specialized controls for it.
- **Enchantments:** the only observed property-entry tag names are
  `<enchant1>` and `<enchant2>`. They are optional slots, but each slot may
  contain multiple entries: checked-in skills have up to seven `<enchant1>`
  and eight `<enchant2>` elements. Each entry has `name` and `val` attributes.
  Do not model this as one node per slot or allow arbitrary enchant slot
  names. `<enchant1for>` and `<enchant2for>` are distinct optional effect
  containers and must not be confused with the `<enchant1>`/`<enchant2>`
  property entries.

### Implementation plan

#### 1. Add explicit skills-family detection and a form view

1. Extend the form-family/detection types with a `skills` family and detect
   files under `skills/` only when the parsed document has a `<list>` root and
   direct `<skill>` records. Use both the path and basic shape as validation;
   do not route an unrelated `<list>` file to the skills renderer based only
   on its filename.
2. Add a dedicated skills branch to `FormViewController`, rather than trying
   to encode the nested schema as a generic `RecordFormDescriptor`.
3. Build a searchable master/detail view from each skill's `id`, `name`, and
   `levels`. Keep filtering and record selection behavior consistent with the
   other form families, and avoid rendering the full nested form for every
   record at once.
4. Keep Code mode available for every file. For malformed XML, retain the
   existing explained fallback and never change the source when entering Form
   mode.

#### 2. Implement lossless scalar and collection editing

1. Add focused helpers for reading and editing `<skill>` attributes and
   direct `<set>` entries using CST spans. Provide add, edit, remove, and
   reorder-safe operations while preserving repeated names and XML order.
2. Render set entries as an ordered property list with editable `name` and
   `val` fields. Keep values as strings by default so symbolic values,
   expressions, booleans, numbers, and comma-delimited values are not coerced
   or rewritten.
3. For explicitly recognized whitespace-array values, provide an array-aware
   control that exposes tokens while preserving the original value until the
   user changes it. On change, serialize as whitespace-separated tokens.
   Unknown or ambiguous values stay editable as raw text.
4. Add table support separately from sets. Provide an editable name and
   whitespace-tokenized text value, preserve the original text until changed,
   and allow add/remove without normalizing unrelated table content.
5. Use the existing source-span editing approach for all changes. Reparse
   after each committed edit so later controls never reuse stale source offsets.
   Never parse and serialize the complete document through a normalizing XML
   serializer.

#### 3. Add a bounded tree editor for effect and condition sections

1. Present `<for>`, `<enchant1for>`, and `<enchant2for>` as distinct,
   collapsible sections. Present direct `<cond>` separately from conditions
   nested inside an effect.
2. Render nested XML nodes recursively as ordered tree entries. Initially
   provide generic attribute editing and child add/edit/remove only for
   recognized node forms; retain unrecognized nodes visibly as preserved
   content rather than dropping them.
3. Represent element families and their known attributes in explicit
   definitions for common operations (`effect`, `add`, `mul`, `addMul`,
   `sub`, `subDiv`, `basemul`, `using`) and condition nodes. Keep attribute
   values as strings unless the field has an established, safe type.
4. Restrict creation menus to known tags and valid parent contexts. Do not
   invent children, defaults, or domain enums when their semantics are not
   known. Always provide a Code-mode route for advanced or unsupported data.
5. Make preserved/unsupported content visible and explicit so users can
   distinguish “not edited by this form” from “not present in the XML.”

#### 4. Support enchantment slots as fixed groups

1. Show the optional slot groups in fixed order: **Enchant 1**, then
   **Enchant 2**. A missing group has no fabricated entry; users can add
   entries only to these two groups.
2. Within each group, display the existing entries in document order with
   editable `name` and `val` attributes and add/remove actions. Do not impose
   a single-entry limit; preserve the observed multiple entries per slot.
3. Edit `enchantLevels1` and `enchantLevels2` independently as optional
   `<skill>` attributes. Keep `<enchant1for>` and `<enchant2for>` in the
   separate nested-section editor.

#### 5. Preserve source, document state, and saving behavior

1. Apply form edits to the existing `DocumentDraft` through
   `onApplyEdit`. Do not introduce a skills-only draft, save endpoint, or
   alternate conflict policy.
2. Switching between Code and Form must preserve the same unsaved source,
   dirty indicator, save enablement, file selection, reload behavior, and
   external-change hash protection.
3. Preserve comments, processing instructions, element order, quote style,
   whitespace, and all untouched attributes/elements. Only the edited source
   span may change, apart from deliberate insertion/removal of the selected
   node.
4. If any operation cannot safely represent the selected content, refuse that
   operation with a visible explanation; do not silently omit or rewrite that
   content.

#### 6. Add focused tests and update editor documentation

1. Add skill fixtures covering: a simple skill with sets; symbolic values;
   a whitespace-array set value; repeated property names; one table; a nested
   `<for>` effect with multipliers and conditions; both enchant slots with
   multiple entries; `enchant1for`/`enchant2for`; comments; and unknown nested
   content.
2. Test detection for a valid `skills/` path, a misleading path with a
   non-skill shape, malformed XML, and an empty/minimal `<list>`.
3. Test each add/edit/remove operation and assert that unrelated source
   (including comments, sibling skills, ordering, and formatting) remains
   byte-for-byte unchanged. Include a round trip through `DocumentDraft` to
   prove Form and Code use the same draft.
4. Add a browser smoke check using a real skills file: open a skill, edit a
   set value and a nested effect attribute, change an enchant entry, switch to
   Code and back, then save. Also verify a file with unfamiliar nested tags
   displays preserved content and does not lose it.
5. Update `xml-editor/README.md` with skills support, what is editable versus
   preserved, and the add-family guidance. Document any remaining Code-only
   skill structures explicitly.

### Acceptance criteria

- A valid file under `skills/` opens as a searchable skill form instead of
  generic Code-only fallback.
- A user can edit core skill attributes, ordered `<set>` properties (including
  whitespace-array values), table values, nested effect/condition attributes,
  and entries in the fixed optional Enchant 1 / Enchant 2 groups.
- Multiple `<enchant1>` or `<enchant2>` entries are retained and editable;
  no third enchant group can be created. `<enchant1for>` and `<enchant2for>`
  remain separate from those property groups.
- Unknown tags, attributes, comments, sibling order, and untouched formatting
  survive form edits; unsupported content is clearly identified.
- Form edits appear immediately in Code mode and use the existing save,
  dirty-state, and external-change safeguards.
- Malformed or unsupported content never appears to be successfully edited
  when the form cannot represent it safely.

### Recommended implementation order

1. Land detection and focused CST/source-preservation tests.
2. Implement skill selection, core attributes, and ordered `<set>` editing;
   validate on multiple real skill files.
3. Add tables and whitespace-array controls with round-trip tests.
4. Add the nested effect/condition tree, beginning with common `<for>`
   structures and retaining unsupported nodes.
5. Add fixed Enchant 1 / Enchant 2 property groups and separate enchant effect
   sections.
6. Run browser smoke checks, update documentation, and review the full diff
   for source preservation and unrelated changes.
