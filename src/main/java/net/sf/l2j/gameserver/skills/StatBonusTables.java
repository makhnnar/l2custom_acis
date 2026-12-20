package net.sf.l2j.gameserver.skills;

final class StatBonusTables
{
	static final int MAX_STAT_VALUE = 100;

	static final double[] WIT_BONUS = new double[MAX_STAT_VALUE];
	static final double[] MEN_BONUS = new double[MAX_STAT_VALUE];
	static final double[] INT_BONUS = new double[MAX_STAT_VALUE];
	static final double[] STR_BONUS = new double[MAX_STAT_VALUE];
	static final double[] DEX_BONUS = new double[MAX_STAT_VALUE];
	static final double[] CON_BONUS = new double[MAX_STAT_VALUE];
	static final double[] BASE_EVASION_ACCURACY = new double[MAX_STAT_VALUE];

	static final double[] SQRT_MEN_BONUS = new double[MAX_STAT_VALUE];
	static final double[] SQRT_CON_BONUS = new double[MAX_STAT_VALUE];

	private static final double[] STR_COMPUTE = { 1.036, 34.845 };
	private static final double[] INT_COMPUTE = { 1.020, 31.375 };
	private static final double[] DEX_COMPUTE = { 1.009, 19.360 };
	private static final double[] WIT_COMPUTE = { 1.050, 20.000 };
	private static final double[] CON_COMPUTE = { 1.030, 27.632 };
	private static final double[] MEN_COMPUTE = { 1.010, -0.060 };

	static
	{
		fillBonus(STR_BONUS, STR_COMPUTE);
		fillBonus(INT_BONUS, INT_COMPUTE);
		fillBonus(DEX_BONUS, DEX_COMPUTE);
		fillBonus(WIT_BONUS, WIT_COMPUTE);
		fillBonus(CON_BONUS, CON_COMPUTE);
		fillBonus(MEN_BONUS, MEN_COMPUTE);

		for (int i = 0; i < BASE_EVASION_ACCURACY.length; i++)
			BASE_EVASION_ACCURACY[i] = Math.sqrt(i) * 6;

		for (int i = 0; i < SQRT_CON_BONUS.length; i++)
			SQRT_CON_BONUS[i] = Math.sqrt(CON_BONUS[i]);
		for (int i = 0; i < SQRT_MEN_BONUS.length; i++)
			SQRT_MEN_BONUS[i] = Math.sqrt(MEN_BONUS[i]);
	}

	private static void fillBonus(double[] bonuses, double[] computation)
	{
		for (int i = 0; i < bonuses.length; i++)
			bonuses[i] = Math.floor(Math.pow(computation[0], i - computation[1]) * 100 + .5d) / 100;
	}
}
