#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SQL_DIR="${SQL_DIR:-$SCRIPT_DIR/../sql}"

LSDBHOST="${LSDBHOST:-localhost}"
LSDB="${LSDB:-acis}"
LSUSER="${LSUSER:-root}"
LSPASS="${LSPASS:-}"

GSDBHOST="${GSDBHOST:-localhost}"
GSDB="${GSDB:-acis}"
GSUSER="${GSUSER:-root}"
GSPASS="${GSPASS:-}"

MYSQL_BIN="${MYSQL_BIN:-}"
if [[ -z "$MYSQL_BIN" ]]; then
	MYSQL_BIN="$(command -v mariadb || command -v mysql || true)"
fi

if [[ -z "$MYSQL_BIN" ]]; then
	echo "Unable to find the MariaDB/MySQL client (mariadb or mysql)." >&2
	exit 1
fi

if [[ ! -d "$SQL_DIR" ]]; then
	echo "SQL directory not found: $SQL_DIR" >&2
	exit 1
fi

mysql_args()
{
	local host="$1"
	local user="$2"
	local password="$3"

	MYSQL_ARGS=(--host="$host" --user="$user" --batch --skip-column-names)
	if [[ -n "$password" ]]; then
		MYSQL_ARGS+=(--password="$password")
	fi
}

run_sql()
{
	local host="$1"
	local database="$2"
	local user="$3"
	local password="$4"
	shift 4

	mysql_args "$host" "$user" "$password"
	"$MYSQL_BIN" "${MYSQL_ARGS[@]}" --database="$database" "$@"
}

sql_files_for_database()
{
	local role="$1"
	local file
	local files=()

	shopt -s nullglob
	for file in "$SQL_DIR"/*.sql; do
		case "$role:$file" in
			login:"$SQL_DIR"/accounts.sql|login:"$SQL_DIR"/gameservers.sql)
				files+=("$file")
				;;
			login:*)
				;;
			game:"$SQL_DIR"/accounts.sql|game:"$SQL_DIR"/gameservers.sql)
				;;
			*)
				files+=("$file")
				;;
		esac
	done

	if [[ "${#files[@]}" -eq 0 ]]; then
		echo "No SQL files found for the $role database in $SQL_DIR." >&2
		return 1
	fi
	printf '%s\n' "${files[@]}"
}

expected_tables()
{
	local file
	local files=("$@")
	local names=()

	for file in "${files[@]}"; do
		while IFS= read -r name; do
			[[ -n "$name" ]] && names+=("$name")
		done < <(sed -nE 's/^[[:space:]]*CREATE[[:space:]]+TABLE([[:space:]]+IF[[:space:]]+NOT[[:space:]]+EXISTS)?[[:space:]]+`?([[:alnum:]_]+)`?[[:space:]]*[(].*/\2/p' "$file")
	done

	if [[ "${#names[@]}" -eq 0 ]]; then
		echo "Could not find any CREATE TABLE statements in the SQL files." >&2
		return 1
	fi
	printf '%s\n' "${names[@]}" | LC_ALL=C sort -u
}

record_setup_version()
{
	local host="$1"
	local database="$2"
	local user="$3"
	local password="$4"

	run_sql "$host" "$database" "$user" "$password" --execute="
		CREATE TABLE IF NOT EXISTS docker_setup_state (
			setup_key VARCHAR(64) NOT NULL PRIMARY KEY,
			setup_version INT NOT NULL
		);
		INSERT INTO docker_setup_state (setup_key, setup_version)
		VALUES ('schema', 1)
		ON DUPLICATE KEY UPDATE setup_version = VALUES(setup_version);
	"
}

initialize_database()
{
	local host="$1"
	local database="$2"
	local user="$3"
	local password="$4"
	local -a files=("${@:5}")
	local -a expected=()
	local -A present=()
	local table
	local count=0
	local file

	mapfile -t expected < <(expected_tables "${files[@]}")
	while IFS= read -r table; do
		[[ -n "$table" ]] && present["$table"]=1
	done < <(run_sql "$host" "$database" "$user" "$password" --execute="SHOW TABLES")

	for table in "${expected[@]}"; do
		if [[ -n "${present[$table]:-}" ]]; then
			((count += 1))
		fi
	done

	if [[ "$count" -eq "${#expected[@]}" ]]; then
		echo "Database '$database' on '$host' already has the complete schema."
		record_setup_version "$host" "$database" "$user" "$password"
		return
	fi

	if [[ "$count" -ne 0 ]]; then
		echo "Database '$database' on '$host' has a partial L2 schema ($count of ${#expected[@]} tables)." >&2
		echo "No tables were changed. Back up the database and use the explicit fresh-install mode if you intend to recreate the L2 tables." >&2
		return 1
	fi

	echo "Initializing the empty database '$database' on '$host'."
	for file in "${files[@]}"; do
		echo "Applying $(basename "$file")"
		run_sql "$host" "$database" "$user" "$password" < "$file"
	done

	validate_database "$host" "$database" "$user" "$password" "${files[@]}"
	record_setup_version "$host" "$database" "$user" "$password"
}

validate_database()
{
	local host="$1"
	local database="$2"
	local user="$3"
	local password="$4"
	local -a files=("${@:5}")
	local -a expected=()
	local -A present=()
	local table

	mapfile -t expected < <(expected_tables "${files[@]}")
	while IFS= read -r table; do
		[[ -n "$table" ]] && present["$table"]=1
	done < <(run_sql "$host" "$database" "$user" "$password" --execute="SHOW TABLES")

	for table in "${expected[@]}"; do
		if [[ -z "${present[$table]:-}" ]]; then
			echo "Database '$database' is missing required table '$table'." >&2
			return 1
		fi
	done
}

fresh_database()
{
	local host="$1"
	local database="$2"
	local user="$3"
	local password="$4"
	local -a files=("${@:5}")
	local -a expected=()
	local table

	mapfile -t expected < <(expected_tables "${files[@]}")
	echo "WARNING: recreating the L2 schema in '$database' on '$host'. Existing L2 tables and their data will be deleted."

	for table in "${expected[@]}" docker_setup_state; do
		run_sql "$host" "$database" "$user" "$password" --execute="DROP TABLE IF EXISTS \`$table\`"
	done

	for file in "${files[@]}"; do
		echo "Applying $(basename "$file")"
		run_sql "$host" "$database" "$user" "$password" < "$file"
	done

	validate_database "$host" "$database" "$user" "$password" "${files[@]}"
	record_setup_version "$host" "$database" "$user" "$password"
}

install_mode()
{
	local mode="$1"
	local -a login_files=()
	local -a game_files=()

	mapfile -t login_files < <(sql_files_for_database login)
	mapfile -t game_files < <(sql_files_for_database game)

	if [[ "$LSDBHOST" == "$GSDBHOST" && "$LSDB" == "$GSDB" ]]; then
		local -a all_files=("$SQL_DIR"/*.sql)
		if [[ "${#all_files[@]}" -eq 0 ]]; then
			echo "No SQL files found in $SQL_DIR." >&2
			return 1
		fi
		case "$mode" in
			ensure) initialize_database "$LSDBHOST" "$LSDB" "$LSUSER" "$LSPASS" "${all_files[@]}" ;;
			fresh) fresh_database "$LSDBHOST" "$LSDB" "$LSUSER" "$LSPASS" "${all_files[@]}" ;;
			skip)
				echo "Rebuilding static gameserver tables in '$GSDB'."
				run_sql "$GSDBHOST" "$GSDB" "$GSUSER" "$GSPASS" < "$SCRIPT_DIR/gs_install.sql"
				for file in "${all_files[@]}"; do
					echo "Applying $(basename "$file")"
					run_sql "$GSDBHOST" "$GSDB" "$GSUSER" "$GSPASS" < "$file"
				done
				;;
			*) usage ;;
		esac
	else
		case "$mode" in
			ensure)
				initialize_database "$LSDBHOST" "$LSDB" "$LSUSER" "$LSPASS" "${login_files[@]}"
				initialize_database "$GSDBHOST" "$GSDB" "$GSUSER" "$GSPASS" "${game_files[@]}"
				;;
			fresh)
				fresh_database "$LSDBHOST" "$LSDB" "$LSUSER" "$LSPASS" "${login_files[@]}"
				fresh_database "$GSDBHOST" "$GSDB" "$GSUSER" "$GSPASS" "${game_files[@]}"
				;;
			skip)
				for file in "${login_files[@]}"; do
					echo "Applying $(basename "$file")"
					run_sql "$LSDBHOST" "$LSDB" "$LSUSER" "$LSPASS" < "$file"
				done
				echo "Rebuilding static gameserver tables in '$GSDB'."
				run_sql "$GSDBHOST" "$GSDB" "$GSUSER" "$GSPASS" < "$SCRIPT_DIR/gs_install.sql"
				for file in "${game_files[@]}"; do
					echo "Applying $(basename "$file")"
					run_sql "$GSDBHOST" "$GSDB" "$GSUSER" "$GSPASS" < "$file"
				done
				;;
			*) usage ;;
		esac
	fi
}

usage()
{
	echo "Usage: $0 [--mode ensure|fresh|skip]" >&2
	echo "  ensure  Initialize an empty schema or verify an existing complete schema."
	echo "  fresh   Recreate L2 tables and data. This is destructive."
	echo "  skip    Rebuild the static gameserver tables (legacy installer mode)." >&2
	exit 2
}

if [[ "${1:-}" == "--mode" ]]; then
	[[ "$#" -eq 2 ]] || usage
	install_mode "$2"
elif [[ "$#" -eq 0 && -n "${DB_SETUP_MODE:-}" ]]; then
	install_mode "$DB_SETUP_MODE"
elif [[ "$#" -eq 0 ]]; then
	echo "                        aCis database installation"
	echo "                        __________________________"
	echo
	echo "Options: (f) full install, recreates all L2 tables and data."
	echo "         (s) rebuild static gameserver tables."
	echo "         (q) quit."
	read -r -p "Installation type: (f) full, (s) skip or (q) quit? " prompt
	case "$prompt" in
		f|F) install_mode fresh ;;
		s|S) install_mode skip ;;
		q|Q) exit 0 ;;
		*) usage ;;
	esac
else
	usage
fi
