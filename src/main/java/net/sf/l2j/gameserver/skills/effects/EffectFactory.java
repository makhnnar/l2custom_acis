package net.sf.l2j.gameserver.skills.effects;

import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;

import net.sf.l2j.commons.logging.CLogger;

import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.skills.AbstractEffect;
import net.sf.l2j.gameserver.skills.L2Skill;

final class EffectFactory
{
	private static final CLogger LOGGER = new CLogger(EffectFactory.class.getName());
	private static final String EFFECT_PACKAGE = "net.sf.l2j.gameserver.skills.effects.Effect";

	private final Constructor<? extends AbstractEffect> constructor;

	private EffectFactory(String effectName)
	{
		try
		{
			final Class<? extends AbstractEffect> effectClass = Class.forName(EFFECT_PACKAGE + effectName).asSubclass(AbstractEffect.class);
			constructor = effectClass.getConstructor(EffectTemplate.class, L2Skill.class, Creature.class, Creature.class);
		}
		catch (ClassNotFoundException | NoSuchMethodException | ClassCastException e)
		{
			throw new IllegalArgumentException("Invalid effect definition: " + effectName, e);
		}
	}

	static EffectFactory forName(String effectName)
	{
		return new EffectFactory(effectName);
	}

	AbstractEffect create(EffectTemplate template, L2Skill skill, Creature effected, Creature effector)
	{
		try
		{
			return constructor.newInstance(template, skill, effected, effector);
		}
		catch (IllegalAccessException | InstantiationException e)
		{
			LOGGER.error("Could not instantiate effect {}.", e, constructor.getDeclaringClass().getName());
			return null;
		}
		catch (InvocationTargetException e)
		{
			LOGGER.error("Error creating new instance of {}.", e, constructor.getDeclaringClass().getName());
			return null;
		}
	}
}
