package net.sf.l2j.gameserver.skills.conditions;

import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import net.sf.l2j.commons.data.StatSet;
import net.sf.l2j.gameserver.enums.items.EtcItemType;
import net.sf.l2j.gameserver.enums.items.ItemType;
import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.item.kind.Item;
import net.sf.l2j.gameserver.skills.L2Skill;

class ConditionTest
{
	@Test
	void itemOverloadPassesItemToCondition()
	{
		final CapturingCondition condition = new CapturingCondition();
		final Item item = new TestItem();

		assertTrue(condition.test(null, null, item));
		assertSame(item, condition.item);
	}

	private static final class CapturingCondition extends Condition
	{
		private Item item;

		@Override
		boolean testImpl(Creature effector, Creature effected, L2Skill skill, Item item)
		{
			this.item = item;
			return true;
		}
	}

	private static final class TestItem extends Item
	{
		private TestItem()
		{
			super(createItemSet());
		}

		private static StatSet createItemSet()
		{
			final StatSet set = new StatSet();
			set.set("item_id", 1);
			set.set("name", "test");
			return set;
		}

		@Override
		public ItemType getItemType()
		{
			return EtcItemType.MATERIAL;
		}

		@Override
		public int getItemMask()
		{
			return 0;
		}
	}
}
