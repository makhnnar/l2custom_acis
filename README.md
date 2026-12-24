# reimagined-world-of-aden

Thi project starts as a fork of the l2acis interlude emulator in the version 382 and don't pretend to be an image of the same. To know more about please visit: https://gitlab.com/Tryskell/acis_public.

It has a lot of modifications for custom and fun servers, trying to change the original game experience.

Some of those modifications are:

 - Enable/Disable attack from mounts with equipped weapon
 - Enable/Disable grade penalty
 - Migrated from ant build scripting to gradle
 - Basic API to modify on Air some server values
 - Damage over time effect that can be applied to movement or casting user actions
 - Modified skill tress for every class like:
   - Summoners
   - Archers
   - Healers
   - Drawfs
   - Dual warriors
   - Single words warriors
   - Orc warriors
 - A set of new and unique skills
 - Modify some base quests
 - Created new ones like:
   - Researchers of the forbidden knowledge
   - Researches of Cruma Tower
   - Researches of the Giants Cave
   - Researches of the Tower of Insolence

 *Develop modifications*

 - Gradle build system

 *Server modifications*

 - enable an easy NPC creation proccess with python scripting

 *How to build your version*
 
 - Run the build gradle command
 - Run the task copyDependenciesToLibFolder

*How to add an special ability to an item*

- For server side
  - create a skill on the skill xml files with the special ability
  - create a new item on the item xml files with the skill id of the special ability
  - add the item to the item list of the npc that will sell it

*How to add an armor set to the game*

- For server side
  - create a skill on the skill xml files with the armor set skill
  - create a new row on the armorSets xml file with the armor set skill id attached to the armor set

*XML data editor*

- Run the local Bun-based editor in `xml-editor/` to browse and edit the XML files under `src/main/resources/data/xml`.
- See [`xml-editor/README.md`](xml-editor/README.md) for setup and details about the XML folder structure and editor features.

*NPC HTML menus*

- See [`NPC_HTML_MENUS_TUTORIAL.md`](NPC_HTML_MENUS_TUTORIAL.md) for how NPC HTML bypasses route to Java and how to add custom menu actions.

## Docker

Run the complete stack with:

```sh
docker compose up --build -d
```

Open the operations dashboard at <http://localhost:8088> to follow the latest
login and game server log files and edit the runtime configuration resources
provided by `cmsAPI`. The API runs alongside the game server on the Compose
network; the dashboard proxies its six configuration endpoints and reads the
two log volumes. Applying a configuration calls the existing API and changes
the running process in memory. The current API does not write those changes
back to the mounted properties files, so changes reset when the server restarts.

If `gameserver-registration` reports that `GameServerProvisioner` cannot be
found, rebuild the project image without cache and recreate the services:

```sh
docker compose build --no-cache loginserver gameserver gameserver-registration
docker compose up -d --force-recreate
```

The Gradle build packages `l2jserver.jar` into the login and game `libs`
directories. The registration command loads the provisioner from the login
`libs` directory. To inspect a registration failure, run:

```sh
docker compose logs gameserver-registration
```

Compose waits for MariaDB, initializes the L2 schema if it is empty, and
registers or recovers the GameServer identity before starting loginserver and
gameserver. The identity is kept in the `game_identity` volume and reused on
subsequent starts. If the identity conflicts with the database registration,
setup fails instead of silently creating another registration.

To deliberately rebuild the L2 tables and data, stop both servers and run the
explicit destructive setup mode:

```sh
docker compose stop loginserver gameserver
docker compose run --rm -e DB_SETUP_MODE=fresh database-setup
docker compose run --rm gameserver-registration
docker compose up -d
```

The fresh mode deletes and recreates the L2 tables in the configured
`acis` database; it does not remove Docker volumes. Back up the database
before using it:

```sh
docker compose exec -T db mariadb-dump -uroot acis > acis-backup.sql
```

`docker compose down` preserves the database and GameServer identity. Avoid
`docker compose down -v` unless you explicitly intend to delete those volumes.
