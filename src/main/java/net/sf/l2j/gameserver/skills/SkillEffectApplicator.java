package net.sf.l2j.gameserver.skills;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;

import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.actor.Player;
import net.sf.l2j.gameserver.network.SystemMessageId;
import net.sf.l2j.gameserver.network.serverpackets.SystemMessage;
import net.sf.l2j.gameserver.skills.effects.EffectTemplate;

final class SkillEffectApplicator
{
	private static final SkillEffectApplicator DEFAULT = new SkillEffectApplicator(new RuntimeOperations());

	private final Operations operations;

	SkillEffectApplicator(Operations operations)
	{
		this.operations = Objects.requireNonNull(operations);
	}

	static List<AbstractEffect> apply(L2Skill skill, List<EffectTemplate> templates, Creature effector, Creature effected, boolean isBlessedSpiritShot, boolean reportResistedEffects)
	{
		return DEFAULT.applyEffects(skill, templates, effector, effected, isBlessedSpiritShot, reportResistedEffects);
	}

	List<AbstractEffect> applyEffects(L2Skill skill, List<EffectTemplate> templates, Creature effector, Creature effected, boolean isBlessedSpiritShot, boolean reportResistedEffects)
	{
		if (templates == null || templates.isEmpty())
			return Collections.emptyList();

		final List<AbstractEffect> effects = new ArrayList<>(templates.size());
		for (EffectTemplate template : templates)
		{
			boolean success = true;
			if (template.getEffectPower() > -1)
				success = operations.isSuccessful(effector, effected, template, skill, isBlessedSpiritShot);

			if (success)
			{
				final AbstractEffect effect = operations.create(template, effector, effected, skill);
				if (effect != null)
				{
					operations.schedule(effect);
					effects.add(effect);
				}
			}
			else if (reportResistedEffects && template.showIcon())
				operations.reportResisted(effector, effected, skill);
		}
		return effects;
	}

	static List<AbstractEffect> applySelf(L2Skill skill, List<EffectTemplate> templates, Creature effector)
	{
		return DEFAULT.applySelfEffects(skill, templates, effector);
	}

	List<AbstractEffect> applySelfEffects(L2Skill skill, List<EffectTemplate> templates, Creature effector)
	{
		if (templates == null || templates.isEmpty())
			return Collections.emptyList();

		final List<AbstractEffect> effects = new ArrayList<>(templates.size());
		for (EffectTemplate template : templates)
		{
			final AbstractEffect effect = operations.create(template, effector, effector, skill);
			if (effect != null)
			{
				operations.markSelf(effect);
				operations.schedule(effect);
				effects.add(effect);
			}
		}
		return effects;
	}

	interface Operations
	{
		boolean isSuccessful(Creature effector, Creature effected, EffectTemplate template, L2Skill skill, boolean isBlessedSpiritShot);

		AbstractEffect create(EffectTemplate template, Creature effector, Creature effected, L2Skill skill);

		void schedule(AbstractEffect effect);

		void markSelf(AbstractEffect effect);

		void reportResisted(Creature effector, Creature effected, L2Skill skill);
	}

	private static final class RuntimeOperations implements Operations
	{
		@Override
		public boolean isSuccessful(Creature effector, Creature effected, EffectTemplate template, L2Skill skill, boolean isBlessedSpiritShot)
		{
			return Formulas.calcEffectSuccess(effector, effected, template, skill, isBlessedSpiritShot);
		}

		@Override
		public AbstractEffect create(EffectTemplate template, Creature effector, Creature effected, L2Skill skill)
		{
			return template.getEffect(effector, effected, skill);
		}

		@Override
		public void schedule(AbstractEffect effect)
		{
			effect.scheduleEffect();
		}

		@Override
		public void markSelf(AbstractEffect effect)
		{
			effect.setSelfEffect();
		}

		@Override
		public void reportResisted(Creature effector, Creature effected, L2Skill skill)
		{
			if (effector instanceof Player)
				((Player) effector).sendPacket(SystemMessage.getSystemMessage(SystemMessageId.S1_RESISTED_YOUR_S2).addCharName(effected).addSkillName(skill));
		}
	}
}
