# UTX texture browser for the XML editor

## Goal

Browse loaded Lineage 2 UTX packages visually, inspect each texture's metadata, and assign the exact client texture reference to the active GRP field. Keep thumbnails and the selected texture's information visible throughout selection.

## Existing application

The editor at `/home/pegom/Documents/l2custom_acis/xml-editor` is a dependency-free TypeScript application served by Bun. `src/server.ts` serves the local API and builds `src/client.ts` for the browser. `src/forms/form-view.ts` renders the XML forms. `src/client-data.ts` renders client table fields and tracks overrides. `src/sync-model.ts` defines the synchronized item, skill and NPC tables. GRP data is currently managed through the client-data workflow, including overrides stored in extras and committed through the synchronization preview.

The sample `favero_l2_icons01.utx` has a Lineage2Ver121 wrapper, Unreal version 126, licensee 1, 123 Engine.Texture exports and one Engine.Shader export. An older local Java reader successfully read the package tables and raw exports. The supplied L2Tool source was reviewed, but its exact dependency version could not be built offline. Texture image decoding still needs verification.

## Architecture

Use a TypeScript reader running in Bun on the local server. Keep binary parsing and image decoding separate from browser UI. Port only the necessary read paths from L2Tool and its l2io dependency, checking their licenses and retaining notices where required. The Java GUI and package-writing functions are outside the initial scope.

Suggested modules:

- `src/utx/reader.ts` — bounded binary reads, wrapper handling, package tables and object references.
- `src/utx/texture.ts` — texture properties, palette and mipmap extraction.
- `src/utx/decode.ts` — decode supported pixel formats to RGBA.
- `src/utx/library.ts` — configured package roots, indexing, cache and refresh.
- `src/texture-browser.ts` — reusable browser dialog and preview panel.
- `src/texture-api.ts` — typed browser API calls and metadata types.

This keeps local file access in Bun and avoids sending entire UTX packages to the browser. Produce PNG thumbnails/previews server-side using an available encoder or a small tested encoder. Choose the encoder during the prototype.

## 1. Prove package reading and reference names

1. Implement bounded little-endian reads, compact integers, Unreal strings, name/import/export tables and outer references.
2. Handle the observed Lineage2Ver121 wrapper and unwrapped packages. Reject unsupported wrappers and versions with a clear message. Verify the Unreal signature after wrapper handling.
3. Extract Engine.Texture metadata and mipmap offsets. Keep non-texture exports out of the picker unless explicitly supported later.
4. Derive the full client reference from the package and object hierarchy. Verify its spelling and case against existing GRP table values before enabling assignment. Preserve original names and do not substitute display labels.
5. Compare package counts and names against the sample and Java reader. Validate all offsets and sizes before allocation or reads.

## 2. Decode and display textures

Start with DXT1, DXT3, DXT5, RGBA8, P8 and G16, as supported by L2Tool's viewer. Implement palette lookup for P8 and verify channel order, alpha and orientation using known images. Decode the first mip for previews. Return a visible placeholder and an explanation when decoding is unsupported or fails, while still showing available metadata.

Show each thumbnail with the texture name. The selected texture panel shows

- A larger preview with transparency background and pixel-preserving zoom.
- Full reference exactly as it will be written.
- Package name and source UTX filename.
- Width, height, format and mipmap count.
- Decode status and any relevant warning.

Verify preview output against L2Tool or the existing UTX viewer before treating the decoder as complete.

## 3. Manage the library

Add a **Texture Library** section accessible independently of an open XML document. Allow selecting multiple UTX files or a configured folder, listing packages and texture counts, searching names, copying full references, refreshing and removing packages from the library. Removing a package must never delete its source file.

Use configured local roots and server-issued package IDs. Resolve and validate paths against those roots. Expose metadata and preview endpoints by ID, with bounded pagination and thumbnail sizes. Keep the existing localhost binding. Surface per-package errors without failing the whole import.

Cache indexes and previews outside XML and extras directories. Key cache entries by file identity and content fingerprint, plus decoder version. Refresh changed files and invalidate old previews. Load thumbnails on demand and limit concurrent decoding.

## 4. Connect the picker to client GRP fields

1. Inspect actual headers and values in weapongrp, armorgrp, etcitemgrp, skillgrp and npcgrp. Maintain an explicit table/column mapping for texture fields. Begin with confirmed fields such as icon[0] and tex1[0] where present. Do not infer texture fields from arbitrary text.
2. In `src/client-data.ts`, add a preview and **Browse textures** action beside each mapped field, including supported fields in the advanced column section. Keep manual entry available.
3. Open the shared dialog with the current reference selected when found. Provide search, package filtering, a scrollable thumbnail grid and the metadata panel.
4. **Apply** writes the selected full reference to the specific active cell through the existing `setCell` override flow, preserving table, column, header and skill level. **Copy name** copies the reference without changing the draft. **Cancel** changes nothing.
5. Mark client data dirty through its existing change callback. Keep XML-derived values and explicit override behavior intact. Use the existing save preview and sync transaction for persistence. Do not write GRP files directly from the picker.
6. When no match exists, display the current reference and a missing-preview state. Resolve duplicate names by full reference and package identity. If two packages produce the same reference, show the ambiguity before applying.

If a confirmed texture reference is also stored in XML itself, add a separate field mapping and use the existing `onApplyEdit` and span-editing helpers. Preserve XML formatting. Avoid changing unrelated XML attributes.

## 5. API proposal

- `GET /api/textures/packages` — loaded package summaries.
- `POST /api/textures/packages` — register files within configured roots.
- `POST /api/textures/packages/:id/refresh` — reindex a package.
- `DELETE /api/textures/packages/:id` — remove the library entry only.
- `GET /api/textures?q=&package=&cursor=&limit=` — paginated metadata.
- `GET /api/textures/:id/preview?size=128` — cached thumbnail or preview image.

Browser file selection does not reveal arbitrary absolute paths. Use a server-side configured-root file browser or an explicit upload flow if needed. Decide the initial UX during the library milestone.

## 6. Verification and delivery

- Unit tests for compact integers, strings, wrapper handling, table offsets, object names, texture properties, palettes and each decoder.
- Fixture tests for the supplied package: 123 texture entries, one excluded shader, correct references and dimensions. Use small synthetic fixtures for automated tests where practical.
- Compare representative previews including transparent textures with a trusted viewer.
- Test missing, truncated, unsupported and changed packages.
- Test selection into the correct table/column/level, cancellation, copy, missing references, dirty state and save preview.
- Round-trip a selected value through extras and synchronization into a temporary GRP fixture. Verify unrelated columns remain unchanged.
- Test large libraries for responsive search and bounded memory use.

### Milestones

1. Reader and metadata inspection on the sample.
2. Verified image decoding and visual previews.
3. Library management and cached search.
4. Field picker and synchronization integration.
5. Regression tests and performance checks.

## Scope and open decisions

Initial scope is reading and selecting textures. UTX editing, texture replacement and package conversion remain outside this feature. Confirm the exact GRP field mapping and reference conventions from the project's client tables. Choose configured-root browsing versus uploads for package registration. No application code has been changed by this plan.
