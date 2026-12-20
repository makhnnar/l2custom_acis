package net.sf.l2j.gameserver.model.actor.status;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.item.instance.ItemInstance;
import net.sf.l2j.gameserver.model.item.kind.Item;
import net.sf.l2j.gameserver.model.item.kind.Weapon;

class CreatureStatusTest
{
	@Test
	void directDamageNotifiesEachRegisteredListenerAndCanBeRemoved()
	{
		final TestCreature actor = new TestCreature();
		final TestCreature attacker = new TestCreature();
		final TestStatus status = new TestStatus(actor);
		final RecordingListener first = new RecordingListener();
		final RecordingListener second = new RecordingListener();
		status.addHpChangeListener(first);
		status.addHpChangeListener(second);

		status.notifyDamage(attacker, 25, false, false);
		status.removeHpChangeListener(first);
		status.notifyDamage(attacker, 10, false, false);

		assertEquals(1, first.calls);
		assertEquals(2, second.calls);
		assertEquals(10, second.lastDamage);
	}

	@Test
	void damageOverTimeAndHpConsumptionDoNotNotifyListeners()
	{
		final TestCreature actor = new TestCreature();
		final TestStatus status = new TestStatus(actor);
		final RecordingListener listener = new RecordingListener();
		status.addHpChangeListener(listener);

		status.notifyDamage(new TestCreature(), 25, true, false);
		status.notifyDamage(new TestCreature(), 10, false, true);

		assertEquals(0, listener.calls);
	}

	private static final class TestStatus extends CreatureStatus<TestCreature>
	{
		private TestStatus(TestCreature actor)
		{
			super(actor);
		}

		private void notifyDamage(Creature attacker, double damage, boolean isDot, boolean isHpConsumption)
		{
			notifyHpChangeListeners(attacker, damage, isDot, isHpConsumption);
		}
	}

	private static final class RecordingListener implements IHpChangeListener
	{
		private int calls;
		private double lastDamage;

		@Override
		public void onHpReduceChanged(Creature actor, Creature attacker, double reducedHp)
		{
			calls++;
			lastDamage = reducedHp;
		}
	}

	private static final class TestCreature extends Creature
	{
		private TestCreature()
		{
			super(1, null);
		}

		@Override
		public void updateAbnormalEffect()
		{
		}

		@Override
		public ItemInstance getActiveWeaponInstance()
		{
			return null;
		}

		@Override
		public Weapon getActiveWeaponItem()
		{
			return null;
		}

		@Override
		public ItemInstance getSecondaryWeaponInstance()
		{
			return null;
		}

		@Override
		public Item getSecondaryWeaponItem()
		{
			return null;
		}
	}
}
