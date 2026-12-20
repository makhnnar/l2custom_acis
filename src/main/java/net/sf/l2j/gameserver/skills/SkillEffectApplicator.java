package net.sf.l2j.gameserver.skills;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.actor.Player;
import net.sf.l2j.gameserver.network.SystemMessageId;
import net.sf.l2j.gameserver.network.serverpackets.SystemMessage;
import net.sf.l2j.gameserver.skills.effects.EffectTemplate;

final class SkillEffectApplicator
{
	static List<AbstractEffect> apply(L2Skill skill, List<EffectTemplate> templates, Creature effector, Creature effected, boolean isBlessedSpiritShot, boolean reportResistedEffects)
	{
		if (templates == null || templates.isEmpty())
			return Collections.emptyList();

		final List<AbstractEffect> effects = new ArrayList<>(templates.size());
		for (EffectTemplate template : templates)
		{
			boolean success = true;
			if (template.getEffectPower() > -1)
				success = Formulas.calcEffectSuccess(effector, effected, template, skill, isBlessedSpiritShot);

			if (success)
			{
				final AbstractEffect effect = template.getEffect(effector, effected, skill);
				if (effect != null)
				{
					effect.scheduleEffect();
					effects.add(effect);
				}
			}
			else if (reportResistedEffects && template.showIcon() && effector instanceof Player)
			{
				((Player) effector).sendPacket(SystemMessage.getSystemMessage(SystemMessageId.S1_RESISTED_YOUR_S2).addCharName(effected).addSkillName(skill));
			}
		}
		return effects;
	}

	static List<AbstractEffect> applySelf(L2Skill skill, List<EffectTemplate> templates, Creature effector)
	{
		if (templates == null || templates.isEmpty())
			return Collections.emptyList();

		final List<AbstractEffect> effects = new ArrayList<>(templates.size());
		for (EffectTemplate template : templates)
		{
			final AbstractEffect effect = template.getEffect(effector, effector, skill);
			if (effect != null)
			{
				effect.setSelfEffect();
				effect.scheduleEffect();
				effects.add(effect);
			}
		}
		return effects;
	}
}
