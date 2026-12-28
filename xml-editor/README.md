# DATA Editor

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

## Editing Server Side and Client Side

Choose a file using the searchable folder tree, then select a record. The
record detail shows Server Side and Client Side tabs. Each side has one Form
and Code switch. Client Side also has a table selector and, for skills, a
level selector. XML-only families show a client data unavailable message.

Server Side provides two synchronized modes over the same document draft:

- **Code mode**: Direct XML source editing with repository-derived tag and
  attribute completions, ID/name suggestions for items, skills, and NPCs, and
  live well-formedness status. Malformed XML can still be saved for XML-only
  families. Synchronized families require well-formed XML to save.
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

## Client data synchronization

In Form mode, select Server Side or Client Side in the record detail. Items,
skills and NPCs share a draft across both sides. Other XML families have no
client controls. Each client table offers Form and Code views. Code edits one
TSV row at a time, with fixed keys and tab-separated columns. Invalid text
can be discarded before saving. Choose a skill level to edit its row. XML changes in Code mode are reflected when returning to Form mode. The
client presentation switch is independent of the XML document mode.
Save first calculates a preview of changed files and TSV keys. Confirm the
preview to commit. Other XML families retain XML-only saving.

Client-only values are stored under `src/main/resources/extras/xml/{items,skills,npcs}/<id>.xml`.
Existing rows are imported on the first save of a changed record. Unknown
columns retain their positions and values. Choose a donor for each missing
table row and confirm the item group when changing its type or resolving
legacy ambiguity. For an ID change, select the removed ID as the migration
source to retain its client data. Skill descriptions are independent per
level. XML-derived values can be explicitly overridden using the checkbox.

The version 1 extras format uses a `client-data` root with `version`, `id`,
and optional `group` attributes. A `donor` child records a table and
colon-separated key. A `cell` child records the table, zero-based column,
expected header, value and, for skills, level. Duplicate header labels are
distinguished by column position. Keys and mapped XML fields are excluded
from automatic import. Explicit overrides take precedence over XML values.

The server checks file hashes before committing, stages writes with a
recovery journal, and rolls back failed transactions. Unfinished journals are
recovered on startup. The optional `SYSTEM_DIR` and `EXTRAS_DIR` environment
variables override the resource locations. The synchronization endpoint also
supports dry runs. Client packaging and distribution remain separate.

Run `bun test` from `xml-editor/` for the unit suite. Synchronization tests
use temporary directories and cover formatting, key expansion, migrations,
conflicts, and recovery. Asset existence and client packaging still require
validation in the project's client workflow.

## Texture Library

Set `UTX_DIRS` to one or more local texture folders separated by the platform
path delimiter (a colon on Linux). Without this setting the editor looks in
the resource root's `textures` directory. For example

```bash
UTX_DIRS="/path/to/client/systextures:/path/to/custom/textures" bun src/server.ts
```

Open **Texture Library** in the sidebar, expand **Manage packages**, and choose
files or add a configured folder. Packages are registered for the current server
session. Refresh reindexes a changed package. Remove only removes its library
entry. Indexes and PNG previews are cached under the operating system's temporary
directory in `aden-utx-cache`.

Mapped client fields offer **Browse textures** in Form mode. Apply updates the
existing client-data draft and follows the normal synchronization preview and save
workflow. When a unique existing GRP spelling matches the package reference
case-insensitively, the picker uses that spelling and shows the package spelling
in the details. New references retain the package spelling.

The reader supports unwrapped Unreal packages and Lineage2Ver121 wrappers.
Texture previews support DXT1, DXT3, DXT5, RGBA8, P8 and G16. Other texture
formats and unsupported licensee layouts show a warning. This feature does not
modify UTX files.

Run `bun test` for the synthetic tests. Set `UTX_SAMPLE` to the supplied
`favero_l2_icons01.utx` path to include its optional fixture test.
