package net.sf.l2j.gameserver.skills.effects;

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
    }

    @Override
    public void onExit() {
        getEffected().getStatus().removeHpChangeListener(this);
        super.onExit();
    }

    @Override
    public boolean onStart() {
        getEffected().getStatus().addHpChangeListener(this);
        return super.onStart();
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
        actor.getStatus().addHp(calculateHealing(reducedHp, getTemplate().getValue()));
    }

    static double calculateHealing(double damage, double rate) {
        return damage * rate;
    }

}