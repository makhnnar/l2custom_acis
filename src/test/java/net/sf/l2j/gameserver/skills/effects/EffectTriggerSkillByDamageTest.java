package net.sf.l2j.gameserver.skills.effects;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class EffectTriggerSkillByDamageTest
{
	@Test
	void healingUsesConfiguredFractionOfDamage()
	{
		assertEquals(10, EffectTriggerSkillByDamage.calculateHealing(100, 0.1));
		assertEquals(40, EffectTriggerSkillByDamage.calculateHealing(100, 0.4));
	}
}
