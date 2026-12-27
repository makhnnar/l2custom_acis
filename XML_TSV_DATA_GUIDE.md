# XML and TSV data guide

## Overview

This repository contains two related sets of Lineage II data.

- `src/main/resources/data/xml/` contains server definitions. The Java game server reads these files from its runtime `data/xml/` directory.
- `src/main/resources/system/` contains tab-separated tables for the client. They describe display names, visual assets, sounds and other client-side metadata.
- The common link is usually a numeric ID. Skills additionally use a level. The files are maintained separately. No automatic XML-to-TSV synchronization was found in the XML editor or Java loaders examined.

Changing an XML definition changes server behavior when loaded. Editing a TSV changes the source client table. These source TSVs may need conversion into the client's expected system files and distribution through the client's normal workflow. The conversion and distribution process is not established by this repository inspection. Neither side automatically fills missing fields on the other.

## File relationships

| Server source | Client table | Join key | Purpose |
| --- | --- | --- | --- |
| `items/*.xml`, Weapon | `weapongrp.tsv` | item id → id | Weapon display and client parameters |
| `items/*.xml`, Armor | `armorgrp.tsv` | item id → id | Armor and shield meshes, textures and client parameters |
| `items/*.xml`, EtcItem | `etcitemgrp.tsv` | item id → id | Miscellaneous item visuals and client parameters |
| All item types | `itemname-e.tsv` | item id → id | English name, description and optional set text |
| `skills/*.xml` | `skillgrp.tsv` | skill id + level → skill_id + skill_level | Client skill icon, animation and display parameters |
| `skills/*.xml` | `skillname-e.tsv` | skill id + level → id + level | English skill name and level-specific description |
| `npcs/*.xml` | `npcgrp.tsv` | npc id → first column, named tag | NPC model, texture, sound and effect data |
| Quest scripts and related server data | `questname-e.tsv` | quest id plus quest_prog | Client quest journal metadata; no direct one-to-one XML mapping established |
| Spawn/entry presentation | `entereventgrp.tsv` | id | Client entry effect and sound records; exact server linkage not established |

The item group is a starting point, not a universal type discriminator. In the current files some XML Armor IDs occur in `weapongrp` and `etcitemgrp`. Check existing rows and the intended client asset format before moving a record. Item names are shared across groups. NPC names and server stats are in XML; `npcgrp` is not an NPC name table.

## How XML is built

Files generally use an XML declaration and a `<list>` root. Numeric ranges in filenames organize records, for example `items/9300-9399.xml`. The ID on the record is the key. The filename is not a substitute for it.

### Items

```xml
<item id="9301" type="Weapon" name="Mace of Mehimoloth">
    <set name="weapon_type" val="BLUNT" />
    <set name="weight" val="1300" />
    <set name="item_skill" val="3708-1;3709-1" />
    <for>
        <set stat="pAtk" val="137" />
    </for>
</item>
```

This is an abbreviated excerpt from `items/9300-9399.xml`. The root record has an ID, type and name. Direct child `set` elements configure item properties. The `for` section contains stat modifiers. Item skill entries use skill ID and level separated by a hyphen, with multiple entries separated by semicolons. Follow the actual record and server parser for supported properties and conditions.

The corresponding `weapongrp.tsv` row has ID 9301, weight 1300, weapon_type 2, and client icon and mesh references. `itemname-e.tsv` has the name and description. The XML weapon type is the string BLUNT; the TSV stores a numeric code. The XML pAtk is 137 while TSV patt is 225 for this ID. Do not assume all similarly named fields have identical values or units.

### Skills

A `skill` has `id`, `name` and `levels`. A single XML record can expand to many level-specific client rows. A `table` contains whitespace-separated values. A `set` referencing its name, such as `val="#mpConsume"`, selects the value for the current level. Literal values can remain constant across levels. The `for` section holds effects and stat operations. Conditions and enchant-specific sections may also be present.

For example, skill 1 in `skills/0000-0099.xml` has 37 base levels, a `#mpConsume` table and 30 levels each for two enchant groups. The Java `DocumentSkill` loader assigns base levels 1–37, enchant group 1 levels starting at 101, and group 2 levels starting at 141. Thus the corresponding client keys include (1, 1), (1, 101) and (1, 141). The enchant ranges are controlled by the XML attributes. Do not treat the level column as a simple sequence through the gaps.

Client values may require a conversion or independent choice. For example, skill 1 has XML hitTime 1733 and client hit_time 1.733000. Check the field and existing examples before converting. Skill descriptions are separate text and may contain level-specific values that need independent updates.

### NPCs

An `npc` record has an ID and name, often a title. Child `set` elements define server properties such as level, HP and attack. Other sections can define skills, AI and drops. In `npcgrp.tsv`, the first column is named `tag` but contains the NPC ID. The next column, `class`, is a client asset/class reference, and `mesh` and texture slots describe appearance. These do not replace server AI or stats.

## How TSV is built

The first line is the header. Each following line is a record, with literal tabs separating fields. Empty fields are significant, including trailing empty fields. Preserve the number and order of columns. Do not split on spaces, remove empty cells, or rewrite a file with a comma delimiter. The checked files have consistent row widths. `skillgrp.tsv` and `skillname-e.tsv` use CRLF in the sampled files, so preserve line endings when editing. Read the original file encoding and retain it when saving.

| Table | Columns | Data rows | Key |
| --- | ---: | ---: | --- |
| armorgrp | 332 | 1,207 | id (column 2) |
| weapongrp | 92 | 1,464 | id (column 2) |
| etcitemgrp | 32 | 6,888 | id (column 2) |
| itemname-e | 13 | 9,448 | id |
| skillgrp | 17 | 30,376 | skill_id + skill_level |
| skillname-e | 6 | 30,278 | id + level |
| npcgrp | 72 | 6,521 | tag (column 1) |
| questname-e | 132 | 2,050 | tag_? + quest_id + quest_prog; inspect all fields |
| entereventgrp | 9 | 1,152 | id |

These counts describe this checkout, excluding headers. The header labels are not always unique. In particular `npcgrp` repeats `tex1[0]` and `tex1[1]` after `cnt_tex2`. Use column positions and surrounding fields to distinguish them. The quest key is a working grouping for inspection, not a verified client uniqueness constraint.

### Field groups

- Item group tables begin with `tag`, `id`, drop presentation fields, icon slots and common properties. In the observed rows, tag values are commonly 0 for weapons, 1 for armor and 2 for miscellaneous items. Preserve the value appropriate to the table and existing format.
- `drop_mesh`, `drop_tex`, `drop_meshtex` and indexed variants refer to dropped-item assets. `icon[n]` stores client resource names. `weight`, `material`, `crystallizable` and body-part fields are client values. Enum codes are not XML enum strings.
- `weapongrp` includes mesh/texture pairs, sounds, weapon type, attack-related display values, speed and shot counts. Fields such as `patt`, `matt` and `speed` are not guaranteed to be direct copies of XML stats.
- `armorgrp` has many race/sex-specific mesh and texture slots, including additional slots. Count fields such as `m_HumnFigh_cntm` accompany indexed mesh fields. Preserve slot positions and counts when copying a donor row.
- `etcitemgrp` has mesh/texture pairs, sound, stackability, family and grade fields. Values such as `stackable` can be encoded rather than literal booleans.
- `itemname-e` holds `name`, `add_name`, `description`, popup and set-related fields. Leave unknown fields and sentinel values unchanged unless their meaning is verified.
- `skillgrp` holds level-specific MP consumption, range, cast style, hit time, magic flag, animation and icon. `skillname-e` holds name, description and two additional description fields. The same skill ID appears many times.
- `npcgrp` has model, texture, animation-table, sound and effect fields. Count fields and indexed slots belong together. Duplicate header names make positional handling essential.
- `questname-e` includes progress names, descriptions, item arrays, level bounds, contact NPC coordinates and class requirements. Array fields have separate counts. Match progress as well as quest ID when editing.
- `entereventgrp` contains sound, effect, animation, spawn and volume/radius fields. Do not infer a specific NPC or skill join from the ID alone.
- Names containing `UNK`, `unk`, `junk`, or `?` retain their original spelling. Their precise semantics are unverified. Indexed headers represent fixed positions in the text layout, not independent records.

## Coverage and exceptions

A read-only comparison of numeric IDs in the current XML and TSV files found the following. Counts do not establish whether an unmatched record is an error.

| TSV | Distinct IDs matching XML | TSV IDs without matching XML |
| --- | ---: | ---: |
| weapongrp | 1,395 | 69 |
| armorgrp | 1,199 | 8 |
| etcitemgrp | 6,882 | 6 |
| itemname-e | 9,365 | 83 |
| npcgrp | 6,470 | 51 |

There are 9,365 distinct XML item IDs and 6,473 distinct XML NPC IDs. Group-table counts are per table and should not be summed as unique item coverage. The skill XML contains 2,729 definitions. Expanding base and the two enchant ranges using the loader's numbering yields 15,588 base and 14,490 enchant keys. `skillgrp` matches all base keys and 14,430 enchant keys, with 358 other keys. `skillname-e` matches 15,557 base and 14,430 enchant keys, with 291 other keys. Existing client rows may represent content outside the server definitions. Missing matches may reflect version differences or incomplete additions. Review each case before modifying data.

## Editing workflow

1. Find the XML record by ID and inspect its type, properties and any referenced skill IDs. Locate the matching client group row and name row by key.
2. Decide which fields actually change. Server combat behavior belongs in XML. Client names, icons and appearance usually require TSV changes. A change can require both.
3. For a new item, choose a compatible client group row as a template, replace its ID and intended fields, and add an `itemname-e` row. Keep assets and unknown columns intact unless verified. Check for ID collisions across all item groups and XML.
4. For a new skill, set the XML level count and table lengths, then prepare matching `skillgrp` and `skillname-e` rows for the intended base and enchant keys. Check the loader's enchant numbering and avoid duplicate (ID, level) pairs. Review level-specific descriptions.
5. For NPC appearance changes, edit the matching `npcgrp` row and preserve its positional columns. Update XML separately for server stats or behavior.
6. Preserve tabs, empty cells, encoding and line endings. Avoid sorting by a repeated ID alone when level or progress matters. Keep a copy of the original files or use version control to review changes.
7. Parse XML, check TSV row widths against the header, inspect key uniqueness, and compare the intended keys across files. Check asset names in the actual client environment. Reload or restart the server as appropriate and verify client presentation using the project's client packaging process.

## Editor integration status

The existing `xml-editor/` reads and edits XML, including Code and Form modes. Its reference index discovers item, skill and NPC names from XML. It does not currently edit or synchronize TSV files. The TSV files should be edited separately until an integration is implemented. A future integration would need positional TSV parsing, composite skill keys, explicit field conversions, preservation of unknown columns, and a preview of changes to each file. It should never infer client asset paths or overwrite unmatched rows automatically.

## Sources in this repository

- `src/main/java/net/sf/l2j/gameserver/data/DocumentItem.java` and `data/xml/ItemData.java` describe server item loading.
- `src/main/java/net/sf/l2j/gameserver/data/DocumentSkill.java` describes level and enchant expansion.
- `xml-editor/src/server-index.ts` indexes XML references.
- `README.md`, section “System file additions from XML data”, lists examples of coordinated item and skill additions.
- The TSV headers and row counts above come directly from `src/main/resources/system/`.

## Column reference

The following inventory reproduces each header in its original order. Numbers are 1-based column positions. Labels are exact, including spelling and repeated labels. Field meanings beyond the groups described above are not verified.

### armorgrp.tsv

- 1–10  `tag`, `id`, `drop_type`, `drop_anim_type`, `drop_radius`, `drop_height`, `UNK_0`, `drop_mesh`, `drop_tex`, `icon[0]`
- 11–20  `icon[1]`, `icon[2]`, `icon[3]`, `icon[4]`, `icon[5]`, `icon[6]`, `icon[7]`, `icon[8]`, `durability`, `weight`
- 21–30  `material`, `crystallizable`, `UNK_1`, `body_part`, `m_HumnFigh_cntm`, `m_HumnFigh_m[0]`, `m_HumnFigh_m[1]`, `m_HumnFigh_m[2]`, `m_HumnFigh_m[3]`, `m_HumnFigh_cntt`
- 31–40  `m_HumnFigh_t[0]`, `m_HumnFigh_t[1]`, `m_HumnFigh_t[2]`, `m_HumnFigh_t[3]`, `m_HumnFigh_add_cntm`, `m_HumnFigh_add_m[0]`, `m_HumnFigh_add_m[1]`, `m_HumnFigh_add_m[2]`, `m_HumnFigh_add_m[3]`, `m_HumnFigh_add_cntt`
- 41–50  `m_HumnFigh_add_t[0]`, `m_HumnFigh_add_t[1]`, `m_HumnFigh_add_t[2]`, `m_HumnFigh_add_t[3]`, `f_HumnFigh_cntm`, `f_HumnFigh_m[0]`, `f_HumnFigh_m[1]`, `f_HumnFigh_m[2]`, `f_HumnFigh_m[3]`, `f_HumnFigh_cntt`
- 51–60  `f_HumnFigh_t[0]`, `f_HumnFigh_t[1]`, `f_HumnFigh_t[2]`, `f_HumnFigh_t[3]`, `f_HumnFigh_add_cntm`, `f_HumnFigh_add_m[0]`, `f_HumnFigh_add_m[1]`, `f_HumnFigh_add_m[2]`, `f_HumnFigh_add_m[3]`, `f_HumnFigh_add_cntt`
- 61–70  `f_HumnFigh_add_t[0]`, `f_HumnFigh_add_t[1]`, `f_HumnFigh_add_t[2]`, `f_HumnFigh_add_t[3]`, `m_DarkElf_cntm`, `m_DarkElf_m[0]`, `m_DarkElf_m[1]`, `m_DarkElf_m[2]`, `m_DarkElf_m[3]`, `m_DarkElf_cntt`
- 71–80  `m_DarkElf_t[0]`, `m_DarkElf_t[1]`, `m_DarkElf_t[2]`, `m_DarkElf_t[3]`, `m_DarkElf_add_cntm`, `m_DarkElf_add_m[0]`, `m_DarkElf_add_m[1]`, `m_DarkElf_add_m[2]`, `m_DarkElf_add_m[3]`, `m_DarkElf_add_cntt`
- 81–90  `m_DarkElf_add_t[0]`, `m_DarkElf_add_t[1]`, `m_DarkElf_add_t[2]`, `m_DarkElf_add_t[3]`, `f_DarkElf_cntm`, `f_DarkElf_m[0]`, `f_DarkElf_m[1]`, `f_DarkElf_m[2]`, `f_DarkElf_m[3]`, `f_DarkElf_cntt`
- 91–100  `f_DarkElf_t[0]`, `f_DarkElf_t[1]`, `f_DarkElf_t[2]`, `f_DarkElf_t[3]`, `f_DarkElf_add_cntm`, `f_DarkElf_add_m[0]`, `f_DarkElf_add_m[1]`, `f_DarkElf_add_m[2]`, `f_DarkElf_add_m[3]`, `f_DarkElf_add_cntt`
- 101–110  `f_DarkElf_add_t[0]`, `f_DarkElf_add_t[1]`, `f_DarkElf_add_t[2]`, `f_DarkElf_add_t[3]`, `m_Dorf_cntm`, `m_Dorf_m[0]`, `m_Dorf_m[1]`, `m_Dorf_m[2]`, `m_Dorf_m[3]`, `m_Dorf_cntt`
- 111–120  `m_Dorf_t[0]`, `m_Dorf_t[1]`, `m_Dorf_t[2]`, `m_Dorf_t[3]`, `m_Dorf_add_cntm`, `m_Dorf_add_m[0]`, `m_Dorf_add_m[1]`, `m_Dorf_add_m[2]`, `m_Dorf_add_m[3]`, `m_Dorf_add_cntt`
- 121–130  `m_Dorf_add_t[0]`, `m_Dorf_add_t[1]`, `m_Dorf_add_t[2]`, `m_Dorf_add_t[3]`, `f_Dorf_cntm`, `f_Dorf_m[0]`, `f_Dorf_m[1]`, `f_Dorf_m[2]`, `f_Dorf_m[3]`, `f_Dorf_cntt`
- 131–140  `f_Dorf_t[0]`, `f_Dorf_t[1]`, `f_Dorf_t[2]`, `f_Dorf_t[3]`, `f_Dorf_add_cntm`, `f_Dorf_add_m[0]`, `f_Dorf_add_m[1]`, `f_Dorf_add_m[2]`, `f_Dorf_add_m[3]`, `f_Dorf_add_cntt`
- 141–150  `f_Dorf_add_t[0]`, `f_Dorf_add_t[1]`, `f_Dorf_add_t[2]`, `f_Dorf_add_t[3]`, `m_Elf_cntm`, `m_Elf_m[0]`, `m_Elf_m[1]`, `m_Elf_m[2]`, `m_Elf_m[3]`, `m_Elf_cntt`
- 151–160  `m_Elf_t[0]`, `m_Elf_t[1]`, `m_Elf_t[2]`, `m_Elf_t[3]`, `m_Elf_add_cntm`, `m_Elf_add_m[0]`, `m_Elf_add_m[1]`, `m_Elf_add_m[2]`, `m_Elf_add_m[3]`, `m_Elf_add_cntt`
- 161–170  `m_Elf_add_t[0]`, `m_Elf_add_t[1]`, `m_Elf_add_t[2]`, `m_Elf_add_t[3]`, `f_Elf_cntm`, `f_Elf_m[0]`, `f_Elf_m[1]`, `f_Elf_m[2]`, `f_Elf_m[3]`, `f_Elf_cntt`
- 171–180  `f_Elf_t[0]`, `f_Elf_t[1]`, `f_Elf_t[2]`, `f_Elf_t[3]`, `f_Elf_add_cntm`, `f_Elf_add_m[0]`, `f_Elf_add_m[1]`, `f_Elf_add_m[2]`, `f_Elf_add_m[3]`, `f_Elf_add_cntt`
- 181–190  `f_Elf_add_t[0]`, `f_Elf_add_t[1]`, `f_Elf_add_t[2]`, `f_Elf_add_t[3]`, `m_HumnMyst_cntm`, `m_HumnMyst_m[0]`, `m_HumnMyst_m[1]`, `m_HumnMyst_m[2]`, `m_HumnMyst_m[3]`, `m_HumnMyst_cntt`
- 191–200  `m_HumnMyst_t[0]`, `m_HumnMyst_t[1]`, `m_HumnMyst_t[2]`, `m_HumnMyst_t[3]`, `m_HumnMyst_add_cntm`, `m_HumnMyst_add_m[0]`, `m_HumnMyst_add_m[1]`, `m_HumnMyst_add_m[2]`, `m_HumnMyst_add_m[3]`, `m_HumnMyst_add_cntt`
- 201–210  `m_HumnMyst_add_t[0]`, `m_HumnMyst_add_t[1]`, `m_HumnMyst_add_t[2]`, `m_HumnMyst_add_t[3]`, `f_HumnMyst_cntm`, `f_HumnMyst_m[0]`, `f_HumnMyst_m[1]`, `f_HumnMyst_m[2]`, `f_HumnMyst_m[3]`, `f_HumnMyst_cntt`
- 211–220  `f_HumnMyst_t[0]`, `f_HumnMyst_t[1]`, `f_HumnMyst_t[2]`, `f_HumnMyst_t[3]`, `f_HumnMyst_add_cntm`, `f_HumnMyst_add_m[0]`, `f_HumnMyst_add_m[1]`, `f_HumnMyst_add_m[2]`, `f_HumnMyst_add_m[3]`, `f_HumnMyst_add_cntt`
- 221–230  `f_HumnMyst_add_t[0]`, `f_HumnMyst_add_t[1]`, `f_HumnMyst_add_t[2]`, `f_HumnMyst_add_t[3]`, `m_OrcFigh_cntm`, `m_OrcFigh_m[0]`, `m_OrcFigh_m[1]`, `m_OrcFigh_m[2]`, `m_OrcFigh_m[3]`, `m_OrcFigh_cntt`
- 231–240  `m_OrcFigh_t[0]`, `m_OrcFigh_t[1]`, `m_OrcFigh_t[2]`, `m_OrcFigh_t[3]`, `m_OrcFigh_add_cntm`, `m_OrcFigh_add_m[0]`, `m_OrcFigh_add_m[1]`, `m_OrcFigh_add_m[2]`, `m_OrcFigh_add_m[3]`, `m_OrcFigh_add_cntt`
- 241–250  `m_OrcFigh_add_t[0]`, `m_OrcFigh_add_t[1]`, `m_OrcFigh_add_t[2]`, `m_OrcFigh_add_t[3]`, `f_OrcFigh_cntm`, `f_OrcFigh_m[0]`, `f_OrcFigh_m[1]`, `f_OrcFigh_m[2]`, `f_OrcFigh_m[3]`, `f_OrcFigh_cntt`
- 251–260  `f_OrcFigh_t[0]`, `f_OrcFigh_t[1]`, `f_OrcFigh_t[2]`, `f_OrcFigh_t[3]`, `f_OrcFigh_add_cntm`, `f_OrcFigh_add_m[0]`, `f_OrcFigh_add_m[1]`, `f_OrcFigh_add_m[2]`, `f_OrcFigh_add_m[3]`, `f_OrcFigh_add_cntt`
- 261–270  `f_OrcFigh_add_t[0]`, `f_OrcFigh_add_t[1]`, `f_OrcFigh_add_t[2]`, `f_OrcFigh_add_t[3]`, `m_OrcMage_cntm`, `m_OrcMage_m[0]`, `m_OrcMage_m[1]`, `m_OrcMage_m[2]`, `m_OrcMage_m[3]`, `m_OrcMage_cntt`
- 271–280  `m_OrcMage_t[0]`, `m_OrcMage_t[1]`, `m_OrcMage_t[2]`, `m_OrcMage_t[3]`, `m_OrcMage_add_cntm`, `m_OrcMage_add_m[0]`, `m_OrcMage_add_m[1]`, `m_OrcMage_add_m[2]`, `m_OrcMage_add_m[3]`, `m_OrcMage_add_cntt`
- 281–290  `m_OrcMage_add_t[0]`, `m_OrcMage_add_t[1]`, `m_OrcMage_add_t[2]`, `m_OrcMage_add_t[3]`, `f_OrcMage_cntm`, `f_OrcMage_m[0]`, `f_OrcMage_m[1]`, `f_OrcMage_m[2]`, `f_OrcMage_m[3]`, `f_OrcMage_cntt`
- 291–300  `f_OrcMage_t[0]`, `f_OrcMage_t[1]`, `f_OrcMage_t[2]`, `f_OrcMage_t[3]`, `f_OrcMage_add_cntm`, `f_OrcMage_add_m[0]`, `f_OrcMage_add_m[1]`, `f_OrcMage_add_m[2]`, `f_OrcMage_add_m[3]`, `f_OrcMage_add_cntt`
- 301–310  `f_OrcMage_add_t[0]`, `f_OrcMage_add_t[1]`, `f_OrcMage_add_t[2]`, `f_OrcMage_add_t[3]`, `Unknown_MT_cntm`, `Unknown_MT_m[0]`, `Unknown_MT_cntt`, `Unknown_MT_t[0]`, `NPC_MT_cntm`, `NPC_MT_m[0]`
- 311–320  `NPC_MT_cntt`, `NPC_MT_t[0]`, `ACC_MT_cntm`, `ACC_MT_m[0]`, `ACC_MT_cntt`, `ACC_MT_t[0]`, `att_eff`, `item_sound_cnt`, `item_sound[0]`, `item_sound[1]`
- 321–330  `item_sound[2]`, `item_sound[3]`, `drop_sound`, `equip_sound`, `UNK_2`, `UNK_3`, `armor_type`, `crystal_type`, `avoid_mod`, `pdef`
- 331–332  `mdef`, `mpbonus`

### entereventgrp.tsv

- 1–9  `id`, `UNK_0`, `skill_sound`, `sound_vol`, `sound_rad`, `isrise`, `spawn_type`, `effect_name`, `anim_name`

### etcitemgrp.tsv

- 1–10  `tag`, `id`, `drop_type`, `drop_anim_type`, `drop_radius`, `drop_height`, `UNK_0`, `drop_mesh`, `drop_tex`, `icon[0]`
- 11–20  `icon[1]`, `icon[2]`, `icon[3]`, `icon[4]`, `icon[5]`, `icon[6]`, `icon[7]`, `icon[8]`, `durability`, `weight`
- 21–30  `material`, `crystallizable`, `type1`, `mesh_tex_pair_cntm`, `mesh_tex_pair_m[0]`, `mesh_tex_pair_cntt`, `mesh_tex_pair_t[0]`, `item_sound`, `equip_sound`, `stackable`
- 31–32  `family`, `grade`

### itemname-e.tsv

- 1–10  `id`, `name`, `add_name`, `description`, `popup`, `set_ids`, `set_bonus_desc`, `set_extra_id`, `set_extra_desc`, `unk[0]`
- 11–13  `unk[1]`, `special_enchant_amount`, `special_enchant_desc`

### npcgrp.tsv

- 1–10  `tag`, `class`, `mesh`, `cnt_tex1`, `tex1[0]`, `tex1[1]`, `tex1[2]`, `tex1[3]`, `tex1[4]`, `cnt_tex2`
- 11–20  `tex1[0]`, `tex1[1]`, `cnt_dtab1`, `dtab1[0]`, `dtab1[1]`, `dtab1[2]`, `dtab1[3]`, `dtab1[4]`, `dtab1[5]`, `dtab1[6]`
- 21–30  `dtab1[7]`, `dtab1[8]`, `dtab1[9]`, `dtab1[10]`, `dtab1[11]`, `dtab1[12]`, `dtab1[13]`, `dtab1[14]`, `dtab1[15]`, `dtab1[16]`
- 31–40  `dtab1[17]`, `dtab1[18]`, `dtab1[19]`, `dtab1[20]`, `dtab1[21]`, `dtab1[22]`, `dtab1[23]`, `dtab1[24]`, `dtab1[25]`, `npc_speed`
- 41–50  `unk0_cnt`, `unk0_tab`, `cnt_snd1`, `snd1[0]`, `snd1[1]`, `snd1[2]`, `cnt_snd2`, `snd2[0]`, `snd2[1]`, `snd2[2]`
- 51–60  `snd2[3]`, `snd2[4]`, `cnt_snd3`, `snd3[0]`, `snd3[1]`, `snd3[2]`, `rb_effect_on`, `rb_effect`, `rb_effect_fl`, `unk1_cnt`
- 61–70  `unk1_tab[0]`, `unk1_tab[1]`, `unk1_tab[2]`, `unk1_tab[3]`, `unk1_tab[4]`, `effect`, `UNK_2`, `sound_rad`, `sound_vol`, `sound_rnd`
- 71–72  `quest_be`, `class_lim_?`

### questname-e.tsv

- 1–10  `tag_?`, `quest_id`, `quest_prog`, `main_name`, `prog_name`, `description`, `cnt1`, `items[0]`, `items[1]`, `items[2]`
- 11–20  `items[3]`, `items[4]`, `items[5]`, `items[6]`, `items[7]`, `items[8]`, `items[9]`, `items[10]`, `items[11]`, `items[12]`
- 21–30  `items[13]`, `cnt2`, `num_items[0]`, `num_items[1]`, `num_items[2]`, `num_items[3]`, `num_items[4]`, `num_items[5]`, `num_items[6]`, `num_items[7]`
- 31–40  `num_items[8]`, `num_items[9]`, `num_items[10]`, `num_items[11]`, `num_items[12]`, `num_items[13]`, `quest_x`, `quest_y`, `quest_z`, `lvl_min`
- 41–50  `lvl_max`, `quest_type`, `entity_name`, `get_item_in_quest`, `UNK_1`, `UNK_2`, `contact_npc_id`, `contact_npc_x`, `contact_npc_y`, `contact_npc_z`
- 51–60  `restricions`, `short_description`, `cnt3`, `req_class[0]`, `req_class[1]`, `req_class[2]`, `req_class[3]`, `req_class[4]`, `req_class[5]`, `req_class[6]`
- 61–70  `req_class[7]`, `req_class[8]`, `req_class[9]`, `req_class[10]`, `req_class[11]`, `req_class[12]`, `req_class[13]`, `req_class[14]`, `req_class[15]`, `req_class[16]`
- 71–80  `req_class[17]`, `req_class[18]`, `req_class[19]`, `req_class[20]`, `req_class[21]`, `req_class[22]`, `req_class[23]`, `req_class[24]`, `req_class[25]`, `req_class[26]`
- 81–90  `req_class[27]`, `req_class[28]`, `req_class[29]`, `req_class[30]`, `req_class[31]`, `req_class[32]`, `req_class[33]`, `req_class[34]`, `req_class[35]`, `req_class[36]`
- 91–100  `req_class[37]`, `req_class[38]`, `req_class[39]`, `req_class[40]`, `req_class[41]`, `req_class[42]`, `req_class[43]`, `req_class[44]`, `req_class[45]`, `req_class[46]`
- 101–110  `req_class[47]`, `req_class[48]`, `req_class[49]`, `req_class[50]`, `req_class[51]`, `req_class[52]`, `req_class[53]`, `req_class[54]`, `req_class[55]`, `req_class[56]`
- 111–120  `req_class[57]`, `req_class[58]`, `req_class[59]`, `req_class[60]`, `req_class[61]`, `req_class[62]`, `req_class[63]`, `req_class[64]`, `req_class[65]`, `req_class[66]`
- 121–130  `req_class[67]`, `req_class[68]`, `cnt4`, `req_item[0]`, `req_item[1]`, `req_item[2]`, `req_item[3]`, `req_item[4]`, `clan_pet_quest`, `req_quest_complete`
- 131–132  `UNK_3`, `area_id`

### skillgrp.tsv

- 1–10  `skill_id`, `skill_level`, `oper_type`, `mp_consume`, `cast_range`, `cast_style`, `hit_time`, `is_magic`, `ani_char`, `desc`
- 11–17  `icon_name`, `extra_eff`, `is_ench`, `ench_skill_id`, `hp_consume`, `UNK_0`, `UNK_1`

### skillname-e.tsv

- 1–6  `id`, `level`, `name`, `description`, `desc_add1`, `desc_add2`

### weapongrp.tsv

- 1–10  `tag`, `id`, `drop_type`, `drop_anim_type`, `drop_radius`, `drop_height`, `UNK_0`, `drop_meshtex[0]`, `drop_meshtex[1]`, `icon[0]`
- 11–20  `icon[1]`, `icon[2]`, `icon[3]`, `icon[4]`, `icon[5]`, `icon[6]`, `icon[7]`, `icon[8]`, `durability`, `weight`
- 21–30  `material`, `crystallizable`, `projectile_?`, `body_part`, `handness`, `mt_pair_cntm`, `mt_pair_m[0]`, `mt_pair_m[1]`, `mt_pair_cntt`, `mt_pair_t[0]`
- 31–40  `mt_pair_t[1]`, `mt_pair_t[2]`, `item_sound_cnt`, `item_sound[0]`, `item_sound[1]`, `item_sound[2]`, `item_sound[3]`, `drop_sound`, `equip_sound`, `effect`
- 41–50  `random_damage`, `patt`, `matt`, `weapon_type`, `crystal_type`, `critical`, `hit_mod`, `avoid_mod`, `shield_pdef`, `shield_rate`
- 51–60  `speed`, `mp_consume`, `SS_count`, `SPS_count`, `curvature`, `UNK_2`, `is_hero`, `UNK_3`, `effA`, `effB`
- 61–70  `junk1A[0]`, `junk1A[1]`, `junk1A[2]`, `junk1A[3]`, `junk1A[4]`, `junk1B[0]`, `junk1B[1]`, `junk1B[2]`, `junk1B[3]`, `junk1B[4]`
- 71–80  `rangeA`, `rangeB`, `junk2A[0]`, `junk2A[1]`, `junk2A[2]`, `junk2A[3]`, `junk2A[4]`, `junk2A[5]`, `junk2B[0]`, `junk2B[1]`
- 81–90  `junk2B[2]`, `junk2B[3]`, `junk2B[4]`, `junk2B[5]`, `junk3[0]`, `junk3[1]`, `junk3[2]`, `junk3[3]`, `icons[0]`, `icons[1]`
- 91–92  `icons[2]`, `icons[3]`
