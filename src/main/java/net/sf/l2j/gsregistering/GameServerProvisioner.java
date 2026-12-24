package net.sf.l2j.gsregistering;

import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.Arrays;
import java.util.Properties;

import net.sf.l2j.commons.pool.ConnectionPool;

import net.sf.l2j.Config;
import net.sf.l2j.gameserver.LoginServerThread;
import net.sf.l2j.loginserver.data.manager.GameServerManager;

public final class GameServerProvisioner
{
	private GameServerProvisioner()
	{
	}

	public static void main(String[] args)
	{
		if (args.length != 2)
		{
			System.err.println("Usage: GameServerProvisioner <hexid-file> <gameserver-properties>");
			System.exit(2);
		}

		Config.loadGameServerRegistration();
		ConnectionPool.init();

		int exitCode = 0;
		try
		{
			provision(Path.of(args[0]), Path.of(args[1]));
		}
		catch (Exception e)
		{
			System.err.println("GameServer registration setup failed: " + e.getMessage());
			e.printStackTrace(System.err);
			exitCode = 1;
		}
		finally
		{
			ConnectionPool.shutdown();
		}

		if (exitCode != 0)
			System.exit(exitCode);
	}

	private static void provision(Path hexidFile, Path gameServerProperties) throws Exception
	{
		final Properties serverProperties = new Properties();
		try (InputStream input = Files.newInputStream(gameServerProperties))
		{
			serverProperties.load(input);
		}

		final int serverId;
		try
		{
			serverId = Integer.parseInt(serverProperties.getProperty("RequestServerID", "").trim());
		}
		catch (NumberFormatException e)
		{
			throw new IllegalArgumentException("RequestServerID is missing or invalid in " + gameServerProperties, e);
		}

		if (GameServerManager.getInstance().getServerNames().get(serverId) == null)
			throw new IllegalArgumentException("No server name is configured for server ID " + serverId + ".");

		final Properties existingIdentity = readIdentity(hexidFile);
		if (existingIdentity != null)
		{
			final int storedServerId = Integer.parseInt(existingIdentity.getProperty("ServerID", ""));
			if (storedServerId != serverId)
				throw new IllegalStateException("Persisted hexid belongs to server ID " + storedServerId + ", but RequestServerID is " + serverId + ".");
		}

		try (Connection connection = ConnectionPool.getConnection();
			PreparedStatement statement = connection.prepareStatement("SELECT hexid FROM gameservers WHERE server_id=?"))
		{
			statement.setInt(1, serverId);
			try (ResultSet result = statement.executeQuery())
			{
				if (result.next())
				{
					final String registeredHexId = result.getString("hexid");
					if (existingIdentity != null)
					{
						final byte[] fileHexId = parseHexId(existingIdentity.getProperty("HexID", ""));
						final byte[] databaseHexId = parseHexId(registeredHexId);
						if (!Arrays.equals(fileHexId, databaseHexId))
							throw new IllegalStateException("The persisted hexid does not match the gameservers table for server ID " + serverId + ".");
						System.out.println("GameServer ID " + serverId + " is already configured.");
						return;
					}

					writeIdentity(hexidFile, serverId, registeredHexId);
					System.out.println("Recovered the existing GameServer ID " + serverId + " identity.");
					return;
				}
			}
		}

		final byte[] hexId = (existingIdentity == null)
			? LoginServerThread.generateHex(16)
			: parseHexId(existingIdentity.getProperty("HexID", ""));
		final String hexIdString = new BigInteger(hexId).toString(16);

		try (Connection connection = ConnectionPool.getConnection();
			PreparedStatement statement = connection.prepareStatement("INSERT INTO gameservers (hexid, server_id, host) VALUES (?, ?, '')"))
		{
			statement.setString(1, hexIdString);
			statement.setInt(2, serverId);
			statement.executeUpdate();
		}

		writeIdentity(hexidFile, serverId, hexIdString);
		System.out.println("Registered GameServer ID " + serverId + " and persisted its identity.");
	}

	private static Properties readIdentity(Path hexidFile) throws Exception
	{
		if (!Files.exists(hexidFile))
			return null;

		final Properties identity = new Properties();
		try (InputStream input = Files.newInputStream(hexidFile))
		{
			identity.load(input);
		}

		Integer.parseInt(identity.getProperty("ServerID", ""));
		parseHexId(identity.getProperty("HexID", ""));
		return identity;
	}

	private static byte[] parseHexId(String hexId)
	{
		if (hexId == null || hexId.isBlank())
			throw new IllegalArgumentException("The hexid is empty.");

		return new BigInteger(hexId.trim(), 16).toByteArray();
	}

	private static void writeIdentity(Path hexidFile, int serverId, String hexId) throws Exception
	{
		final Path parent = hexidFile.toAbsolutePath().getParent();
		Files.createDirectories(parent);

		final Properties identity = new Properties();
		identity.setProperty("ServerID", String.valueOf(serverId));
		identity.setProperty("HexID", hexId);

		final Path temporaryFile = Files.createTempFile(parent, "hexid-", ".tmp");
		try
		{
			try (OutputStream output = Files.newOutputStream(temporaryFile))
			{
				identity.store(output, "the hexID to auth into login");
			}

			try
			{
				Files.move(temporaryFile, hexidFile, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
			}
			catch (AtomicMoveNotSupportedException e)
			{
				Files.move(temporaryFile, hexidFile, StandardCopyOption.REPLACE_EXISTING);
			}
		}
		finally
		{
			Files.deleteIfExists(temporaryFile);
		}
	}
}
