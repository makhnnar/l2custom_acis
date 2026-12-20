package net.sf.l2j.gameserver.skills;

import net.sf.l2j.Config;
import net.sf.l2j.commons.logging.CLogger;
import net.sf.l2j.commons.random.Rnd;

import net.sf.l2j.gameserver.enums.skills.ElementType;
import net.sf.l2j.gameserver.enums.skills.ShieldDefense;
import net.sf.l2j.gameserver.enums.skills.SkillType;
import net.sf.l2j.gameserver.enums.skills.Stats;
import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.actor.Player;
import net.sf.l2j.gameserver.model.actor.instance.Cubic;
import net.sf.l2j.gameserver.skills.effects.EffectTemplate;

final class SkillSuccessCalculator
{
	private static final CLogger LOGGER = new CLogger(SkillSuccessCalculator.class.getName());

	static double calcSkillVulnerability(Creature attacker, Creature target, L2Skill skill, SkillType type)
	{
		double multiplier = 1;

		if (skill.getElement() != ElementType.NONE)
			multiplier *= Math.sqrt(Formulas.calcElementalSkillModifier(attacker, target, skill));

		switch (type)
		{
			case BLEED:
				multiplier = target.getStatus().calcStat(Stats.BLEED_VULN, multiplier, target, null);
				break;
			case POISON:
				multiplier = target.getStatus().calcStat(Stats.POISON_VULN, multiplier, target, null);
				break;
			case STUN:
				multiplier = target.getStatus().calcStat(Stats.STUN_VULN, multiplier, target, null);
				break;
			case PARALYZE:
				multiplier = target.getStatus().calcStat(Stats.PARALYZE_VULN, multiplier, target, null);
				break;
			case ROOT:
				multiplier = target.getStatus().calcStat(Stats.ROOT_VULN, multiplier, target, null);
				break;
			case SLEEP:
				multiplier = target.getStatus().calcStat(Stats.SLEEP_VULN, multiplier, target, null);
				break;
			case MUTE:
			case FEAR:
			case BETRAY:
			case AGGDEBUFF:
			case AGGREDUCE_CHAR:
			case ERASE:
			case CONFUSION:
				multiplier = target.getStatus().calcStat(Stats.DERANGEMENT_VULN, multiplier, target, null);
				break;
			case DEBUFF:
			case WEAKNESS:
				multiplier = target.getStatus().calcStat(Stats.DEBUFF_VULN, multiplier, target, null);
				break;
			case CANCEL:
				multiplier = target.getStatus().calcStat(Stats.CANCEL_VULN, multiplier, target, null);
				break;
		}
		return multiplier;
	}

	private static double calcSkillStatModifier(SkillType type, Creature target, boolean isMagic)
	{
		double multiplier = 1;

		switch (type)
		{
			case STUN:
			case BLEED:
			case POISON:
				multiplier = 2 - StatBonusTables.SQRT_CON_BONUS[target.getStatus().getCON()];
				break;
			case SLEEP:
			case DEBUFF:
			case WEAKNESS:
			case ERASE:
			case ROOT:
			case MUTE:
			case FEAR:
			case BETRAY:
			case CONFUSION:
			case AGGREDUCE_CHAR:
			case PARALYZE:
				if (isMagic)
					multiplier = 2 - StatBonusTables.SQRT_MEN_BONUS[target.getStatus().getMEN()];
				break;
		}
		return Math.max(0, multiplier);
	}

	private static double getLevelModifier(Creature attacker, Creature target, L2Skill skill)
	{
		if (skill.getLevelDepend() == 0)
			return 1;

		final int attackerLevel = skill.getMagicLevel() > 0 ? skill.getMagicLevel() : attacker.getStatus().getLevel();
		final int delta = attackerLevel + skill.getLevelDepend() - target.getStatus().getLevel();
		return 1 + ((delta < 0 ? 0.01 : 0.005) * delta);
	}

	private static double getMatkModifier(Creature attacker, Creature target, L2Skill skill, boolean blessedSpiritShot)
	{
		if (!skill.isMagic())
			return 1;

		final double magicAttack = attacker.getStatus().getMAtk(target, skill);
		final double adjustedAttack = blessedSpiritShot ? magicAttack * 4.0 : magicAttack;
		return (Math.sqrt(adjustedAttack) / target.getStatus().getMDef(attacker, skill)) * 11.0;
	}

	static boolean calcEffectSuccess(Creature attacker, Creature target, EffectTemplate effect, L2Skill skill, boolean blessedSpiritShot)
	{
		final SkillType type = effect.getEffectType();
		final double baseChance = effect.getEffectPower();

		if (type == null)
			return Rnd.get(100) < baseChance;
		if (type == SkillType.CANCEL)
			return true;

		final double statModifier = calcSkillStatModifier(type, target, skill.isMagic());
		final double skillModifier = calcSkillVulnerability(attacker, target, skill, type);
		final double magicAttackModifier = getMatkModifier(attacker, target, skill, blessedSpiritShot);
		final double levelModifier = getLevelModifier(attacker, target, skill);
		final double rate = Math.max(1, Math.min(baseChance * statModifier * skillModifier * magicAttackModifier * levelModifier, 99));

		if (Config.DEVELOPER)
			LOGGER.info("calcEffectSuccess(): name:{} eff.type:{} power:{} statMod:{} skillMod:{} mAtkMod:{} lvlMod:{} total:{}%.", skill.getName(), type, baseChance, String.format("%1.2f", statModifier), String.format("%1.2f", skillModifier), String.format("%1.2f", magicAttackModifier), String.format("%1.2f", levelModifier), String.format("%1.2f", rate));

		return Rnd.get(100) < rate;
	}

	static boolean calcSkillSuccess(Creature attacker, Creature target, L2Skill skill, ShieldDefense shieldDefense, boolean blessedSpiritShot)
	{
		if (shieldDefense == ShieldDefense.PERFECT)
			return false;

		final SkillType type = skill.getEffectType();
		if (target.isRaidRelated() && !calcRaidAffected(type))
			return false;

		final double baseChance = skill.getEffectPower();
		if (skill.ignoreResists())
			return Rnd.get(100) < baseChance;

		final double statModifier = calcSkillStatModifier(type, target, skill.isMagic());
		final double skillModifier = calcSkillVulnerability(attacker, target, skill, type);
		final double magicAttackModifier = getMatkModifier(attacker, target, skill, blessedSpiritShot);
		final double levelModifier = getLevelModifier(attacker, target, skill);
		final double rate = Math.max(1, Math.min(baseChance * statModifier * skillModifier * magicAttackModifier * levelModifier, 99));

		if (Config.DEVELOPER)
			LOGGER.info("calcSkillSuccess(): name:{} type:{} power:{} statMod:{} skillMod:{} mAtkMod:{} lvlMod:{} total:{}%.", skill.getName(), skill.getSkillType(), baseChance, String.format("%1.2f", statModifier), String.format("%1.2f", skillModifier), String.format("%1.2f", magicAttackModifier), String.format("%1.2f", levelModifier), String.format("%1.2f", rate));

		return Rnd.get(100) < rate;
	}

	static boolean calcCubicSkillSuccess(Cubic attacker, Creature target, L2Skill skill, ShieldDefense shieldDefense, boolean blessedSpiritShot)
	{
		if (Formulas.calcSkillReflect(target, skill) != Formulas.SKILL_REFLECT_FAILED)
			return false;
		if (shieldDefense == ShieldDefense.PERFECT)
			return false;

		final SkillType type = skill.getEffectType();
		if (target.isRaidRelated() && !calcRaidAffected(type))
			return false;

		final double baseChance = skill.getEffectPower();
		if (skill.ignoreResists())
			return Rnd.get(100) < baseChance;

		double magicAttackModifier = 1;
		if (skill.isMagic())
		{
			final double magicAttack = attacker.getMAtk();
			final double adjustedAttack = blessedSpiritShot ? magicAttack * 4.0 : magicAttack;
			magicAttackModifier = (Math.sqrt(adjustedAttack) / target.getStatus().getMDef(null, null)) * 11.0;
		}

		final double statModifier = calcSkillStatModifier(type, target, skill.isMagic());
		final double skillModifier = calcSkillVulnerability(attacker.getOwner(), target, skill, type);
		final double levelModifier = getLevelModifier(attacker.getOwner(), target, skill);
		final double rate = Math.max(1, Math.min(baseChance * statModifier * skillModifier * magicAttackModifier * levelModifier, 99));

		if (Config.DEVELOPER)
			LOGGER.info("calcCubicSkillSuccess(): name:{} type:{} power:{} statMod:{} skillMod:{} mAtkMod:{} lvlMod:{} total:{}%.", skill.getName(), skill.getSkillType(), baseChance, String.format("%1.2f", statModifier), String.format("%1.2f", skillModifier), String.format("%1.2f", magicAttackModifier), String.format("%1.2f", levelModifier), String.format("%1.2f", rate));

		return Rnd.get(100) < rate;
	}

	static boolean calcMagicSuccess(Creature attacker, Creature target, L2Skill skill)
	{
		final int attackerLevel = skill.getMagicLevel() > 0 ? skill.getMagicLevel() : attacker.getStatus().getLevel();
		final int levelDifference = target.getStatus().getLevel() - (attackerLevel + skill.getLevelDepend());
		double rate = levelDifference > 0 ? Math.pow(1.166, levelDifference) * 100 : 100;

		if (attacker instanceof Player && ((Player) attacker).getWeaponGradePenalty())
			rate += 6000;

		if (Config.DEVELOPER)
			LOGGER.info("calcMagicSuccess(): name:{} lvlDiff:{} fail:{}%.", skill.getName(), levelDifference, String.format("%1.2f", rate / 100));

		rate = Math.min(rate, 9900);
		return Rnd.get(10000) > rate;
	}

	static boolean calcRaidAffected(SkillType type)
	{
		switch (type)
		{
			case MANADAM:
			case MANADRAIN:
			case MDOT:
				return true;
			case CONFUSION:
			case ROOT:
			case STUN:
			case MUTE:
			case FEAR:
			case DEBUFF:
			case PARALYZE:
			case SLEEP:
			case AGGDEBUFF:
			case AGGREDUCE_CHAR:
				return Rnd.get(1000) == 1;
			default:
				return false;
		}
	}
}
