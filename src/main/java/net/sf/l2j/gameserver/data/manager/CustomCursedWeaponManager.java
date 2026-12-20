package net.sf.l2j.gameserver.data.manager;

import java.nio.file.Path;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import net.sf.l2j.Config;
import net.sf.l2j.commons.data.StatSet;
import net.sf.l2j.commons.data.xml.IXmlReader;
import net.sf.l2j.commons.pool.ConnectionPool;
import net.sf.l2j.gameserver.model.actor.Attackable;
import net.sf.l2j.gameserver.model.actor.Creature;
import net.sf.l2j.gameserver.model.actor.Player;
import net.sf.l2j.gameserver.model.entity.CursedWeapon;
import net.sf.l2j.gameserver.model.entity.CustomCursedWeapon;
import net.sf.l2j.gameserver.model.item.instance.ItemInstance;

import org.w3c.dom.Document;

public class CustomCursedWeaponManager implements IXmlReader
{
    private static final String LOAD_ORPHANED_CW = "SELECT itemId, playerId, playerKarma, playerPkKills FROM custom_cursed_weapons";
    private static final String DELETE_ORPHANED_ITEM = "DELETE FROM items WHERE owner_id=? AND item_id=?";
    private static final String RESTORE_ORPHANED_PLAYER = "UPDATE characters SET karma=?, pkkills=? WHERE obj_id=?";
    private static final String DELETE_ORPHANED_CW = "DELETE FROM custom_cursed_weapons WHERE itemId=?";

    private final Map<Integer, CustomCursedWeapon> _cursedWeapons = new HashMap<>();
    private boolean _configurationLoaded;

    public CustomCursedWeaponManager()
    {
        if (!Config.ALLOW_CURSED_WEAPONS)
        {
            LOGGER.info("Cursed weapons loading is skipped.");
            return;
        }
        load();
    }

    @Override
    public void load()
    {
        _configurationLoaded = false;
        parseFile("./data/xml/customCursedWeapons.xml");
        if (_configurationLoaded)
            removeOrphanedWeapons();

        LOGGER.info("Loaded {} custom cursed weapons.", _cursedWeapons.size());
    }

    private void removeOrphanedWeapons()
    {
        final List<OrphanedWeapon> orphanedWeapons = new ArrayList<>();
        try (Connection con = ConnectionPool.getConnection())
        {
            try (PreparedStatement select = con.prepareStatement(LOAD_ORPHANED_CW);
                 ResultSet rs = select.executeQuery())
            {
                while (rs.next())
                {
                    final int itemId = rs.getInt("itemId");
                    if (_cursedWeapons.containsKey(itemId))
                        continue;

                    orphanedWeapons.add(new OrphanedWeapon(itemId, rs.getInt("playerId"), rs.getInt("playerKarma"), rs.getInt("playerPkKills")));
                }
            }

            try (PreparedStatement deleteItem = con.prepareStatement(DELETE_ORPHANED_ITEM);
                 PreparedStatement restorePlayer = con.prepareStatement(RESTORE_ORPHANED_PLAYER);
                 PreparedStatement deleteWeapon = con.prepareStatement(DELETE_ORPHANED_CW))
            {
                for (OrphanedWeapon weapon : orphanedWeapons)
                {
                    deleteItem.setInt(1, weapon.playerId);
                    deleteItem.setInt(2, weapon.itemId);
                    deleteItem.executeUpdate();

                    restorePlayer.setInt(1, weapon.playerKarma);
                    restorePlayer.setInt(2, weapon.playerPkKills);
                    restorePlayer.setInt(3, weapon.playerId);
                    restorePlayer.executeUpdate();

                    deleteWeapon.setInt(1, weapon.itemId);
                    deleteWeapon.executeUpdate();

                    LOGGER.warn("Removed orphaned custom cursed weapon {} for player {}.", weapon.itemId, weapon.playerId);
                }
            }

        }
        catch (Exception e)
        {
            LOGGER.error("Couldn't remove orphaned custom cursed weapons.", e);
        }
    }

    @Override
    public void parseDocument(Document doc, Path path)
    {
        if (doc.getElementsByTagName("list").getLength() == 0)
            return;

        forEach(doc, "list", listNode -> forEach(listNode, "item", itemNode -> {
            final StatSet set = parseAttributes(itemNode);
            _cursedWeapons.put(set.getInteger("id"), new CustomCursedWeapon(set));
        }));
        _configurationLoaded = true;
    }

    /**
     * End the life of existing {@link CustomCursedWeapon}s, clear the map, and reload content.
     */
    public void reload()
    {
        for (CustomCursedWeapon cw : _cursedWeapons.values())
            cw.endOfLife();

        _cursedWeapons.clear();

        load();
    }

    public boolean isCursed(int itemId)
    {
        return _cursedWeapons.containsKey(itemId);
    }

    public CustomCursedWeapon getActiveWeapon(Player player)
    {
        if (player == null)
            return null;

        for (CustomCursedWeapon cw : _cursedWeapons.values())
            if (cw.isActivated() && cw.getPlayerId() == player.getObjectId())
                return cw;

        return null;
    }

    public Collection<CustomCursedWeapon> getCursedWeapons()
    {
        return _cursedWeapons.values();
    }

    public Set<Integer> getCursedWeaponsIds()
    {
        return _cursedWeapons.keySet();
    }

    public CustomCursedWeapon getCursedWeapon(int itemId)
    {
        return _cursedWeapons.get(itemId);
    }

    /**
     * Check if a {@link CustomCursedWeapon} can drop, verifying if it is already active and if the killed {@link Attackable} is a valid candidate.
     * @param attackable : The {@link Attackable} to test.
     * @param player : The {@link Player} who killed the {@link Attackable}.
     */
    public synchronized void checkDrop(Attackable attackable, Player player)
    {
        if (attackable!=null && attackable.isChampion()){
            for (CustomCursedWeapon cw : _cursedWeapons.values()) {
                if (cw.isActive())
                    continue;

                if (cw.checkDrop(attackable, player))
                    break;
            }
        }

    }

    /**
     * Assimilate a {@link CustomCursedWeapon} if the {@link Player} set as parameter already possesses one (which ranks up possessed weapon), or activate it otherwise.
     * @param player : The {@link Player} to test.
     * @param item : The picked up {@link ItemInstance}.
     */
    public void activate(Player player, ItemInstance item)
    {
        if (player == null || item == null)
        {
            LOGGER.error("Can't activate a custom cursed weapon without a player and item.");
            return;
        }

        final CustomCursedWeapon cw = _cursedWeapons.get(item.getItemId());
        if (cw == null)
        {
            LOGGER.warn("Removing unconfigured custom cursed weapon item {} from player {}.", item.getItemId(), player.getObjectId());
            player.destroyItem("CustomCursedWeapon", item, player, false);
            return;
        }

        // Can't own 2 cursed swords ; ranks the existing one, and ends the life of the newly obtained cursed weapon.
        final CustomCursedWeapon activeCustomWeapon = getActiveWeapon(player);
        if (activeCustomWeapon != null)
        {
            activeCustomWeapon.setPlayer(player);
            final ItemInstance activeItem = player.getInventory().getItemByItemId(activeCustomWeapon.getItemId());
            activeCustomWeapon.setItem(activeItem);
            if (activeItem == null)
            {
                LOGGER.warn("Removing custom cursed weapon {} because player {} no longer has it.", activeCustomWeapon.getItemId(), player.getObjectId());
                activeCustomWeapon.endOfLife();
                cw.activate(player, item);
                return;
            }

            activeCustomWeapon.rankUp();

            if (activeCustomWeapon == cw)
                player.destroyItem("CustomCursedWeapon", item, player, false);
            else
            {
                cw.setPlayer(player);
                cw.endOfLife();
            }
            return;
        }

        if (player.isCursedWeaponEquipped())
        {
            final CursedWeapon activeWeapon = CursedWeaponManager.getInstance().getCursedWeapon(player.getCursedWeaponEquippedId());
            if (activeWeapon != null)
            {
                activeWeapon.rankUp();
                cw.setPlayer(player);
                cw.endOfLife();
                return;
            }
            else
            {
                LOGGER.warn("Clearing missing cursed weapon {} from player {}.", player.getCursedWeaponEquippedId(), player.getObjectId());
                player.setCursedWeaponEquippedId(0);
            }
        }

        cw.activate(player, item);
    }

    /**
     * Retrieve the {@link CustomCursedWeapon} based on its itemId and handle the drop process.
     * @param itemId : The cursed weapon itemId.
     * @param creature : The {@link Creature} who killed the {@link CustomCursedWeapon} holder.
     */
    public void drop(int itemId, Creature creature)
    {
        final CustomCursedWeapon cw = _cursedWeapons.get(itemId);
        if (cw == null)
            return;

        cw.dropIt(creature);
    }

    /**
     * Retrieve the {@link CustomCursedWeapon} based on its itemId and increase its kills.
     * @param itemId : The cursed weapon itemId.
     */
    public void increaseKills(int itemId)
    {
        final CustomCursedWeapon cw = _cursedWeapons.get(itemId);
        if (cw == null)
            return;

        cw.increaseKills();
    }

    public int getCurrentStage(int itemId)
    {
        final CustomCursedWeapon cw = _cursedWeapons.get(itemId);
        return (cw == null) ? 0 : cw.getCurrentStage();
    }

    /**
     * Check if the {@link Player} is equipped with a {@link CustomCursedWeapon} on EnterWorld.<br>
     * <br>
     * If so, we set the {@link Player} and item references on the {@link CustomCursedWeapon}, then we reward associated skills to that {@link Player}.
     * @param player : The {@link Player} to test.
     */
    public void checkPlayer(Player player)
    {
        if (player == null)
            return;

        CustomCursedWeapon retainedWeapon = null;
        for (CustomCursedWeapon cw : _cursedWeapons.values())
        {
            if (cw.isActivated() && player.getObjectId() == cw.getPlayerId())
            {
                cw.setPlayer(player);
                final ItemInstance item = player.getInventory().getItemByItemId(cw.getItemId());
                cw.setItem(item);

                if (item == null)
                {
                    LOGGER.warn("Removing custom cursed weapon {} because player {} no longer has it.", cw.getItemId(), player.getObjectId());
                    cw.endOfLife();
                    continue;
                }

                if (player.isCursedWeaponEquipped())
                {
                    final CursedWeapon activeWeapon = CursedWeaponManager.getInstance().getCursedWeapon(player.getCursedWeaponEquippedId());
                    if (activeWeapon != null)
                    {
                        activeWeapon.rankUp();
                        cw.endOfLife();
                        continue;
                    }

                    LOGGER.warn("Clearing missing cursed weapon {} from player {}.", player.getCursedWeaponEquippedId(), player.getObjectId());
                    player.setCursedWeaponEquippedId(0);
                }

                if (retainedWeapon != null)
                {
                    retainedWeapon.rankUp();
                    cw.endOfLife();
                    continue;
                }

                retainedWeapon = cw;
                if (!item.isEquipped())
                    player.useEquippableItem(item, true);

                cw.giveDemonicSkills();
            }
        }
    }

    public static final CustomCursedWeaponManager getInstance()
    {
        return CustomCursedWeaponManager.SingletonHolder.INSTANCE;
    }

    private static class OrphanedWeapon
    {
        private final int itemId;
        private final int playerId;
        private final int playerKarma;
        private final int playerPkKills;

        private OrphanedWeapon(int itemId, int playerId, int playerKarma, int playerPkKills)
        {
            this.itemId = itemId;
            this.playerId = playerId;
            this.playerKarma = playerKarma;
            this.playerPkKills = playerPkKills;
        }
    }

    private static class SingletonHolder
    {
        protected static final CustomCursedWeaponManager INSTANCE = new CustomCursedWeaponManager();
    }

}
