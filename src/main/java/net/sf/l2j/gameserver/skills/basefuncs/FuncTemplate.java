package net.sf.l2j.gameserver.skills.basefuncs;

import net.sf.l2j.gameserver.enums.skills.Stats;
import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.item.instance.ItemInstance;
import net.sf.l2j.gameserver.skills.L2Skill;
import net.sf.l2j.gameserver.skills.conditions.Condition;

public final class FuncTemplate
{
	private final Condition _attachCond;
	private final Condition _applyCond;
	private final FuncFactory _funcFactory;
	private final Stats _stat;
	private final double _value;
	
	public FuncTemplate(Condition attachCond, Condition applyCond, String function, Stats stat, double value)
	{
		_attachCond = attachCond;
		_applyCond = applyCond;
		_stat = stat;
		_value = value;
		_funcFactory = FuncFactory.forName(function);
	}
	
	/**
	 * Gets the functions for skills.
	 * @param caster the caster
	 * @param target the target
	 * @param skill the skill
	 * @param owner the owner
	 * @return the function if conditions are met, {@code null} otherwise
	 */
	public Func getFunc(Creature caster, Creature target, L2Skill skill, Object owner) {
		return getFunc(caster, target, skill, null, owner);
	}
	
	/**
	 * Gets the functions for items.
	 * @param caster the caster
	 * @param target the target
	 * @param item the item
	 * @param owner the owner
	 * @return the function if conditions are met, {@code null} otherwise
	 */
	public Func getFunc(Creature caster, Creature target, ItemInstance item, Object owner)
	{
		return getFunc(caster, target, null, item, owner);
	}
	
	/**
	 * Gets the functions for skills and items.
	 * @param caster the caster
	 * @param target the target
	 * @param skill the skill
	 * @param item the item
	 * @param owner the owner
	 * @return the function if conditions are met, {@code null} otherwise
	 */
	private Func getFunc(Creature caster, Creature target, L2Skill skill, ItemInstance item, Object owner) {
		if (_attachCond != null && !_attachCond.test(caster, target, skill, item == null ? null : item.getItem())) {
			return null;
		}
		return _funcFactory.create(owner, _stat, _value, _applyCond);
	}

	@Override
	public String toString() {
		return "FuncTemplate{" +
				"_attachCond=" + _attachCond +
				", _applyCond=" + _applyCond +
				", _funcFactory=" + _funcFactory +
				", _stat=" + _stat +
				", _value=" + _value +
				'}';
	}
}