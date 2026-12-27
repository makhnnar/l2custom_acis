package net.sf.l2j.gameserver.skills.basefuncs;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;

import net.sf.l2j.gameserver.enums.skills.Stats;
import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.actor.status.CreatureStatus;
import net.sf.l2j.gameserver.model.item.instance.ItemInstance;
import net.sf.l2j.gameserver.model.item.kind.Item;
import net.sf.l2j.gameserver.model.item.kind.Weapon;
import net.sf.l2j.gameserver.skills.Calculator;
import net.sf.l2j.gameserver.skills.L2Skill;
import net.sf.l2j.gameserver.skills.conditions.Condition;
import net.sf.l2j.gameserver.skills.conditions.ConditionPlayerHp;
import net.sf.l2j.gameserver.skills.conditions.ConditionPlayerLevel;
import net.sf.l2j.gameserver.skills.conditions.ConditionPlayerMp;

class ConditionalStatFunctionTest
{
	private static final double DELTA = 0.000001;

	@Test
	void multiplyRechecksHpAtEachCalculation()
	{
		final TestCreature actor = new TestCreature();
		final Calculator calculator = calculator("Mul", 1.15, new ConditionPlayerHp(30), actor);

		actor.status().setResources(31, 100);
		assertEquals(100, calculator.calc(actor, null, null, 100), DELTA);
		actor.status().setResources(30, 100);
		assertEquals(115, calculator.calc(actor, null, null, 100), DELTA);
		actor.status().setResources(1, 100);
		assertEquals(115, calculator.calc(actor, null, null, 100), DELTA);
		actor.status().setResources(80, 100);
		assertEquals(100, calculator.calc(actor, null, null, 100), DELTA);
	}

	@Test
	void addRechecksMpAtEachCalculation()
	{
		final TestCreature actor = new TestCreature();
		final Calculator calculator = calculator("Add", 20, new ConditionPlayerMp(40), actor);

		actor.status().setResources(100, 41);
		assertEquals(100, calculator.calc(actor, null, null, 100), DELTA);
		actor.status().setResources(100, 40);
		assertEquals(120, calculator.calc(actor, null, null, 100), DELTA);
		actor.status().setResources(100, 90);
		assertEquals(100, calculator.calc(actor, null, null, 100), DELTA);
	}

	@Test
	void addRechecksHpAndMultiplyRechecksMp()
	{
		final TestCreature actor = new TestCreature();
		final Calculator add = calculator("Add", 25, new ConditionPlayerHp(30), actor);
		final Calculator mul = calculator("Mul", 1.2, new ConditionPlayerMp(40), actor);

		actor.status().setResources(29, 41);
		assertEquals(125, add.calc(actor, null, null, 100), DELTA);
		assertEquals(100, mul.calc(actor, null, null, 100), DELTA);
		actor.status().setResources(31, 39);
		assertEquals(100, add.calc(actor, null, null, 100), DELTA);
		assertEquals(120, mul.calc(actor, null, null, 100), DELTA);
	}

	@Test
	void levelConditionWorksForBothFunctionsAndMultiplicationRunsBeforeAddition()
	{
		final TestCreature actor = new TestCreature();
		final Condition condition = new ConditionPlayerLevel(40);
		final Calculator calculator = new Calculator();
		calculator.addFunc(new FuncTemplate(null, condition, "Add", Stats.POWER_ATTACK_SPEED, 10).getFunc(actor, null, (L2Skill) null, this));
		calculator.addFunc(new FuncTemplate(null, condition, "Mul", Stats.POWER_ATTACK_SPEED, 1.5).getFunc(actor, null, (L2Skill) null, this));

		actor.status().level = 39;
		assertEquals(100, calculator.calc(actor, null, null, 100), DELTA);
		actor.status().level = 40;
		assertEquals(160, calculator.calc(actor, null, null, 100), DELTA);
	}

	@Test
	void attachConditionIsEvaluatedOnlyWhenCreatingTheFunction()
	{
		final TestCreature actor = new TestCreature();
		final FuncTemplate template = new FuncTemplate(new ConditionPlayerHp(30), null, "Mul", Stats.POWER_ATTACK_SPEED, 1.15);
		actor.status().setResources(31, 100);
		assertNull(template.getFunc(actor, null, (L2Skill) null, this));
		actor.status().setResources(30, 100);
		final Func function = template.getFunc(actor, null, (L2Skill) null, this);
		assertNotNull(function);
		actor.status().setResources(100, 100);
		final Calculator calculator = new Calculator();
		calculator.addFunc(function);
		assertEquals(115, calculator.calc(actor, null, null, 100), DELTA);
	}

	private static Calculator calculator(String type, double value, Condition condition, TestCreature actor)
	{
		final Func function = new FuncTemplate(null, condition, type, Stats.POWER_ATTACK_SPEED, value)
			.getFunc(actor, null, (L2Skill) null, actor);
		assertNotNull(function);
		final Calculator calculator = new Calculator();
		calculator.addFunc(function);
		return calculator;
	}

	private static final class TestStatus extends CreatureStatus<TestCreature>
	{
		private int level;

		private TestStatus(TestCreature actor)
		{
			super(actor);
		}

		private void setResources(double hp, double mp)
		{
			_hp = hp;
			_mp = mp;
		}

		@Override
		public int getMaxHp()
		{
			return 100;
		}

		@Override
		public int getMaxMp()
		{
			return 100;
		}

		@Override
		public int getLevel()
		{
			return level;
		}
	}

	private static final class TestCreature extends Creature
	{
		private TestCreature()
		{
			super(1, null);
			_status = new TestStatus(this);
		}

		private TestStatus status()
		{
			return (TestStatus) _status;
		}

		@Override
		public void updateAbnormalEffect() {}

		@Override
		public ItemInstance getActiveWeaponInstance() { return null; }

		@Override
		public Weapon getActiveWeaponItem() { return null; }

		@Override
		public ItemInstance getSecondaryWeaponInstance() { return null; }

		@Override
		public Item getSecondaryWeaponItem() { return null; }
	}
}
