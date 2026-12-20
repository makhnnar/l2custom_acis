package net.sf.l2j.gameserver.skills.basefuncs;

import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;

import net.sf.l2j.commons.logging.CLogger;

import net.sf.l2j.gameserver.enums.skills.Stats;
import net.sf.l2j.gameserver.skills.conditions.Condition;

final class FuncFactory
{
	private static final CLogger LOGGER = new CLogger(FuncFactory.class.getName());
	private static final String FUNC_PACKAGE = "net.sf.l2j.gameserver.skills.basefuncs.Func";

	private final Constructor<? extends Func> constructor;

	private FuncFactory(String function)
	{
		try
		{
			final Class<? extends Func> functionClass = Class.forName(FUNC_PACKAGE + function).asSubclass(Func.class);
			constructor = functionClass.getConstructor(Object.class, Stats.class, Double.TYPE, Condition.class);
		}
		catch (ClassNotFoundException | NoSuchMethodException | ClassCastException e)
		{
			throw new IllegalArgumentException("Invalid function definition: " + function, e);
		}
	}

	static FuncFactory forName(String function)
	{
		return new FuncFactory(function);
	}

	Func create(Object owner, Stats stat, double value, Condition condition)
	{
		try
		{
			return constructor.newInstance(owner, stat, value, condition);
		}
		catch (IllegalAccessException | InstantiationException e)
		{
			LOGGER.error("Could not instantiate function {}.", e, constructor.getDeclaringClass().getName());
			return null;
		}
		catch (InvocationTargetException e)
		{
			LOGGER.error("Error creating new instance of {}.", e, constructor.getDeclaringClass().getName());
			return null;
		}
	}
}
