package net.sf.l2j.gameserver.skills.effects;

import net.sf.l2j.Config;
import net.sf.l2j.gameserver.enums.skills.EffectType;
import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.actor.status.IHpChangeListener;
import net.sf.l2j.gameserver.skills.AbstractEffect;
import net.sf.l2j.gameserver.skills.L2Skill;

public final class EffectTriggerSkillByDamage extends AbstractEffect implements IHpChangeListener {

    public EffectTriggerSkillByDamage(
            EffectTemplate template,
            L2Skill skill,
            Creature effected,
            Creature effector
    ) {
        super(template, skill, effected, effector);
        effected.getStatus().addHpChangeListener(this);
        Config.LOGGER.info("[TriggerSkillByDamage] Listener registered: skill=" + skill.getName() + " target=" + effected.getName() + " rate=" + template.getValue() + " duration=" + template.getCounter() + "s");
    }

    @Override
    public boolean onStart() {
        Config.LOGGER.info("[TriggerSkillByDamage] Effect started: skill=" + getSkill().getName() + " target=" + getEffected().getName());
        return super.onStart();
    }

    @Override
    public void onExit() {
        Config.LOGGER.info("[TriggerSkillByDamage] Effect exiting: skill=" + getSkill().getName() + " target=" + getEffected().getName());
        getEffected().getStatus().removeHpChangeListener(this);
        super.onExit();
    }

    @Override
    public EffectType getEffectType() {
        return EffectType.TRIGGER_SKILL_BY_DAMAGE;
    }

    @Override
    public boolean onActionTime() {
        return !getEffected().isDead();
    }

    @Override
    public void onHpReduceChanged(Creature actor, Creature attacker, double reducedHp) {
        final double hpBefore = actor.getStatus().getHp();
        final double heal = calculateHealing(reducedHp, getTemplate().getValue());
        Config.LOGGER.info("[TriggerSkillByDamage] Damage callback: target=" + actor.getName() + " attacker=" + (attacker == null ? "null" : attacker.getName()) + " hpLost=" + reducedHp + " rate=" + getTemplate().getValue() + " healRequested=" + heal + " hpBeforeHeal=" + hpBefore);
        final double actualHeal = actor.getStatus().addHp(heal);
        actor.getStatus().broadcastStatusUpdate();
        Config.LOGGER.info("[TriggerSkillByDamage] Heal applied: target=" + actor.getName() + " actualHeal=" + actualHeal + " hpAfterHeal=" + actor.getStatus().getHp());
    }

    static double calculateHealing(double damage, double rate) {
        return damage * rate;
    }

}
