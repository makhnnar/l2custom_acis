package net.sf.l2j.gameserver.skills;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import org.junit.jupiter.api.Test;

import net.sf.l2j.commons.data.StatSet;

import net.sf.l2j.gameserver.enums.skills.AbnormalEffect;
import net.sf.l2j.gameserver.enums.skills.EffectType;
import net.sf.l2j.gameserver.enums.skills.SkillOpType;
import net.sf.l2j.gameserver.enums.skills.SkillTargetType;
import net.sf.l2j.gameserver.enums.skills.SkillType;
import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.skills.effects.EffectTemplate;
import net.sf.l2j.gameserver.skills.l2skills.L2SkillDefault;

class SkillEffectApplicatorTest
{
	@Test
	void emptyTemplatesDoNotCallOperations()
	{
		final FakeOperations operations = new FakeOperations(true);
		final SkillEffectApplicator applicator = new SkillEffectApplicator(operations);

		assertEquals(Collections.emptyList(), applicator.applyEffects(null, Collections.emptyList(), null, null, false, true));
		assertEquals(0, operations.successChecks);
		assertEquals(0, operations.creations);
	}

	@Test
	void effectsWithoutLandChanceSkipTheSuccessCheck()
	{
		final FakeOperations operations = new FakeOperations(true);
		final SkillEffectApplicator applicator = new SkillEffectApplicator(operations);
		final EffectTemplate effectTemplate = createTemplate(-1, false);

		final List<AbstractEffect> effects = applicator.applyEffects(null, Collections.singletonList(effectTemplate), null, null, false, true);

		assertEquals(1, operations.creations);
		assertEquals(0, operations.successChecks);
		assertSame(operations.effect, effects.get(0));
		assertEquals(1, operations.schedules);
	}

	@Test
	void resistedVisibleEffectReportsFailureWithoutCreatingEffect()
	{
		final FakeOperations operations = new FakeOperations(false);
		final SkillEffectApplicator applicator = new SkillEffectApplicator(operations);
		final EffectTemplate effectTemplate = createTemplate(50, true);

		applicator.applyEffects(null, Arrays.asList(effectTemplate), null, null, false, true);

		assertEquals(1, operations.successChecks);
		assertEquals(0, operations.creations);
		assertEquals(1, operations.resistMessages);
	}

	@Test
	void resistFeedbackCanBeSuppressed()
	{
		final FakeOperations operations = new FakeOperations(false);
		final SkillEffectApplicator applicator = new SkillEffectApplicator(operations);
		final EffectTemplate effectTemplate = createTemplate(50, true);

		applicator.applyEffects(null, Collections.singletonList(effectTemplate), null, null, false, false);

		assertEquals(1, operations.successChecks);
		assertEquals(0, operations.resistMessages);
	}

	@Test
	void selfEffectsAreMarkedAndScheduledThroughOperations()
	{
		final FakeOperations operations = new FakeOperations(true);
		final SkillEffectApplicator applicator = new SkillEffectApplicator(operations);
		final EffectTemplate effectTemplate = createTemplate(-1, false);

		applicator.applySelfEffects(null, Collections.singletonList(effectTemplate), null);

		assertEquals(1, operations.selfEffects);
		assertEquals(1, operations.schedules);
	}

	private static EffectTemplate createTemplate(double effectPower, boolean showIcon)
	{
		return new EffectTemplate(null, "Buff", 0, 1, 1, AbnormalEffect.NULL, "", 0, "", showIcon, effectPower, null, 0, 0, null);
	}

	private static L2Skill createSkill()
	{
		final StatSet set = new StatSet();
		set.set("skill_id", 1);
		set.set("name", "test");
		set.set("operateType", SkillOpType.ACTIVE);
		set.set("skillType", SkillType.BUFF);
		set.set("target", SkillTargetType.SELF);
		return new L2SkillDefault(set);
	}

	private static final class FakeOperations implements SkillEffectApplicator.Operations
	{
		private final boolean success;
		private AbstractEffect effect;
		private int successChecks;
		private int creations;
		private int schedules;
		private int selfEffects;
		private int resistMessages;

		private FakeOperations(boolean success)
		{
			this.success = success;
		}

		@Override
		public boolean isSuccessful(Creature effector, Creature effected, EffectTemplate template, L2Skill skill, boolean isBlessedSpiritShot)
		{
			successChecks++;
			return success;
		}

		@Override
		public AbstractEffect create(EffectTemplate template, Creature effector, Creature effected, L2Skill skill)
		{
			creations++;
			if (effect == null)
				effect = new TestEffect(template, createSkill());
			return effect;
		}

		@Override
		public void schedule(AbstractEffect effect)
		{
			schedules++;
		}

		@Override
		public void markSelf(AbstractEffect effect)
		{
			selfEffects++;
		}

		@Override
		public void reportResisted(Creature effector, Creature effected, L2Skill skill)
		{
			resistMessages++;
		}
	}

	private static final class TestEffect extends AbstractEffect
	{
		private TestEffect(EffectTemplate template, L2Skill skill)
		{
			super(template, skill, null, null);
		}

		@Override
		public EffectType getEffectType()
		{
			return EffectType.BUFF;
		}

		@Override
		public boolean onActionTime()
		{
			return true;
		}
	}
}
