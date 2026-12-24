# NPC HTML menus and custom actions

This guide explains how an NPC HTML button reaches Java code in this server,
and how to build a menu whose buttons run your own server-side actions.

## The request path

An NPC menu is not executable code. Its button contains a **bypass command**;
the client sends that string to the gameserver when the player clicks. The
server validates and routes the string, and Java decides what the action does.

For the usual NPC menu:

1. The server sends an HTML file in an `NpcHtmlMessage`.
2. `NpcHtmlMessage` scans the HTML for `bypass` attributes and registers those
   commands as valid for that player.
3. Clicking a button sends its bypass string in a
   `RequestBypassToServer` packet.
4. The packet handler checks that the command was in the recently sent HTML,
   verifies the player can interact with the referenced NPC, then passes the
   command to Java.
5. Java checks the command, validates game rules, performs the action, and may
   send another HTML page.

The main implementation points are
[`NpcHtmlMessage.java`](src/main/java/net/sf/l2j/gameserver/network/serverpackets/NpcHtmlMessage.java),
[`RequestBypassToServer.java`](src/main/java/net/sf/l2j/gameserver/network/clientpackets/RequestBypassToServer.java),
and [`Npc.java`](src/main/java/net/sf/l2j/gameserver/model/actor/Npc.java).

### Two common command forms

**NPC-instance command**

```html
<a action="bypass -h npc_%objectId%_Chat 0">Back</a>
<a action="bypass -h npc_%objectId%_multisell 12345">Browse items</a>
```

`%objectId%` identifies the spawned NPC instance, not its template/NPC ID.
After routing the command, the server removes the `npc_<objectId>_` prefix and
passes the remainder (for example, `Chat 0` or `multisell 12345`) to that
instance's `onBypassFeedback(player, command)` method. The base `Npc` handles
commands such as `Chat`, `Link`, `Quest`, and `multisell`; subclasses can add
their own commands and normally call `super.onBypassFeedback(...)` for commands
they do not handle.

**Quest/script event**

```html
<a action="bypass -h Quest MenuTutorial buy">Buy the item</a>
```

This is a different route: `RequestBypassToServer` parses the script name and
event, and `QuestList` dispatches the event to that registered script for the
player's current quest NPC. The script's `onAdvEvent(event, npc, player)`
method implements the action.

A useful pattern is to use an NPC-instance command to open a script's first
page, then use script events for the menu's buttons:

```html
<!-- Link placed in the NPC's existing entry page. -->
<a action="bypass -h npc_%objectId%_Quest MenuTutorial">Open my service</a>
```

The base NPC's `Quest MenuTutorial` handling opens the named script and calls
its `onTalk(...)`; that method supplies the first page. Buttons on that page
can then call `Quest MenuTutorial <event>`.

## End-to-end example: a small item service

The example below charges Adena and gives an Echo Crystal. Replace the NPC ID,
price, reward, and menu text with the values for your feature.

### 1. Add the HTML pages

For a non-quest script created with `super(-1, "custom")`, script response
pages are loaded from:

```text
data/html/script/custom/MenuTutorial/
```

Add a first page, `main.htm`:

```html
<html><body>
Welcome. I can exchange 200 Adena for an Echo Crystal.<br><br>
<button value="Exchange" action="bypass -h Quest MenuTutorial buy"
        width=100 height=25 back="L2UI_ch3.BigButton3" fore="L2UI_ch3.BigButton3">
<br>
<a action="bypass -h npc_%objectId%_Chat 0">Back</a>
</body></html>
```

Add `not-enough.htm` and `success.htm`, each with a way back to the menu. For
example:

```html
<!-- not-enough.htm -->
<html><body>You do not have enough Adena.<br>
<a action="bypass -h Quest MenuTutorial back">Back</a>
</body></html>
```

```html
<!-- success.htm -->
<html><body>Here is your Echo Crystal.<br>
<a action="bypass -h Quest MenuTutorial back">Back</a>
</body></html>
```

Keep the bypass commands inside quoted `action` attributes. When a new page is
sent, the server registers the bypasses in that page; a link to a command not
present in the current HTML will not pass the normal validation.

### 2. Implement the script

Create
`src/main/java/net/sf/l2j/gameserver/scripting/script/custom/MenuTutorial.java`:

```java
package net.sf.l2j.gameserver.scripting.script.custom;

import net.sf.l2j.gameserver.model.actor.Npc;
import net.sf.l2j.gameserver.model.actor.Player;
import net.sf.l2j.gameserver.scripting.Quest;

public class MenuTutorial extends Quest
{
	private static final int SERVICE_NPC_ID = 30006;
	private static final int ADENA_COST = 200;
	private static final int ECHO_CRYSTAL_ID = 4411;

	public MenuTutorial()
	{
		super(-1, "custom");
		addTalkId(SERVICE_NPC_ID);
	}

	@Override
	public String onTalk(Npc npc, Player player)
	{
		return "main.htm";
	}

	@Override
	public String onAdvEvent(String event, Npc npc, Player player)
	{
		switch (event)
		{
			case "buy":
				if (!player.reduceAdena("MenuTutorial", ADENA_COST, npc, true))
					return "not-enough.htm";

				giveItems(player, ECHO_CRYSTAL_ID, 1);
				return "success.htm";

			case "back":
				return "main.htm";

			default:
				return null;
		}
	}
}
```

`addTalkId(...)` registers this script for the NPC's talk events. It is
important: `QuestList` only dispatches the `Quest MenuTutorial event` bypass
to scripts registered on the player's current NPC. The script's public name is
its Java class name (`MenuTutorial`), and the event value is the final token in
the HTML command (`buy` or `back`).

The action is deliberately performed in Java, not in HTML. Validate ownership,
class/level, location, cooldowns, party state, item amounts, permissions, and
other requirements on the server for every event that needs them. Never trust a
button's display text or rely on having shown a particular page earlier.

### 3. Register the script

Add an entry to `src/main/resources/data/xml/scripts.xml` inside its `<list>`:

```xml
<script path="script.custom.MenuTutorial"/>
```

`ScriptData` loads this file at gameserver startup and constructs each listed
class. The `path` is relative to
`net.sf.l2j.gameserver.scripting`, so it must match the Java package and class
name exactly. If the class is absent from this list, the script is not
available to the menu.

### 4. Put the entry link in the NPC page

Add the `npc_%objectId%_Quest MenuTutorial` link to the page the NPC already
shows when talked to. In this example the NPC ID is `30006`, whose Gatekeeper
page is `src/main/resources/data/html/gatekeeper/30006.htm`. Put the link on
the appropriate page for your NPC:

```html
<a action="bypass -h npc_%objectId%_Quest MenuTutorial">Open my service</a>
```

This first command is handled by `Npc.onBypassFeedback` as a request to open
the named script. Its `onTalk(...)` result is then rendered as
`data/html/script/custom/MenuTutorial/main.htm`. The later `Quest MenuTutorial
buy` button calls `onAdvEvent(...)`.

## How HTML results and paths work

`Quest.showResult(...)` interprets a script callback result as follows:

| Callback result | What the server does |
| --- | --- |
| `main.htm` or another `.htm`/`.html` name | Loads a script HTML page |
| A string beginning with `<html>` | Sends that string as inline HTML |
| Any other non-empty string | Sends it as a player chat message |
| `null` or an empty string | Sends no response |

For the example's `super(-1, "custom")`, a returned `main.htm` resolves under
`data/html/script/custom/MenuTutorial/`. The general pattern is
`data/html/script/<description>/<JavaClassName>/<returnedFile>`. A real quest
(positive quest ID) instead uses `data/html/script/quest/<JavaClassName>/`.

The NPC object ID is supplied to script HTML responses and `%objectId%` is
replaced when an NPC is present. For HTML sent directly by a custom handler,
follow the existing pattern: create `new NpcHtmlMessage(npc.getObjectId())`,
load the file, replace `%objectId%` if needed, then send it to the player.

## Alternative: custom command on an NPC class

Use a custom `onBypassFeedback(...)` override when the action is intrinsic to
an NPC Java type, or when it belongs alongside that type's existing commands.
The HTML might use:

```html
<a action="bypass -h npc_%objectId%_MyAction">Do the action</a>
```

Then the NPC class handles the stripped command:

```java
@Override
public void onBypassFeedback(Player player, String command)
{
	if (command.equalsIgnoreCase("MyAction"))
	{
		// Check eligibility and perform the action here.
		return;
	}

	super.onBypassFeedback(player, command);
}
```

For this override to run, the spawned NPC must actually use that Java class;
adding a method to an unrelated class does not attach it to the NPC. This
approach requires following the project's NPC type/template setup. For an
independent menu feature, a `Quest` script is usually easier to isolate and
register.

## Test and troubleshoot

1. Build the gameserver after adding or changing Java:

   ```sh
   ./gradlew compileJava
   ```

2. Make sure the deployed `data/xml/scripts.xml` contains the new script entry,
   and that all returned HTML files are deployed under the matching script
   directory.
3. Restart the gameserver so `ScriptData` loads the new class. The code also
   has an admin script reload path, but for a first setup a restart avoids
   confusion about whether the updated class was compiled/deployed.
4. Talk to the intended NPC. Click the entry link, then each menu action.
   Verify both the successful path and rejected cases (for example, not
   enough Adena).
5. If the menu does not open, check the NPC page path and the entry bypass. If
   the menu opens but buttons do nothing, check the exact script class name,
   `<script path>`, `addTalkId` NPC ID, event spelling, and server logs.
6. If a click is rejected before Java runs, make sure the clicked bypass is in
   the currently displayed HTML and that the player is still in interaction
   range of the NPC.

Useful repository examples include the gatekeeper HTML and class
([`30006.htm`](src/main/resources/data/html/gatekeeper/30006.htm),
[`Gatekeeper.java`](src/main/java/net/sf/l2j/gameserver/model/actor/instance/Gatekeeper.java))
and the script-based Echo Crystal service
([`EchoCrystal.java`](src/main/java/net/sf/l2j/gameserver/scripting/script/feature/EchoCrystal.java)).
