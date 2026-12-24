# Docker Database and GameServer Identity Setup Plan

## Goal

Allow the Docker stack to initialize its database and GameServer identity only
when necessary, while ensuring normal starts reuse the existing setup. A fresh
database install must be an explicit, clearly destructive operation.

The existing `docker compose up` workflow must remain the normal way to start
the stack. It should continue to start MariaDB, loginserver, and gameserver;
the change is to put a state-aware setup check between MariaDB and the two
servers, not to replace the server startup flow.

## Design constraints and decisions

- `docker-compose.yml` persists MariaDB data in `db_data`; a separate
  `game_identity` volume persists the GameServer identity.
- A one-shot `database-setup` service owns schema initialization using
  `src/main/resources/tools/database_installer.sh` and the SQL files. The
  MariaDB service does not also mount the SQL directory into its initializer.
- The installer supports a safe `ensure` mode and a deliberately destructive
  `fresh` mode. SQL failures are surfaced to Compose.
- `gameserver-registration` reads `RequestServerID` from the mounted game
  properties, registers or recovers the corresponding row, and writes the
  persistent identity. The GameServer startup script copies it into
  `game/config/hexid.txt`.
- A missing hexid file does not always mean a new registration is needed. If a
  matching GameServer registration is already in the database, setup must
  recover that identity rather than create a conflicting registration.

## Proposed behavior

### Normal start

1. Start MariaDB using the existing persistent `db_data` volume.
2. Run a setup check after MariaDB is healthy and before either server starts.
3. If the database schema and GameServer identity are already valid, exit
   successfully without changing database tables or identity.
4. Persist the identity separately from the container filesystem. At runtime,
   make the persisted file available as `game/config/hexid.txt`.
5. Continue the existing Compose startup flow: start loginserver, then
   gameserver, using the recovered database and identity.

### First-time setup

1. Wait for MariaDB's health check.
2. Determine whether the database schema has been initialized.
3. If it has not, initialize it once using a single authoritative SQL
   initialization path.
4. Register the GameServer if no registration exists, and persist the
   resulting identity.
5. Record setup completion only after the database and identity are both
   usable. Fail visibly if any setup step fails.

### Missing or inconsistent identity

- If the identity file is missing but the database has the server registered,
  recover the matching identity and persist it.
- If the file and database registration disagree, or recovery is ambiguous,
  stop startup with an actionable error. Do not silently register another
  identity or delete an existing registration.
- If neither an identity nor a registration exists, perform first-time
  registration.

### Explicit fresh setup

- Provide a separate command or Compose profile for fresh installation.
- Require an explicit user action; normal `up`, restart, rebuild, and container
  recreation must never trigger a destructive database install.
- Print a clear warning that the installer can drop existing tables. Document
  backup and recovery expectations.
- Do not require `docker compose down -v` as the normal reset mechanism, since
  that removes the persistent database volume.

## Implementation phases

1. **Make setup operations reliable**
   - Add non-interactive modes for database installation and GameServer
     registration, with explicit inputs for database settings and server ID.
   - Remove error suppression from setup SQL execution and return a failing
     exit status on errors.
   - Keep the current interactive scripts usable for manual administration.

2. **Choose one schema initialization owner**
   - Decide whether the MariaDB `/docker-entrypoint-initdb.d` mount or the
     setup service owns schema creation.
   - Avoid applying the full SQL directory and the installer as competing
     initialization paths.
   - Add a persistent setup version/state record only after successful
     initialization.

3. **Persist GameServer identity**
   - Add a dedicated persistent volume or data directory for the generated
     hexid file; do not mount over the entire image config directory.
   - Have the setup operation write the identity there.
   - Ensure the GameServer startup command makes it available at
     `game/config/hexid.txt`.
   - Implement safe recovery for a missing file when a corresponding database
     registration already exists.

4. **Add a state-aware setup service**
   - Run it after MariaDB is healthy and before loginserver/gameserver.
   - Make it a no-op when schema and identity are already valid.
   - Make database initialization and identity registration conditional on
     actual state, not merely on whether a container or file was recreated.
   - Return a clear nonzero failure on incomplete or inconsistent state so
     application services do not start against a partial setup.

5. **Expose and document operations**
   - Document normal startup, first-time initialization, identity recovery,
     explicit fresh installation, and backup/restore.
   - Clearly label destructive commands and explain which persistent data they
     affect.

## Verification and acceptance criteria

- A clean first start initializes the schema, registers one GameServer, and
  starts both services.
- A second `docker compose up` and a container rebuild preserve the database
  and identity without rerunning destructive setup.
- Removing only the identity file while retaining the database recovers the
  existing registration, or stops safely with a clear recovery message; it
  never creates a duplicate/conflicting identity.
- A failed SQL or registration step prevents loginserver and gameserver from
  starting and reports the original failure.
- The explicit fresh-install operation is the only normal workflow that can
  drop database tables, and it warns before doing so.
- Starting and stopping the stack without removing volumes preserves both
  database contents and the GameServer identity.
