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
