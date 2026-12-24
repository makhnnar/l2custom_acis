#!/bin/sh

set -eu

IDENTITY_FILE="/var/lib/l2custom_acis/hexid.txt"
CONFIG_FILE="/opt/l2custom_acis/game/config/hexid.txt"

if [ ! -s "$IDENTITY_FILE" ]; then
	echo "Persisted GameServer identity is missing at $IDENTITY_FILE." >&2
	echo "Run the Docker setup service before starting the GameServer." >&2
	exit 1
fi

cp "$IDENTITY_FILE" "$CONFIG_FILE"
./startCmsServer.sh &
exec java -Xmx2G -cp "./libs/*:l2jserver.jar" net.sf.l2j.gameserver.GameServer
