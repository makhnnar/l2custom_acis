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

## Editing

Choose a file using the searchable folder tree. The editor supports
repository-derived tag and attribute completions, commonly used attribute
value suggestions, and ID/name suggestions for items, skills, and NPCs.
Suggestions can be selected with the mouse or the arrow and Enter keys.
The status bar reports XML well-formedness; malformed XML can still be saved
while it is being edited. Save with the button or `Ctrl/Cmd+S`.

The editor only exposes `.xml` files inside the configured XML directory. It
binds to localhost and checks a file's content hash before saving to avoid
silently overwriting changes made outside the editor.
