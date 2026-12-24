# Fortress Siege Implementation Plan

This document outlines the phased implementation plan for the **Fortress Siege** system in `l2custom_acis`, based on the architecture and gap analysis in [FORTRESS_SIEGE_DEVELOPMENT.md](FORTRESS_SIEGE_DEVELOPMENT.md).

---

## Open Design Decisions

Before starting implementation, confirm the following gameplay and scope choices:

1. **Ownership rules**: Can a clan own both a Castle and a Fortress, or only one residence total? Can a clan own at most 1 Fortress?
2. **Siege cadence & duration**: Target siege duration (e.g., 60 minutes), recurrence interval (e.g., every 4 hours / daily / weekly), and registration cutoff before start.
3. **Rollout scope**: Configure all 21 fortresses (matching `src/main/resources/data/html/admin/tele/others/fortress.htm` and `src/main/resources/data/xml/doors.xml`) upfront, or implement the core engine + 1–2 pilot fortresses first and add the remaining XML/zone data afterward.

---

## Phase 1: Database Schema & Clan Model

1. **SQL Tables (`src/main/resources/sql/`)**:
   - Create `fortress.sql` (`id`, `name`, `siegeDate`, `lastOwnedTime`, `ownerId` or linked via `clan_data`).
   - Create `fortress_siege_clans.sql` (or extend `siege_clans.sql` with a residence type discriminator) for `OWNER`, `DEFENDER`, `ATTACKER`, and `PENDING`.
   - Create `fortress_siege_guards.sql` for default/NPC-owned garrison spawns.
   - Update `src/main/resources/sql/clan_data.sql` to add `hasFortress` (`TINYINT NOT NULL DEFAULT 0`).
2. **`Clan.java` (`src/main/java/net/sf/l2j/gameserver/model/pledge/Clan.java`)**:
   - Add `_fortressId`, `getFortressId()`, `hasFortress()`, and `setFortress(int)` alongside `hasCastle()`.
   - Persist `hasFortress` in `INSERT` / `UPDATE` SQL statements.
3. **Configuration**:
   - Add Fortress siege settings (`FortressSiegeLength`, `FortressSiegeClanMinLevel`, `FortressMaxAttackers`, `FortressSiegeInterval`, etc.) to `src/main/resources/config/siege.properties` (or a new `fortress.properties`) and `Config.java`.

---

## Phase 2: Core Entities, Manager & Lifecycle

1. **`Fortress.java` (`src/main/java/net/sf/l2j/gameserver/model/entity/Fortress.java`)**:
   - Modeled after `Castle.java` without Manor/Seven Signs/Tax/Mercenary Ticket complexity:
     - Fields: `_fortressId`, `_name`, `_ownerId`, `_doors`, `_artifacts`, `_siegeGuards`, `_spawns` (`OWNER`, `OTHER`, `CHAOTIC`, `BANISH`), `_siege`, `_siegeDate`, `_siegeZone`, `_fortressZone`.
     - Methods: `engrave(Clan, WorldObject)`, `setOwner(Clan)`, `removeOwner()`, `spawnDoors(boolean)`, `closeDoors()`, `spawnSiegeGuards()`, `despawnSiegeGuards()`, `banishForeigners()`, `getRndSpawn(SpawnType)`.
2. **`FortressSiege.java` (`src/main/java/net/sf/l2j/gameserver/model/entity/FortressSiege.java`)**:
   - Implement `Siegable` (`src/main/java/net/sf/l2j/gameserver/model/entity/Siegable.java`).
   - Mirror `Siege.java` state machine (`SiegeStatus`, `startAutoTask`, `siegeStart`, `processSiegeTimer`), registration validation (`registerAttacker`, `registerDefender`, `unregisterClan`, `checkIfCanRegister`), `startSiege()`, `midVictory()`, and `endSiege()`.
3. **`FortressManager.java` (`src/main/java/net/sf/l2j/gameserver/data/manager/FortressManager.java`)**:
   - Modeled after `CastleManager.java`: load SQL state + `fortresses.xml`, instantiate `FortressSiege` per fortress, and expose `getFortressById`, `getFortressByOwner`, `getFortress(int x, int y, int z)`, and `getActiveSiege(...)`.
   - Initialize `FortressManager.getInstance()` in `src/main/java/net/sf/l2j/gameserver/GameServer.java` right after `CastleManager`.

---

## Phase 3: XML Data, Doors & Zones

1. **`fortresses.xml` (`src/main/resources/data/xml/fortresses.xml`)**:
   - Define each fortress's ID, name, artifact/flagpole NPC ID, `relatedNpcIds`, and `<spawns>` (`OWNER`, `OTHER`, `CHAOTIC`, `BANISH`).
2. **Doors (`src/main/resources/data/xml/doors.xml` & `DoorData.java`)**:
   - Tag existing `fortress_*` doors in `doors.xml` with `<fortress id="..."/>`.
   - Update `src/main/java/net/sf/l2j/gameserver/data/xml/DoorData.java` to parse `<fortress id="..."/>`, attach doors to `Fortress`, and clear/reload them in `reload()`.
3. **Zones (`src/main/resources/data/xml/zones/`)**:
   - Update `src/main/java/net/sf/l2j/gameserver/model/zone/type/SiegeZone.java` `setParameter(...)` to accept `fortressId` alongside `castleId` and `clanHallId`.
   - Add fortress entries to `SiegeZone.xml`, `HqZone.xml`, `EffectZone.xml` (for `CAST_ON_ARTIFACT`), and `FortressZone.xml` (plus `FortressZone.java` or a generalized residence zone for owner access and `banishForeigners()`).

---

## Phase 4: Actors, Skills, Combat & Respawn Integration

1. **Actors**:
   - `Door.java`: add `_fortress` / `getFortress()` so attackers can damage gates during active `FortressSiege` and defenders receive gate warnings.
   - `Npc.java`, `SiegeNpc.java`, `SiegeGuard.java`: add `getFortress()` / `setFortress(Fortress)` support for registration dialogs and combat targeting.
   - Add `FortressDoorman` / `FortressManager` NPCs (or generalize existing doorman/manager handlers) for door control and banishing.
2. **Skills**:
   - `src/main/java/net/sf/l2j/gameserver/handler/skillhandlers/TakeCastle.java`: fall back to `FortressManager.getInstance().getFortress(player)` when `Castle` is null, validate `FortressSiege.isInProgress()`, `ZoneId.CAST_ON_ARTIFACT`, artifact match, and `SiegeSide.ATTACKER`, then call `fortress.engrave(...)`.
   - `src/main/java/net/sf/l2j/gameserver/skills/l2skills/L2SkillSiegeFlag.java`: include `FortressManager.getInstance().getActiveSiege(player)` in `check(...)`.
3. **Respawn, Resurrection & Regen**:
   - `Die.java` & `MapRegionData.java`: support `FortressManager.getInstance().getActiveSiege(...)` for "To Fortress" and "To Siege HQ" respawns.
   - `src/main/java/net/sf/l2j/gameserver/model/actor/cast/PlayerCast.java` & `PlayerStatus.java`: enforce `SiegeFlag` / defender resurrection blocks and 1.5x HP regen near `SiegeFlag` during active fortress sieges.

---

## Phase 5: Packets, Commands & HTMLs

1. **Network Packets**:
   - `src/main/java/net/sf/l2j/gameserver/network/clientpackets/RequestJoinSiege.java`, `RequestSiegeAttackerList.java`, `RequestSiegeDefenderList.java`: fall back to `FortressManager.getInstance().getFortressById(_id)`.
   - `SiegeInfo.java`, `SiegeAttackerList.java`, `SiegeDefenderList.java`: add `Fortress` overloads/handling.
2. **Commands & HTMLs**:
   - Update `AdminSiege.java` (or add `AdminFortress.java`) with `//fortress` / `//fortsiege` commands and admin HTMLs.
   - Update `SiegeStatus.java` (`/siegestatus`) to include `FortressManager.getInstance().getFortresses()`.
   - Add NPC dialog HTMLs in `src/main/resources/data/html/fortress/` (or `siege/`).

---

## Phase 6: Verification

1. Compile the project and verify `GameServer` startup loads `fortresses.xml`, `fortress` SQL tables, doors, and zones with zero warnings or errors.
2. Test the full siege lifecycle in-game via GM commands:
   - Registration (`Attacker` / `Defender`)
   - `startSiege()` (zone activation, door closing, guard spawning)
   - Gate destruction & `SiegeFlag` placement + respawn
   - `TakeCastle` engraving (`midVictory()`)
   - `endSiege()` and ownership persistence across server restart
