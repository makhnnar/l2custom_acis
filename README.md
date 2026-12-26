# reimagined-world-of-aden

Thi project starts as a fork of the l2acis interlude emulator in the version 382 and don't pretend to be an image of the same. To know more about please visit: https://gitlab.com/Tryskell/acis_public.

It has a lot of modifications for custom and fun servers, trying to change the original game experience.

Some of those modifications are:

 - Enable/Disable attack from mounts with equipped weapon
 - Enable/Disable grade penalty
 - Migrated from ant build scripting to gradle
 - Basic API to modify on Air some server values
 - Damage over time effect that can be applied to movement or casting user actions
 - Modified skill tress for every class like:
   - Summoners
   - Archers
   - Healers
   - Drawfs
   - Dual warriors
   - Single words warriors
   - Orc warriors
 - A set of new and unique skills
 - Modify some base quests
 - Created new ones like:
   - Researchers of the forbidden knowledge
   - Researches of Cruma Tower
   - Researches of the Giants Cave
   - Researches of the Tower of Insolence

 *Develop modifications*

 - Gradle build system

 *Server modifications*

 - enable an easy NPC creation proccess with python scripting

 *How to build your version*
 
 - Run the build gradle command
 - Run the task copyDependenciesToLibFolder

*Running the development game server*

- Edit XML under `src/main/resources/data/xml`.
- Run `./gradlew runGameServer` or select **GameServer (synced)** in IntelliJ. Both copy the XML to `bin/main/data/xml` before starting the server.
- To refresh the copy without starting the server, run `./gradlew syncDevXml`.
- XML changes require restarting the server or using its skill reload command to take effect in a running process.
- Docker images use the source XML at build time. Rebuild the image after changing it.

*How to add an special ability to an item*

- For server side
  - create a skill on the skill xml files with the special ability
  - create a new item on the item xml files with the skill id of the special ability
  - add the item to the item list of the npc that will sell it

*How to add an armor set to the game*

- For server side
  - create a skill on the skill xml files with the armor set skill
  - create a new row on the armorSets xml file with the armor set skill id attached to the armor set

*XML data editor*

- Run the local Bun-based editor in `xml-editor/` to browse and edit the XML files under `src/main/resources/data/xml`.
- See [`xml-editor/README.md`](xml-editor/README.md) for setup and details about the XML folder structure and editor features.

*NPC HTML menus*

- See [`NPC_HTML_MENUS_TUTORIAL.md`](NPC_HTML_MENUS_TUTORIAL.md) for how NPC HTML bypasses route to Java and how to add custom menu actions.

## Docker

Run the complete stack with:

```sh
docker compose up --build -d
```

### Services and endpoints

| Service | Local URL or address | Protocol/port | Purpose |
| --- | --- | --- | --- |
| Operations dashboard | <http://localhost:8088> | HTTP, port `8088` | Server logs and runtime configuration controls |
| phpMyAdmin | <http://localhost:8089> | HTTP, port `8089` | Browser-based MariaDB administration |
| CMS configuration API | <http://localhost:8088/serverConfig>, <http://localhost:8088/playersConfig>, <http://localhost:8088/npcsConfig>, <http://localhost:8088/loginServerConfig>, <http://localhost:8088/clanConfig>, <http://localhost:8088/eventConfig> | HTTP, port `8080` inside the Compose network | Runtime configuration API exposed through the operations dashboard |
| Login server | `localhost:2106` | TCP, port `2106` | Lineage II client login endpoint |
| Login/gameserver bridge | `localhost:9014` | TCP, port `9014` | Authentication and communication link from the game server to the login server |
| Game server | `localhost:7777` | TCP, port `7777` | Lineage II game client endpoint |
| MariaDB | `localhost:3306` | MySQL/MariaDB, port `3306` | ACIS database; database name `acis`, user `root`, no password |

The dashboard and phpMyAdmin can be opened in a web browser after the
Compose stack is running. The CMS API is an internal service at
`http://gameserver:8080`; only the dashboard routes are published through
<http://localhost:8088>. The dashboard reads the login and game log volumes
and edits runtime configuration resources through `cmsAPI`. Applying a
configuration changes the running process in memory. It does not currently
write those changes back to the mounted properties files, so changes reset
when the server restarts.

### XML data editor

The separate XML data editor runs locally with Bun:

```sh
cd xml-editor
bun run dev
```

Open <http://localhost:3000> by default. Set `PORT` to use a different local
port. See [`xml-editor/README.md`](xml-editor/README.md) for editing and test
instructions.

If `gameserver-registration` reports that `GameServerProvisioner` cannot be
found, rebuild the project image without cache and recreate the services:

```sh
docker compose build --no-cache loginserver gameserver gameserver-registration
docker compose up -d --force-recreate
```

The Gradle build packages `l2jserver.jar` into the login and game `libs`
directories. The registration command loads the provisioner from the login
`libs` directory. To inspect a registration failure, run:

```sh
docker compose logs gameserver-registration
```

Compose waits for MariaDB, initializes the L2 schema if it is empty, and
registers or recovers the GameServer identity before starting loginserver and
gameserver. The identity is kept in the `game_identity` volume and reused on
subsequent starts. If the identity conflicts with the database registration,
setup fails instead of silently creating another registration.

To deliberately rebuild the L2 tables and data, stop both servers and run the
explicit destructive setup mode:

```sh
docker compose stop loginserver gameserver
docker compose run --rm -e DB_SETUP_MODE=fresh database-setup
docker compose run --rm gameserver-registration
docker compose up -d
```

The fresh mode deletes and recreates the L2 tables in the configured
`acis` database; it does not remove Docker volumes. Back up the database
before using it:

```sh
docker compose exec -T db mariadb-dump -uroot acis > acis-backup.sql
```

`docker compose down` preserves the database and GameServer identity. Avoid
`docker compose down -v` unless you explicitly intend to delete those volumes.


## System file additions from XML data

The following XML-defined elements were added to the client system tables. Item names come from `data/xml/items`; skill names and levels come from `data/xml/skills`.

### Weapons

Added to `system/weapongrp.tsv` and `system/itemname-e.tsv`:
- `9301` — Mace of Mehimoloth
- `9302` — Spirit Bow of Azrael
- `9303` — Murzaraels Agony Dagger
- `9727` — Unknown Scarlet
- `9954` — Unknow Antharas Dual Blade
- `14001` — Demonic Sword Zariche
- `14649` — Unknown Demonic Weapon

The custom cursed weapon client definitions use these demonic weapon UI matches: `9301` Mace of Mehimoloth → `14650` Demonic Rod; `9302` Spirit Bow of Azrael → `14644` Demonic Spirit Bow; `9303` Murzaraels Agony Dagger → `14640` Demonic Agony Splitter. Their item descriptions and associated skill icons were updated to match.

### Armors

Added to `system/armorgrp.tsv` and `system/itemname-e.tsv`:
- `18` — Leather Shield
- `19` — Small Shield
- `20` — Buckler
- `102` — Round Shield
- `103` — Tower Shield
- `104` — Shield of Victory
- `105` — Implosion Shield
- `106` — Dark Dragon Shield
- `107` — Composite Shield
- `108` — Masterpiece Shield
- `109` — Shield of Solar Eclipse
- `110` — Doom Shield
- `111` — Shield of Pledge
- `625` — Bone Shield
- `626` — Bronze Shield
- `627` — Aspis
- `628` — Hoplon
- `629` — Kite Shield
- `630` — Square Shield
- `631` — Eldarake
- `632` — Knight's Shield
- `633` — Zubei's Shield
- `634` — Dragon Shield
- `635` — Wolf Shield
- `636` — Shining Dragon Shield
- `637` — Shield of Valor
- `638` — Glorious Shield
- `639` — Red Flame Shield
- `640` — Elven Crystal Shield
- `641` — Dark Crystal Shield
- `642` — Elven Vagian Shield
- `643` — Dark Vagian Shield
- `644` — Hell Shield
- `645` — Art of Shield
- `646` — Shield of Silence
- `647` — Gust Shield
- `648` — Prairie Shield
- `649` — Shield of The Underworld
- `650` — Shield of Concentration
- `651` — Ace's Shield
- `652` — Guardian's Shield
- `653` — Marksman Shield
- `654` — Shield of Mana
- `655` — Sage's Shield
- `656` — Paradia Shield
- `657` — Inferno Shield
- `658` — Shield of Black Ore
- `659` — Shield of Summoning
- `660` — Otherworldly Shield
- `661` — Elemental Shield
- `662` — Shield of Phantom
- `663` — Shield of Grace
- `664` — Shield of Holy Spirit
- `665` — Phoenix Shield
- `666` — Cerberus Shield
- `667` — Shield of Aid
- `668` — Shield of Blessing
- `669` — Flame Shield
- `670` — Shield of Bravery
- `671` — Blood Shield
- `672` — Absolute Shield
- `673` — Avadon Shield
- `674` — Divine Shield
- `709` — Leather Shirt
- `710` — Hard Leather Shirt
- `711` — Piece Bone Breastplate
- `712` — Half Plate Armor
- `713` — Leather Pants
- `714` — Hard Leather Pants
- `715` — Piece Bone Gaiters
- `716` — Plate Gaiters
- `717` — Leather Gloves
- `718` — Hard Leather Gloves
- `719` — Crafted Leather Gloves
- `720` — Reinforced Gloves
- `721` — Leather Boots
- `722` — Hard Leather Boots
- `723` — Crafted Leather Boots
- `724` — Reinforced Boots
- `945` — Skeleton Buckler
- `1328` — Shield of Grace
- `1329` — Shield of Victory
- `1330` — Zubei's Shield
- `1331` — Otherworldly Shield
- `1332` — Knight's Shield
- `2493` — Brigandine Shield
- `2494` — Plate Shield
- `2495` — Chain Shield
- `2496` — Dwarven Chain Shield
- `2497` — Full Plate Shield
- `2498` — Shield of Nightmare
- `4222` — Dream Shield
- `4223` — Ubiquitous Shield
- `5292` — Sealed Dark Crystal Shield
- `5315` — Sealed Shield of Nightmare
- `5799` — Nephilim Lord
- `6377` — Imperial Crusader Shield
- `6678` — Sealed Imperial Crusader Shield
- `6721` — Monster Only(Shield of Imperial Warlord Zombie)
- `6902` — Pledge Shield
- `6918` — Monster Only (Shield of Silenos)
- `6919` — Monster Only (Shield of Ketra Orc)
- `7014` — Monster Only (Shield of Dark Dragon)
- `7015` — Shield of Castle Pledge
- `8210` — Monster Only (Monk Warrior Shield)
- `9036` — Shadow Item: Bone Shield
- `9044` — Shadow Item: Hoplon
- `9056` — Shadow Item: Composite Shield
- `9070` — Shadow Item: Zubei's Shield
- `9084` — Shadow Item: Dark Crystal Shield
- `9129` — Shadow Item: Shield of Nightmare

### Skills

Added to `system/skillgrp.tsv` and `system/skillname-e.tsv`. Levels below are the added levels for each skill ID:
- `240` — Expertise C Deleted (level 1)
- `241` — Expertise B Deleted (level 1)
- `242` — Expertise A Deleted (level 1)
- `243` — Expertise S Deleted (level 1)
- `607` — Reflect Hit (level 1–3)
- `608` — Detect Enemy Weakness (level 1)
- `610` — Holy Flare (level 1–9)
- `611` — Mass Might of Heaven (level 1–10)
- `612` — Divine Blow (level 1–9)
- `613` — Judgment of Light (level 1–10)
- `614` — Transcendence (level 1–9)
- `615` — Thunder Weakness (level 1–9)
- `845` — Raining Stunning Shot (level 1)
- `846` — Inmutation (level 1)
- `847` — Angry Wind (level 1)
- `848` — Pirate Eye (level 1)
- `2167` — Scroll of SP (level 4)
- `2213` — Escape - to X Town (level 22)
- `2214` — Scroll of Escape to Talking Island (level 6–9)
- `2274` — Fisherman's Potion (level 9)
- `3600` — Special Ability: Anger (level 10)
- `3601` — Special Ability: Haste (level 10)
- `3602` — Special Ability: Guidance (level 10)
- `3700` — Mace of Mehimoloth (level 1–10)
- `3701` — Spirit Bow of Azrael (level 1–10)
- `3702` — Murzaraels Agony Dagger (level 1–10)
- `3704` — Create Cursed Arrow (level 1)
- `3705` — Shot of Death (level 1)
- `3706` — Blow of Death (level 1)
- `3707` — Demonic rage (level 1)
- `3708` — Cursed Vortex (level 1)
- `3709` — Perpetual Suffering (level 1)
- `3710` — Mana Drain (level 1–10)
- `3711` — Rupture (level 1–10)
- `3712` — Fury of madness (level 1)
- `3713` — Hammer of God (level 1–9)
- `3714` — Dark Magic (level 1)
- `4051` — Cubic Heal (level 8)
- `4053` — Decrease P.Atk (level 9–16)
- `4262` — Holiday Wind Walk (level 1)
- `4265` — Holiday Might (level 1)
- `4266` — Holiday Shield (level 1)
- `4271` — Increase Force (level 8)
- `4333` — Resist Dark Attack (level 6)
- `4337` — Resist Sacred Attack (level 6)
- `4379` — Resist Pole Arm (level 6)
- `4388` — Resist Paralysis (level 6)
- `4389` — Resist Mental Derangement (level 6)
- `5115` — Cubic Hate (level 5–12)
- `5116` — Hold (level 5–12)
- `5186` — Pet Haste (level 2)
- `5187` — Pet Vampiric Rage (level 2–4)
- `5188` — Pet Regeneration (level 2–3)
- `5189` — Pet Blessed Body (level 2–6)
- `5190` — Pet Blessed Soul (level 2–6)
- `5191` — Pet Guidance (level 2–3)
- `5192` — Pet Wind Walk (level 2)
- `5193` — Pet Acumen (level 2–3)
- `5194` — Pet Empower (level 2–3)
- `5195` — Pet Greater Heal (level 4–12)
- `5605` — Power of Apella (level 1)
- `5607` — Power of Apella (level 1–2)
- `5608` — Power of Apella (level 1–2)
- `7004` — Dispel Petrification (level 1)
- `7005` — Greater Chant of Vampire (level 1–3)
- `7006` — The Love of Pa'agrio (level 1–12)
- `7007` — Greater Seal of Flame (level 1–3)
- `7254` — Core Heavy Armor Set (level 1)
- `7255` — Core Light Armor Set (level 1)
- `7256` — Core Robe Set (level 1)
- `9099` — Demonic Mace Mehimoloth (level 1–10)
