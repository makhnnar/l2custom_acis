# XML data editor

A dependency-free TypeScript editor for the server XML data in
`src/main/resources/data/xml`. Run it from the repository root with Bun:

```sh
cd xml-editor
bun run dev
```

Open the address printed by Bun (by default `http://localhost:3000`). Use
`bun run start` to run without watch mode. Set `PORT` to change the port or
`XML_DIR` to edit another XML data directory.

## Testing

Run the unit test suite with Bun's built-in test runner:

```sh
cd xml-editor
bun test
```

## Repository layout

The XML directory contains both individual files and directories of data:

- `items/` and `skills/` split definitions into numeric ID ranges.
- `npcs/` splits NPC definitions into numeric ID ranges.
- `multisell/` contains one shop list per file.
- `zones/` contains zone definitions grouped by zone type.
- `classes/`, `skillstrees/`, and `augmentation/` contain related grouped
  definitions.
- Files such as `armorSets.xml`, `recipes.xml`, and `teleports.xml` live at
  the root of `data/xml`.

The Java XML readers walk directories for skills, NPCs, multisell, zones, and
other grouped data. Items are loaded from every file in `items/`, while many
single-file datasets are passed directly to a reader. The editor preserves
this layout and saves changes back to the selected file.

## Editing (Code & Form modes)

Choose a file using the searchable folder tree. The editor workspace provides
two synchronized modes over the same document draft:

- **Code mode**: Direct XML source editing with repository-derived tag and
  attribute completions, ID/name suggestions for items, skills, and NPCs, and
  live well-formedness status. Malformed XML can still be saved while editing
  in Code mode.
- **Form mode**: Structured, format-preserving forms that apply targeted span
  edits to the underlying XML source without altering unrelated comments,
  ordering, or formatting. Switching between Code and Form modes preserves
  unsaved changes in both directions.

### Supported form families

Structured forms are available through **explicit templates** and **conservative structural inference**:

- **Explicit templates**:
  - `armorSets.xml` (`<armorset>` records)
  - `accessLevels.xml` (`<access>` records)
  - `announcements.xml` (`<announcement>` records)
  - `teleports.xml` and `instantTeleports.xml` (`<telPosList>` groups and `<loc>` destinations, also matched by shape)
  - `buyLists.xml` (`<buyList>` records with collapsible `<product>` collections)
  - `bufferSkills.xml` (`<category>` groups with collapsible `<buff>` collections)
  - `summonItems.xml` (`<item>` summon records)
  - `multisell/*.xml` (`<npcs>` list and `<item>` `<ingredient>`/`<production>` pairs)
  - `items/*.xml` (`<item>` core fields, `<set>` properties, and `<for>` stats)
  - `npcs/*.xml` (`<npc>` core fields, `<ai>`, `<skills>`, and `<set>` properties)
  - `skills/*.xml` (`<skill>` core attributes including `enchantLevels1`/`enchantLevels2`, ordered `<set>` properties with whitespace-array token editing for `negateStats`, `<table>` value tables, fixed `<enchant1>`/`<enchant2>` groups, and a bounded tree editor for `<for>`, `<cond>`, `<enchant1for>`, and `<enchant2for>`). Unrecognized nested tags, unknown attributes, and inline-text nodes are visibly marked as preserved and remain editable in Code mode.
- **Inferred forms**: Other `<list>` files containing repeated sibling records with consistent attributes and optional flat child collections are rendered with a conservative generic form. Numbers and booleans are inferred only when all observed values match; reference kinds are never guessed from attribute names alone, and fields are marked unverified.
- **Code-only fallback**: Documents with XML syntax errors, mixed root element types, deeply nested structures, inline text content, or encoded attribute lists (such as `recipes.xml` `material="1864-4;1869-2"`) fall back to Code mode with an explanation and leave the source draft untouched. Unsupported child sections or attributes inside supported entities (such as `<drops>` or `<cond>`) are preserved unchanged.

### Adding a new form family

1. Add a `RecordFormDescriptor` entry to `EXPLICIT_DESCRIPTORS` in `src/forms/families.ts` (including `matchPath`, `matchShape`, field types/references, and child collections).
2. For custom layouts beyond `RecordFormDescriptor`, add a renderer branch in `src/forms/form-view.ts` using the span-editing helpers from `src/xml-cst.ts` so comments and formatting are preserved.
3. Add round-trip and preservation unit tests in `test/forms.test.ts`.

## Saving & safeguards

Save with the button or `Ctrl/Cmd+S` from either Code or Form mode. The editor
only exposes `.xml` files inside the configured XML directory, binds to
localhost, and checks a file's SHA-256 content hash before saving to avoid
silently overwriting changes made outside the editor.
