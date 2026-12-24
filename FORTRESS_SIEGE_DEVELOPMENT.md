# Castle Siege Architecture & Fortress Siege Development Plan

This document explains how the **Castle Siege** system is currently built in this codebase and details everything that is **missing / pending development** to implement the **Fortress Siege** system (treating a Fortress as a smaller, streamlined Castle).

---

## 1. Current State Summary

- **Castle Siege (`Castle` + `Siege`)**: **Complete and functional.** Includes DB persistence, XML configuration, zone management, registration/approval, siege lifecycle timers, Control/Flame Towers, Holy Artifact engraving (`TakeCastle`), Siege Flags (`SiegeFlag`), Mercenary Tickets & Guards, Manor/Tax integration, respawn/resurrection rules, network packets, and GM commands.
- **Contestable Clan Halls (`ClanHallSiege` + `SiegableHall`)**: **Complete.** Note that `FortressOfResistance` (ID `21`) and `FortressOfTheDead` (ID `64`) in `clanHalls.xml` are **Contestable Clan Halls**, not the Fortress Siege system.
- **Fortress Siege**: **Not implemented in Java/SQL/Config.** Only partial static/client remnants exist:
  - `src/main/resources/data/xml/doors.xml` contains door geometry/stats for 21 fortresses (`fortress_1820_*` through `fortress_2519_*`), but none are linked to any fortress entity.
  - `src/main/java/net/sf/l2j/gameserver/network/NpcStringId.java` contains fortress gate/front string IDs (`1010656`–`1010688`).
  - `src/main/resources/data/html/admin/tele/others/fortress.htm` lists 21 GM teleport locations for fortresses.

---

## 2. How the Castle Siege System Works & Is Built

### 2.1. Persistence & Configuration
- **SQL Tables**:
  - `src/main/resources/sql/castle.sql` (`castle` table): stores `id`, `name`, `taxPercent`, `treasury`, `siegeDate`, `regTimeOver`, `certificates` for the 9 castles.
  - `src/main/resources/sql/siege_clans.sql` (`siege_clans` table): stores `(castle_id, clan_id, type)` where `type` is `OWNER`, `DEFENDER`, `ATTACKER`, or `PENDING`.
  - `src/main/resources/sql/castle_doorupgrade.sql`, `castle_trapupgrade.sql`, `castle_siege_guards.sql`: store door HP upgrades, flame tower trap levels, and neutral NPC guard spawns.
  - `clan_data.hasCastle`: links the owning `Clan` to its `Castle`.
- **XML & Properties**:
  - `src/main/resources/data/xml/castles.xml`: defines each castle's `circletId`, `<artifact>` (`HolyThing` NPC ID), `<controlTowers>`, `<flameTowers>` (with linked zone IDs), `<relatedNpcIds>`, `<spawns>` (`OWNER`, `OTHER`, `CHAOTIC`, `BANISH`), and `<tickets>` (`MercenaryTicket`).
  - `src/main/resources/data/xml/doors.xml`: links doors to castles via `<castle id="..."/>` (parsed by `DoorData`).
  - `src/main/resources/data/xml/zones/`: `SiegeZone.xml` (`castleId`), `CastleZone.xml`, `CastleTeleportZone.xml`, `HqZone.xml`, plus trap zones (`EffectZone.xml` / `DamageZone.xml`).
  - `src/main/resources/config/siege.properties`: `SiegeLength` (120 min), `SiegeClanMinLevel` (4), `AttackerMaxClans` (10), `DefenderMaxClans` (10), `AttackerRespawn` (10000 ms).

### 2.2. Core Entities & Lifecycle
- **`CastleManager`** (`src/main/java/net/sf/l2j/gameserver/data/manager/CastleManager.java`):
  - Initialized in `GameServer.java`.
  - Loads dynamic castle data and owners from SQL, parses `castles.xml`, loads trap upgrades, and creates a `Siege` instance for each `Castle`.
  - Provides spatial and ownership lookups (`getCastleById`, `getCastleByOwner`, `getCastle(x, y, z)`, `getActiveSiege(x, y, z)`).
- **`Castle`** (`src/main/java/net/sf/l2j/gameserver/model/entity/Castle.java`):
  - Holds `SiegeZone`, `CastleZone`, `CastleTeleportZone`, doors, artifacts, tower locations, mercenary tickets, and spawn lists.
  - Handles `engrave(clan, target)` -> `setOwner(clan)` -> `Siege.midVictory()`.
  - Manages door spawning/repairing/upgrading, guard/mercenary spawning, trap upgrades, taxes/treasury, and owner item restrictions (`checkItemsForClan`).
- **`Siegable`** (`src/main/java/net/sf/l2j/gameserver/model/entity/Siegable.java`):
  - Common interface implemented by both `Siege` and `ClanHallSiege`: `startSiege()`, `endSiege()`, `getAttackerClans()`, `getDefenderClans()`, `checkSide(...)`, `checkSides(...)`, `getFlag(Clan)`, `getSiegeDate()`.
- **`Siege`** (`src/main/java/net/sf/l2j/gameserver/model/entity/Siege.java`):
  - State machine using `SiegeStatus` (`REGISTRATION_OPENED`, `REGISTRATION_OVER`, `IN_PROGRESS`) and `ThreadPool` tasks (`startAutoTask`, `siegeStart`, `processSiegeTimer`).
  - **Registration**: validates clan level, existing castle ownership, same-day siege conflicts, alliance side conflicts (`allyIsRegisteredOnOppositeSide`), and side caps. Defenders register as `PENDING` until approved.
  - **`startSiege()`**: cancels if no attackers; otherwise sets `IN_PROGRESS`, banishes non-owners, activates `SiegeZone` (PVP + SIEGE + NO_SUMMON_FRIEND), sets player `siegeState` (`1` attacker, `2` defender), spawns `ControlTower` and `FlameTower`, closes doors, spawns guards/mercenaries, and starts the 120-minute countdown.
  - **`midVictory()`**: triggered when an attacker clan leader finishes engraving the `HolyThing`. If no defenders remain (and only 1 attacker or all attackers share an alliance), ends the siege immediately. Otherwise, former defenders/owner become `ATTACKER`, the new owner and its registered allies become `OWNER`/`DEFENDER`, upgrades are cleared, doors respawn at 50% HP, towers respawn, and foreigners are banished.
  - **`endSiege()`**: announces winner or draw, updates clan reputation (`+1000` / `-1000` / `+500`), updates `HeroManager` diaries, clears `siege_clans`, cleans up flags/towers/guards, repairs doors, deactivates `SiegeZone`, and schedules the next siege (+2 weeks, Sat/Sun 18:00).

### 2.3. Actors, Combat, Skills, Zones & Packets
- **Actors**: `ControlTower` (disables defender resurrection when all destroyed and stops associated guard respawns), `FlameTower` (activates/deactivates `CastleZoneType` trap zones), `HolyThing` (artifact), `SiegeFlag` (attacker HQ), `SiegeGuard` + `SiegeGuardAI`, `SiegeNpc` (registration herald), `SiegeSummon`, `Door`, and castle NPCs (`CastleChamberlain`, `CastleDoorman`, `CastleGatekeeper`, `CastleBlacksmith`, `CastleMagician`, `CastleWarehouseKeeper`).
- **Skills**: `TakeCastle` (`SkillType.TAKE_CASTLE`, requires `ZoneId.CAST_ON_ARTIFACT` and 3D range 200), `L2SkillSiegeFlag` (requires `ZoneId.HQ` and 400 radius separation), `StriderSiegeAssault`.
- **Combat & Respawn**:
  - `Die` (`network/serverpackets/Die.java`): enables "To Castle" and "To Siege HQ" buttons based on active siege side and `Clan.getFlag()`.
  - `MapRegionData.getLocationToTeleport`: handles `TeleportType.CASTLE`, `TeleportType.SIEGE_FLAG`, and Seal of Strife second-nearest-town respawns.
  - `PlayerCast`: blocks resurrection during active siege if defender `getControlTowerCount() == 0` or attacker `getFlag() == null`.
  - `PlayerStatus.getRegenHp`: grants 1.5x HP regen within 200 range of the clan's `SiegeFlag`.
- **Packets & Commands**: `RequestJoinSiege`, `RequestConfirmSiegeWaitingList`, `RequestSiegeAttackerList`, `RequestSiegeDefenderList`, `SiegeInfo`, `SiegeAttackerList`, `SiegeDefenderList`, `AdminSiege` (`//castle`, `//siege`), and user command `SiegeStatus` (`/siegestatus`).

---

## 3. What Is Missing for Fortress Sieges (Pending Development)

Treating a **Fortress** as a **"small castle"** (a lighter-weight `Castle` + `Siege` with shorter siege duration/cooldown, simpler or optional towers/traps, and no Manor/Seven Signs tax complexity), the following components are pending development:

### 3.1. Database & Clan Model
1. **New SQL Tables (`src/main/resources/sql/`)**:
   - `fortress.sql`: `id`, `name`, `siegeDate`, `lastOwnedTime`, `ownerId` (or stored on `clan_data`), plus optional `castleId` / `fortressType` / `supplyLevel` if fortress-castle relations are desired.
   - `fortress_siege_clans.sql` (or extend `siege_clans` with a residence type/discriminator) to persist registered clans.
   - `fortress_siege_guards.sql`: NPC guard spawns per fortress (when NPC-owned or default garrison).
2. **`clan_data` & `Clan.java`**:
   - Add `hasFortress` (or `hasFort`) column to `clan_data` and corresponding `getFortressId()`, `hasFortress()`, `setFortress(int)` in `Clan.java`.
   - Decide ownership rules (e.g., whether a clan owning a Castle can also own a Fortress, and whether a clan can only own 1 Fortress).

### 3.2. XML Data & Configuration
1. **`src/main/resources/data/xml/fortresses.xml`**:
   - Define the 21 fortresses (matching the 21 regions in `doors.xml` and `fortress.htm`): ID, name, artifact/flagpole NPC ID(s), optional control/commander spawns, `relatedNpcIds`, and `<spawns>` (`OWNER`, `OTHER`, `CHAOTIC`, `BANISH`).
2. **`src/main/resources/data/xml/doors.xml` & `DoorData.java`**:
   - Tag existing `fortress_XXXX_XXX` doors with `<fortress id="..."/>` (mirroring `<castle id="..."/>`).
   - Update `DoorData.java` to parse `<fortress id="..."/>` and attach doors to `Fortress`.
3. **Zones (`src/main/resources/data/xml/zones/`)**:
   - Add `SiegeZone.xml` entries for each fortress (`fortressId="..."`).
   - Add `HqZone.xml` entries around each fortress so attackers can plant `SiegeFlag`.
   - Add `FortressZone.xml` (or reuse/generalize `CastleZone` / `ResidenceZone`) for owner-only interior access and `banishForeigners()`.
   - Add `EffectZone` / `CAST_ON_ARTIFACT` zone entries if using `TakeCastle`-style engraving.
4. **NPCs (`src/main/resources/data/xml/npcs/`)**:
   - Add/assign Fortress Herald (`SiegeNpc`), Fortress Guards (`SiegeGuard`), Fortress Artifact/Flagpole (`HolyThing` or `FortressFlagpole`), Fortress Doorman, and Fortress Manager/Gatekeeper NPCs.
5. **Config (`src/main/resources/config/siege.properties` or `fortress.properties`)**:
   - Add Fortress siege settings: `FortressSiegeLength` (e.g., 60 min), `FortressSiegeClanMinLevel`, `FortressMaxAttackers`, `FortressSiegeInterval` (e.g., every 4 hours / daily / weekly), `FortressRegistrationTime`.

### 3.3. Core Java Entities & Manager
1. **`Fortress.java` (`model/entity/Fortress.java`)**:
   - Modeled after `Castle.java` without Manor/Seven Signs/Tax/Mercenary Ticket overhead (unless desired):
     - Fields: `_fortressId`, `_name`, `_ownerId`, `_doors`, `_artifacts`, `_siegeGuards`, `_spawns`, `_siege`, `_siegeDate`, `_siegeZone`, `_fortressZone`.
     - Methods: `engrave(Clan, WorldObject)`, `setOwner(Clan)`, `removeOwner()`, `spawnDoors(boolean)`, `closeDoors()`, `spawnSiegeGuards()`, `despawnSiegeGuards()`, `banishForeigners()`, `getRndSpawn(SpawnType)`.
2. **`FortressManager.java` (`data/manager/FortressManager.java`)**:
   - Modeled after `CastleManager.java`:
     - Loads `fortress` table + `fortresses.xml`, instantiates `FortressSiege` for each fortress.
     - Registered in `GameServer.java`.
     - Lookup helpers: `getFortressById(int)`, `getFortressByOwner(Clan)`, `getFortress(int x, int y, int z)`, `getActiveSiege(WorldObject)` / `getActiveSiege(int x, int y, int z)`.
3. **`FortressSiege.java` (`model/entity/FortressSiege.java` implementing `Siegable`)**:
   - Modeled after `Siege.java` with simplified "small castle" rules:
     - Registration (`registerAttacker`, `unregisterClan`, `checkIfCanRegister`).
     - Auto-task scheduling (`startAutoTask`, `siegeStart`, `processSiegeTimer`).
     - `startSiege()` / `midVictory()` / `endSiege()` lifecycle (zone activation, door closing/respawn, guard spawning/despawning, player `siegeState` updates, reputation rewards, next siege scheduling).

### 3.4. Actors, Skills & Zones Integration
1. **`SiegeZone.java`**:
   - Support `fortressId` in `setParameter(...)` alongside `castleId` and `clanHallId`.
2. **`Door.java`**:
   - Add `_fortress` (`getFortress()`) alongside `_castle`: restrict attacks during active `FortressSiege` to `SiegeSide.ATTACKER`, and announce gate damage/destruction to defenders.
3. **`Npc.java` & Actor Instances**:
   - Add `_fortress` / `getFortress()` / `setFortress(Fortress)` in `Npc.java` (or generalize `Siegable` residence).
   - Update `SiegeNpc.java` to open `SiegeInfo` / status HTMLs for `getFortress()`.
   - Update `SiegeGuard.java` (`isAttackableBy`) to check `getFortress()` and `FortressSiege.isInProgress()`.
   - Implement/update `FortressDoorman` & `FortressManager` NPCs (similar to `CastleDoorman` / `CastleChamberlain` for doors, banishing, and basic buffs/teleports).
4. **Skills**:
   - `TakeCastle.java` (or a new `TakeFortress` skill handler): check `FortressManager.getInstance().getFortress(player)` if `Castle` is null, verify `FortressSiege.isInProgress()`, `isGoodArtifact`, `ZoneId.CAST_ON_ARTIFACT`, and `SiegeSide.ATTACKER`, then call `fortress.engrave(player.getClan(), target)`.
   - `L2SkillSiegeFlag.java`: in `check(...)`, check `FortressManager.getInstance().getActiveSiege(player)` alongside `CastleManager` and `ClanHallManager`.

### 3.5. Player Combat, Respawn & Networking
1. **`Die.java` & `MapRegionData.java`**:
   - `Die`: check `FortressManager.getInstance().getActiveSiege(_creature)` to enable "To Fortress" (owner/defender) and "To Siege HQ" (attacker with `SiegeFlag`) respawn options.
   - `MapRegionData.getLocationToTeleport`: resolve `Fortress` owner/defender spawn (`SpawnType.OWNER` / `CHAOTIC`) and `TeleportType.SIEGE_FLAG` via `FortressSiege.getFlag(clan)`.
2. **`PlayerCast.java` & `PlayerStatus.java`**:
   - `PlayerCast` (`RESURRECT`): check `FortressManager.getInstance().getActiveSiege(_actor)` to enforce `SiegeFlag` / defender resurrection rules.
   - `PlayerStatus.getRegenHp`: apply 1.5x HP regen near `SiegeFlag` when `FortressManager.getInstance().getActiveSiege(_actor)` is active.
3. **Packets**:
   - `RequestJoinSiege.java`, `RequestSiegeAttackerList.java`, `RequestSiegeDefenderList.java`: fall back to `FortressManager.getInstance().getFortressById(_id)` if neither `Castle` nor `SiegableHall` matches.
   - `SiegeInfo.java`, `SiegeAttackerList.java`, `SiegeDefenderList.java`: add constructor/serialization support for `Fortress`.

### 3.6. GM & Player Commands + HTMLs
1. **`AdminSiege.java` (or `AdminFortress.java`)**:
   - Add `//fortress` / `//fortsiege` commands (`start`, `end`, `set`, `remove`, `attack`, `defend`, `clear`, `list`) and admin HTML pages (`admin/fortresses.htm`, `admin/fortress.htm`).
2. **`SiegeStatus.java` (user command `/siegestatus`)**:
   - Include `FortressManager.getInstance().getFortresses()` loop so clan leaders can view member status during a Fortress Siege.
3. **NPC HTMLs**:
   - Add/adapt dialog HTMLs in `data/html/siege/` or `data/html/fortress/` for registration, doormen, and fortress management.
