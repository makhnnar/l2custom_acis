# Skills package: code-quality and refactoring suggestions

## Scope and intent

This review covers `src/main/java/net/sf/l2j/gameserver/skills` and its subpackages. The package has 148 Java files. Most condition, effect, function, and specialized-skill classes already represent focused behaviors; the main readability and change-isolation opportunities are the central classes and duplicated orchestration around them.

The goal should be to make each class have one reason to change and to make adding a skill behavior rely on a focused extension point rather than edits to several central switches. Lower line counts can help readability, but moving code into cohesive collaborators may increase the total number of lines. Avoid optimizing raw LOC at the cost of more indirection.

## Highest-value opportunities

### 1. Split `L2Skill` by responsibility, without breaking its callers

`L2Skill.java` is 1,423 lines and combines several distinct concerns:

- It reads and parses `StatSet` configuration in its constructor (including enum lists, shared-reuse IDs, weapon masks, and extractable products).
- It stores a very broad set of skill properties and exposes their getters.
- It checks weapon and preconditions (`getWeaponDependancy`, `checkCondition`).
- It creates and schedules effects (`getEffects`, `getEffectsSelf`) and materializes stat functions (`getStatFuncs`).
- It classifies skills through switches (`isSkillTypeOffensive`, `isDamage`, `isAOE`, `canTargetCorpse`).
- It delegates targeting to `TargetHandler` (`getTargetList`, `getFinalTarget`, `meetCastConditions`).

**Suggested composition**

- Introduce a `SkillDefinition` (or `SkillMetadata`) value object for the immutable properties parsed from `StatSet`. Group fields only where the values form a concept used together, such as costs, timing, and effect metadata; do not make a wrapper for every field.
- Move parsing and validation into a focused `SkillDefinitionParser`. Keep `L2Skill(StatSet)` and existing getters as compatibility seams while implementations migrate, since skill subclasses and many server systems depend on this API.
- Extract effect application into one `SkillEffectApplicator` used by the creature and cubic overloads. It should share the common template iteration, success calculation, instantiation, and scheduling while taking the actual caster/owner and any distinct feedback policy as input. Preserve the different rules for creature casters and cubics rather than hiding them behind booleans.
- Keep the effect applicator's runtime operations behind a small injected interface. Production delegates to `Formulas`, `EffectTemplate`, and effect scheduling; tests can supply a fake without constructing players, network packets, or running the game scheduler.
- Keep target selection in the existing `TargetHandler` strategy. The methods on `L2Skill` can remain thin delegators; a second targeting abstraction would duplicate the current extension point.
- Consider centralizing skill-type classifications as explicit metadata or focused policies, so adding a `SkillType` does not require updating unrelated switches in `L2Skill`. First define and test the behavior of each classification, especially defaults based on debuff and target type.

This keeps `L2Skill` as the skill-facing API and shared domain object, but removes configuration parsing and effect orchestration as independent reasons for it to change.

### 2. Divide `Formulas` into calculation domains

`Formulas.java` is 1,323 lines and contains largely unrelated families of calculations: physical/blow/magic damage, critical and shield checks, hit/evasion, skill/effect success and vulnerability, cast timing and interruption, stat bonus tables, fall damage, and karma calculations. A change to one gameplay formula currently lands in the same class as the others.

**Suggested composition**

- Extract cohesive calculation units such as `DamageCalculator`, `SkillSuccessCalculator`, and `HitAndDefenseCalculator`. A separate stat-bonus utility can own the precomputed bonus tables; karma calculations can move to a player-progression domain if that fits existing package boundaries.
- Keep shared sub-calculations close to the domain that owns them. For example, effect and skill success should share the same resistance and level-modifier logic rather than copy it into separate calculators.
- Retain `Formulas` as a temporary static facade delegating to the new units. This avoids changing the many existing call sites in `CreatureAttack`, `CreatureCast`, skills, effects, and `Cubic` in one risky migration.
- Preserve formula order, random sampling, logging, and damage boundaries during extraction. These methods encode gameplay behavior, so extract first and change formulas only with focused regression tests.

Avoid one class per formula or a generic "calculation pipeline" with many tiny collaborators. Split by stable gameplay responsibility, not by method count.

### 3. Make effect creation an explicit extension boundary

`EffectTemplate` combines effect configuration, reflective class/constructor lookup (`Class.forName` in its constructor), condition checking, effect construction, and attached function-template storage. `FuncTemplate` independently repeats reflective lookup and construction for stat functions. Construction failures in these paths are handled differently and can result in logged errors or `null` at runtime.

**Suggested composition**

- Keep templates focused on immutable configuration and attachment data.
- Move constructor resolution and instance creation into focused `EffectFactory` and `FuncFactory` collaborators. Resolve and validate constructors when templates load, so invalid effect/function names fail at data loading with the skill/template context rather than silently skipping behavior during play.
- Use typed factory contracts for the constructors; keep the XML-facing names as the stable configuration contract. If a registry is introduced, allow independent registration rather than a central type switch that must be edited for every new effect.
- Standardize whether a failed creation is a load-time error or a runtime error. Do not silently turn an invalid template into a missing effect.

The existing subclasses are already a useful open/closed extension mechanism. Keep adding behaviors as focused `AbstractEffect` or `Func` implementations; avoid growing `EffectTemplate` into a switch over all effect types.

### 4. Separate effect lifecycle coordination from presentation

`AbstractEffect` owns effect state, timing, scheduled-task management, start/action/exit callbacks, function materialization, and status-icon packet updates. Its `scheduleEffect` method also relies on deliberate switch fall-through between lifecycle states, which makes the state transitions harder to scan and test.

**Suggested composition**

- Keep effect-specific behavior behind the existing `onStart`, `onActionTime`, and `onExit` hooks.
- Make lifecycle transitions explicit in a small lifecycle coordinator (or clearly separated transition methods) responsible for state changes and task scheduling. Keep the effect as the source of the domain state and callbacks; do not create a generic workflow framework.
- Move the repeated abnormal-status, party, and Olympiad icon formatting into a focused presentation helper only if it can share the common state/duration rules without obscuring packet-specific behavior.
- Add lifecycle tests for created/acting/finishing transitions, periodic effects, deactivation/reactivation, and exit cleanup before moving scheduling code. The current scheduler and callbacks interact, so this is a higher-risk extraction than the `L2Skill` or `Formulas` splits.

### 5. Preserve the simple condition tree; tighten its boundary

`Condition`, `ConditionLogicAnd`, `ConditionLogicOr`, and `ConditionLogicNot` already model focused predicate composition, which is preferable to a monolithic condition evaluator. Keep this tree rather than adding a second rules engine. The `Condition.test(Creature, Creature, Item)` overload discarded the supplied item; the implementation now passes it through and includes a regression test. `FuncTemplate` also now passes an item's definition into its attach condition.

The base `Condition.test` also mixes predicate evaluation, listener notification, and player status broadcasting. If that broadcast policy grows, extract the notification side effect behind a narrow collaborator; do not introduce a general event bus for a single notification.

## Composition guidance for the methods

Prefer methods that read as a short sequence of named domain steps:

- `L2Skill.getEffects`: validate eligibility → evaluate each template → create/schedule successful effects → report failures. Keep the policy differences between caster kinds explicit.
- `L2Skill` construction: parse and validate configuration → create an immutable definition → expose the definition through existing accessors.
- `Formulas` entry points: delegate to the calculation unit that owns the rule; keep shared modifiers in that unit rather than threading many new service objects through every call.
- `AbstractEffect.scheduleEffect`: advance one lifecycle state at a time → run the appropriate callback → schedule or clean up. Preserve current callback ordering and task cancellation semantics.

Use composition where responsibilities have independent reasons to change or need independent tests. Do not extract trivial getters, single-expression helpers with no domain meaning, or a collaborator that only forwards every call unchanged.

## Suggested migration order

1. Add focused tests around current effect creation, skill/effect success, and effect lifecycle behavior; include the item-condition overload case.
2. Extract shared effect application and configuration parsing from `L2Skill`, retaining the existing public API.
3. Extract formula families behind a delegating `Formulas` facade, one family at a time.
4. Make effect/function factory resolution explicit and fail invalid definitions at load time.
5. Revisit `AbstractEffect` lifecycle extraction after transition tests exist; it has the strongest coupling to scheduling and callbacks.

For each step, compare behavior at the public API boundary and keep gameplay rules unchanged unless a separate behavior change is intentionally approved.
