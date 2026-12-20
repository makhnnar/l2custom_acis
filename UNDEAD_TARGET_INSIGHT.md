# Undead target recognition and effect application

## Summary

In this repository, "undead" is a template race, not a name or player class:

- `NpcRace.UNDEAD` is the second enum value, so it has ordinal `1`.
- An NPC becomes undead when NPC skill `4416` has level `1`. `NpcData` extracts this special skill as `raceId`, and `NpcTemplate.setRace(1)` stores `NpcRace.UNDEAD`.
- `Creature.isUndead()` is false by default.
- `Npc.isUndead()` returns true only when `NpcTemplate.getRace() == NpcRace.UNDEAD`.
- `Servitor.isUndead()` does the same check against its template race.
- `Player.isUndead()` is not overridden, so a normal player is not detected as undead.

Relevant code:

- `src/main/java/net/sf/l2j/gameserver/enums/actors/NpcRace.java`
- `src/main/java/net/sf/l2j/gameserver/model/actor/template/NpcTemplate.java`
- `src/main/java/net/sf/l2j/gameserver/data/xml/NpcData.java`
- `src/main/java/net/sf/l2j/gameserver/model/actor/Creature.java`
- `src/main/java/net/sf/l2j/gameserver/model/actor/Npc.java`
- `src/main/java/net/sf/l2j/gameserver/model/actor/instance/Servitor.java`

## How a mob is marked undead

`NpcData` scans each NPC's `<skills>` block. Skill `4416` is reserved as `L2Skill.SKILL_NPC_RACE`; the skill level is interpreted as the race ID instead of loaded as an ordinary skill:

```xml
<skill id="4416" level="1"/>
```

Level `1` means `NpcRace.UNDEAD`, because the enum is ordered with `UNKNOWN` at ordinal `0` and `UNDEAD` at ordinal `1`.

`NpcTemplate.setRace()` currently accepts race IDs `1` through `23`, then assigns:

```java
_race = NpcRace.VALUES[raceId];
```

The result is exposed through:

```java
return getTemplate().getRace() == NpcRace.UNDEAD;
```

Therefore, custom mobs should be marked undead by adding `<skill id="4416" level="1"/>`, not by adding the word "Undead" to their name.

## Target handler flow

Every skill target type is mapped to an `ITargetHandler` through `TargetHandler`. `L2Skill.getTargetList()` and `L2Skill.meetCastConditions()` delegate to the handler registered for `_targetType`.

Relevant types:

- `UNDEAD`
- `AURA_UNDEAD`
- `AREA_UNDEAD`

The handlers are registered in `TargetHandler` and implemented in:

- `src/main/java/net/sf/l2j/gameserver/handler/targethandlers/TargetUndead.java`
- `src/main/java/net/sf/l2j/gameserver/handler/targethandlers/TargetAuraUndead.java`
- `src/main/java/net/sf/l2j/gameserver/handler/targethandlers/TargetAreaUndead.java`

### `UNDEAD`

`TargetUndead.getTargetList()` returns the selected target unchanged. `getFinalTarget()` also returns the selected target.

Its cast-condition method currently:

1. Rejects a dead target.
2. Does **not** reject a living non-undead target, because the `!target.isUndead()` block is commented out.
3. If `target.isUndead()` is true, manually creates an `EffectSlow` and adds it to the target.

Consequences:

- `UNDEAD` is currently a label for custom behavior, not a hard undead-only filter.
- To make it genuinely undead-only, restore or replace the commented check:

```java
if (!target.isUndead())
{
    caster.sendPacket(
        SystemMessage.getSystemMessage(SystemMessageId.S1_CANNOT_BE_USED)
            .addSkillName(skill));
    return false;
}
```

- The manual `EffectSlow` branch should be treated as existing custom logic, not as the standard effect-application path. Normal skill effects are still run by the casting pipeline after target selection.

Other XML skills using `UNDEAD` include Hold Undead and Turn Undead. Might of Heaven and Disrupt Undead now use `ONE` so they can damage any valid target.

### `AURA_UNDEAD`

`TargetAuraUndead` scans creatures in `skillRadius`, checks line of sight and death state, and only adds attackable creatures to the target list.

It contains a custom slow branch:

```java
if (target.isUndead())
{
    // apply EffectSlow to target
}
```

This branch is separate from each looped creature. It does not test `creature.isUndead()` and therefore does not actually filter the aura recipients by race.

As written:

- The slow is applied only if the handler's originally selected `target` is undead.
- It can execute once for every valid creature found in the aura loop.
- An attackable creature that is not undead can still be included in the target list.
- Players are not recognized as undead because `Creature.isUndead()` and `Player` behavior do not provide a player undead race.

### `AREA_UNDEAD`

`TargetAreaUndead` starts with the selected target, then scans nearby creatures.

It has the same custom slow branch pattern:

```java
if (target.isUndead())
{
    // apply EffectSlow to target
}
```

Again, this uses the original `target`, not each `creature`, and the nearby loop does not filter on `creature.isUndead()`. It only excludes the caster and dead/line-of-sight-failing creatures, then applies normal attackability checks.

## Applying effects conditionally to undead targets

There are two different mechanisms in this repository.

### 1. Direct Java race check

Use the runtime polymorphic check:

```java
if (target.isUndead())
{
    // Apply the custom effect or branch.
}
```

This recognizes:

- NPCs whose `NpcTemplate` race is `UNDEAD`.
- Servitors whose template race is `UNDEAD`.
- Not a normal player, because `Player` inherits the default `Creature.isUndead()` implementation.

For a custom mob, prefer checking a concrete NPC race:

```java
if (target instanceof Npc
    && ((Npc) target).getTemplate().getRace() == NpcRace.UNDEAD)
{
    // Apply the mob-only branch.
}
```

For iterating a target list, check each recipient:

```java
for (Creature creature : creatures)
{
    if (creature.isUndead())
    {
        // Apply the effect to creature, not to target.
    }
}
```

### 2. XML effect condition

An effect's function can be restricted with:

```xml
<target race_id="1" />
```

This parses to `ConditionTargetRaceId`, which checks:

```java
effected instanceof Npc
&& raceIds.contains(((Npc) effected).getTemplate().getRace().ordinal());
```

Important details:

- `race_id="1"` means undead.
- The condition only accepts `Npc` instances.
- Although `Servitor.isUndead()` exists, a servitor is a `Playable`/`Summon`, not an `Npc`, so it fails this XML `instanceof Npc` condition.
- A normal `Player` fails for the same reason.
- Other race IDs can be listed as comma-separated values, as supported by `DocumentBase`.

To gate the **whole effect** while allowing the skill to hit other target races, put the condition first inside `<for>`:

```xml
<for>
    <cond>
        <target race_id="1"/>
    </cond>
    <effect name="Debuff" time="10" val="0.4" effectPower="80"
            effectType="DEBUFF" stackOrder="2" stackType="undead_slow" count="10">
        <mul stat="mDef" val="0.5"/>
        <mul stat="runSpd" val="0.4"/>
    </effect>
</for>
```

`DocumentBase.parseTemplate()` passes this condition to the `EffectTemplate`; `EffectTemplate.getEffect()` evaluates it against the actual recipient before the effect is created. The skill's `power` damage remains independent and still applies to any valid target. A `<target>` nested under `<mul>` only guards that stat function, not the whole effect.

The XML parser must skip leading whitespace before reading the initial `<cond>` in `<for>`. Without that, pretty-printed XML can cause the condition to be missed and the effect to attach unconditionally.

## Recommended implementation pattern

For a skill that can damage any valid target but has extra effects against undead:

1. Use the normal target shape (`ONE` for a single target, `AREA` for an area skill), not `UNDEAD`.
2. Keep the skill's damage power outside the undead condition.
3. Wrap each undead-only `<effect>` in a `<cond><target race_id="1"/></cond>` within `<for>`.
4. Put the condition inside a `<mul>` only when that one stat modifier—not the whole effect—should be race-specific.
5. Mark undead NPC templates with skill `4416` level `1`.
6. Avoid applying effects from target handlers; let the effect pipeline create and schedule XML effects for each actual recipient.

Example corrected single-target guard:

```java
if (target.isDead())
{
    caster.sendPacket(SystemMessageId.INVALID_TARGET);
    return false;
}

if (!target.isUndead())
{
    caster.sendPacket(
        SystemMessage.getSystemMessage(SystemMessageId.S1_CANNOT_BE_USED)
            .addSkillName(skill));
    return false;
}

return true;
```

Example recipient loop:

```java
for (Creature creature : creatures)
{
    if (!creature.isUndead())
        continue;

    // Apply the undead-specific effect directly to creature.
}
```

## Conditions on example skills

- `Might of Heaven` (1028) and `Disrupt Undead` (1031) in `skills/1000-1099.xml` use `target="ONE"` and gate their full debuffs, including run-speed reductions, on `race_id="1"`.
- `Hold Undead` in `skills/1000-1099.xml` and `Turn Undead` in `skills/1400-1499.xml` retain `target="UNDEAD"`.
- Custom skills with `AURA_UNDEAD` or `AREA_UNDEAD` exist in `skills/0000-0099.xml`, `skills/0100-0199.xml`, `skills/0600-0699.xml`, and `skills/1000-1099.xml`.

## Known implementation traps

- `UNDEAD` is a target-handler selector, not a dynamic property carried with the selected creature.
- In the current `TargetUndead` handler, the undead-only cast guard is commented out, so it permits any living target.
- `AURA_UNDEAD` and `AREA_UNDEAD` test the selected target instead of every recipient.
- `AURA_UNDEAD` and `AREA_UNDEAD` can apply the custom slow repeatedly.
- `TargetUndead` manually adds `EffectSlow` during cast-condition validation instead of using the normal XML effect scheduling path.
- In `DocumentBase.parseTemplate()`, leading formatting whitespace must be skipped before detecting a `<cond>` child.
- `<target race_id="1"/>` is NPC-only by `instanceof Npc`; it does not include normal players or undead servitors.
- A mob is undead by race template/skill `4416`, not by its display name or class name.
