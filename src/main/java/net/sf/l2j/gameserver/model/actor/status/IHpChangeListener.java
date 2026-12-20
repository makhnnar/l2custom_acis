package net.sf.l2j.gameserver.model.actor.status;

import net.sf.l2j.gameserver.model.actor.Creature;

public interface IHpChangeListener {

    /**
     * Called after an actor loses HP from a direct hit by another creature.
     *
     * @param actor The actor whose HP has changed.
     * @param attacker The creature that caused the damage.
     * @param reducedHp The amount of HP actually lost.
     */
    void onHpReduceChanged(Creature actor, Creature attacker, double reducedHp);

}
