# Embervale Online — Change log

Newest first. Each entry lists what changed for players; technical notes are indented.

## 2026-12-25 — v0.20.0: Hero makeover (movement, faces, hair, outfits)
- Heroes move better: they flinch away from whoever hits them, die with a proper slump and rise back up on respawn, fidget when idle (shoulder roll, bowed head, bowstring check, staff tap), turn on the spot, and capes and hair trail as you run, stop and turn. Mounted heroes trot.
- Fighters alternate an overhead chop and a horizontal sweep; skills use a bigger power swing. Weapons no longer clip through heads, capes or shields (greatsword now held in a high guard).
- New faces: bigger, more detailed eyes, real brows, and expressions (blink, hit, cast, attack, knocked out, and a grin on level-up and rare drops).
- New hair: a real hairline with separate pointed bangs, face-framing locks, cowlicks and swinging tails. Helmets show your bangs under the rim.
- Outfits: softer shading and readable metal; Wyrmforged raid armour has its own dragon-scale look; expansion blue sets 3–5 each have their own theme (tide, glass and stars, cinder); white tiers T5–T8 now look different from each other; better plate, leather, cloth, belts and capes; hands have fingers.
- Your hero keeps the same hair style, colours, eye shape and skin. Heroes are a little lighter to draw on phones.
    - New js/hero_face.js (shared face atlas, 8 expressions, parts.setExpr / parts.expr); hairSway springs; parts.setHandPose; parts.clothPivots; 3-band toon ramp + rim + baked AO; distance-scaled ink; fighter pose data on SUP_POSE. Branch hero-merge (hero-dev + hero-look + hero-face).

## 2026-12-20 — v0.19.9: Auto-play learns boss mechanics

- **Auto-play dodges.** Auto-hunt, auto-quest and dungeon auto-play see every boss, elite and champion telegraph and step out of it after a short, human-like delay. Melee step out and back in; ranged keep shooting while they move. In testing it avoided about 90-100% of telegraphed hits, took about half the damage per minute, used far fewer potions and did not die.
- **It learns each monster.** It remembers what hit it and adapts: it widens its margins and stands clear of cleaves and slams. It also shields or drinks a potion before a big hit it can't escape, and rests before pulling a boss. The first time it figures out an ability you'll see "🧠 Learned: …". What it learns is saved with your hero.
- **Companions and Bane** dodge dungeon telegraphs too.
- It only acts while auto-play is on: never during manual control, and not in the Vyrnax raid or the Sunken Colosseum, which have their own bots. Admin knob autoDodgeReact sets the reaction delay (default 0.25 s).

## 2026-12-20 — v0.19.8: Gear rebalance

- **Newer gear is stronger.**
    - Every gear value above Lv35 (weapon damage, armour, stats, Resist) gets +3% per level: Lv44 ×1.27, Lv52 ×1.51, Lv60 ×1.75. That matches the expansion monsters.
    - Dungeon blue sets are 10% stronger.
    - PvP honour armour keeps pace with the same-level dungeon set.
    - Raid gear and anything Lv35 or below are unchanged.
- **What this means:** a fresh Lv44 dungeon blue at +0 now edges out a +10 Lv35 raid piece, and wins from +1. A Lv52 dungeon kit at +0 roughly ties a +10 Lv35 raid kit; both at +10, the Lv52 kit is about 50% stronger. An old +10 stays ahead of newer gear for about 9-13 levels instead of about 25.
- **Your gear keeps up:** items you already own at Lv36+ are rescaled once when you log in, keeping their roll %, enhancement and buffs.
- New admin knobs: gt_curveLvl, gt_curveFrom, gt_setMult, gt_pvpMult, gt_raidMult, gt_enhPerLevel.

## 2026-12-20 — v0.19.7: Tighter enhancement glows, 1 m auto-hunt

- **Enhancement glows reworked:** the glow now hugs the weapon, as a thin flowing shell along its outline with a few small sparks rising off it. The big fans, rings and flares are gone. Each tier keeps its colour up to +8, +9 shifts toward violet, and **+10 is a dark violet aura** on every weapon. Shields glow on the rim, boss and emblem only.
- **1 m auto-hunt:** a new hunting radius. The hero stays on the spot and fights whatever comes to it, with no roaming and no elite hunting.
- **Admin portal:**
    - Live tabs refresh every 45 s.
    - New Progression tab, and leaderboards for honor brackets 1-6, levels, gear score, raid and Colosseum.
    - Drops show source, weapon type and level bands to 60. Deaths show monster, zone and auto-play.
    - Version filter, and banners when the game is newer than the admin page.
    - Content lists (zones, classes, promotions, weapon types, brackets) are read from the game itself.
    - New telemetry for raid and Colosseum loot, held loot, rare consumables, death details and a per-session play summary. The detailed views need supabase/schema_v10.sql.
- **Fix:** auto-play fights back monsters attacking from range (up to the hunt radius, at least 15 m). Before, it only reacted to attackers within about 5 m, so a ranged monster could shoot it unanswered.

## 2026-12-19 — v0.19.6: Fixes

- **Raid and Colosseum loot is never lost:** if your bag and storage are both full, the item is held and handed to you as soon as a bag slot frees up.
- **Auto-quest** now tells you once that the Trial of the Mirror has to be fought by hand, instead of quietly working around it.
- **Fixes:**
    - Memory leaks: mounting and dismounting, and the Trial of the Mirror, left models in memory, which slowed long sessions on phones.
    - Switching graphics quality to or from Low now updates your hero right away.
    - A dead hero could still drink a potion or read a scroll.
    - Hotbar slot numbers were cut off on the skills screen.
    - The quest log and NPC quest lists now show the main story first.
    - The bag-full message no longer names Pim in Thornwick.

## 2026-12-19 — v0.19.5: New weapons, movement and enhancement glows

- **Weapon types for every class:**
    - Cleric: mace or warhammer, both with a shield. The hammer hits 45% harder and swings 35% slower.
    - Archer: composite bow or crossbow. The crossbow does +25% damage, ignores 15% of armour, is 15% slower and has 85% of the bow's range.
    - Mage: staff or wand. The wand has 15% less spell power, attacks and casts 12% faster, and has +5% crit.
    - Fighter: sword and shield, greatsword or greataxe.
    - Existing weapons keep their type, numbers and names. The new types drop, are sold by the blacksmith, and appear in boss, raid and Colosseum loot. New legendaries: Dawnpeal Greathammer, Stormlatch Arbalest, Wand of the Ninth Ember, plus raid versions.
- **New weapon and shield models:** every class's weapons rebuilt with far more detail, with each tier its own design. Shields have engraved rims, tier emblems, corner ornaments and charms. Legendaries were upgraded.
- **Enhancement glows:** each tier has its own glow (forge embers, runes, lava, storm sparks, stars, a sun corona, leaves, crystal shards, dragonfire, sea-glass). It builds from a faint glint at +1 to a full aura, signature ring and swing trail at +9/+10. Low graphics quality shows the glow only.
- **Hero movement:**
    - Walking and running were rebuilt: feet plant, hips sway, arms swing, and the body bobs and leans.
    - No more armour gaps at the hips, knees, boots, elbows or shoulders.
    - Greataxe held two-handed in a ready guard. Cleric, archer and mage weapons are held cleanly without passing through the body. The bow is gripped at the middle and drawn to the jaw. The hammer is one-handed with the shield.
- **Fixes:**
    - The XP lock at the Solspire Chronicler works.
    - Quests from older saves whose objectives changed can progress again.
    - Leftover quest items can be destroyed.
    - The world map's "Via Wayfinder" uses Sorrel in the expansion.
    - The quest log shows the right chapter.
    - The second-promotion buttons on phones work.
    - Quest tab lock reasons are correct.

## 2026-12-19 — v0.19.4: Expansion rebalance, fixes and quality of life

- **Expansion difficulty rebalanced:** the doubled monster damage from v0.19.3 is reverted (it let bosses one-shot archers and mages). Ch5-7 monsters keep double HP and now have 50% more armor. Knobs expHp (2), expDmg (1), expDef (1.5).
- **10-slot hotbar:** ten skill slots plus the set skill. On phones, 5 skills per page (tap the page button); on desktop one row. Keys 1-9 and 0, set skill on - (or G). Existing hotbars keep their skills.
- **Potions cap at 999** of each kind in the pouch.
- **Return scrolls in the pouch:** Hearthstone and Solspire Return Scrolls now live in the pouch too (no bag space).
- **Solspire Return Scroll:** takes you back to Solspire once you have been there; sold by Solspire's healer (and potion sellers) and dropped by expansion monsters (2%, elites 10%). Auto-quest uses it.
- **Respawn nearby:** dying in a field zone now respawns you at that zone's camp (nearest friendly NPC), in a dungeon at its entrance, instead of back in Thornwick.
- **Blacksmith and jeweler quests:** Brom and Ilsa in Solspire had quests you could only get on auto-quest (their menu had no Quests tab). Every quest NPC now shows the Quests tab.
- **Auto-quest fixes for the expansion:**
    - Open-world bosses are now fought: Thalassa, Colossus, Ozmar, Celestine, Nyxar, Shardheart, Brinescar, Kaa'ruk, Prism Hulk and Sirocco were skipped before.
    - Defend, survival and escort encounters complete. Wave monsters used to drop aggro or ignore hits, and auto-quest stood idle beside them.
    - Restocking potions and selling now use the nearest merchant instead of walking back to Thornwick.
    - "Kill any monster" bounties no longer camp at a champion's spawn.
- **PvP brackets for Lv36+ fixed:** Lv36-47 and Lv48-60 heroes are matched, ranked and paid honor in their own brackets (they were treated as Lv26-35).
- **Companions and Bane level up with you** during a contract.
- Fixes: quest items could be sold for 0g; the travel fee was taken even when travel was refused; the raid death screen said "Return to Thornwick"; Vyrnax and Warfront labels on the world map; the story-cap banner at Lv45; old or partial saves could fail to load; skills that no longer exist kept their points (now refunded); "Re-roll stats" on items with no stats; the Colosseum HUD covered the menu on phones; overlapping zone names on the landscape world map.

## 2026-12-19 — v0.19.3: Smarter auto-play, tougher expansion

- **Auto-quest:** while waiting in a quest area for the quest's monsters to respawn, auto-quest now hunts the other monsters in that area instead of standing idle. It switches back to quest monsters as soon as one appears.
- **Expansion zones twice as hard:** every monster in the Chapter 5-7 zones and dungeons (Solspire, Stormbreak, Thornwild, Glasswind, Starfall, Voidscar, Drowned Bastion, the Observatory, the Ash Throne) has double HP and double damage, on top of the per-level ramp. Raids are unchanged.
    - Knobs expHp / expDmg (default 2).
- **Auto-hunt priority:** Champions first, then Elites, then normal monsters. Champions are only taken on when they are at most 1 level above you and you carry 3+ healing potions; if you run out of potions below 25% HP, auto-hunt backs off that champion for 10 minutes.
    - Knob autoChampLv (default 1); settings autoQuestFill / autoChamp (default on).
- **Admin portal:** the Tuning tab is grouped into collapsible sections with a filter box, and every knob has a help tip (ⓘ, or hover) explaining what raising or lowering it does. `admin.html?offline=1` previews it without signing in.

## 2026-12-18 — v0.19.2: Pouch, gear rules, tougher expansion

- **Pouch:** potions, Forge Shards and Re-roll Stones now live in a Pouch at the top of your bag and take no bag space. They are picked up even when your bag is full. Tap one in the pouch to use or sell it. Anything already in your bag or storage moves there automatically. Mail can still send them.
- **Enhancement no longer transfers** when you equip a new item: each item keeps its own +level. Upgrade checks and auto-equip now count the +level.
- **Re-roll limit:** each item can be re-rolled up to 10 times. The re-roll box shows how many are left.
- **Tougher expansion:** above Lv 35, monsters, elites, champions and dungeon bosses gain extra HP and damage each level (Lv 60: +75% HP, +50% damage); dungeons get a further +10%.
- **Bane** (the legendary mercenary) hits for 65% and has 80% HP of before.
    - Knobs: rerollMax, hardFrom/hardHp/hardDmg/hardDung, baneDmgMult/baneHpMult. hero.pouch = {key: qty}; D.POUCH_KEYS.

## 2026-12-18 — v0.19.1: Phone layout fixes
- **World map on phones (portrait):** zones, dungeons and raids no longer pile on top of each other. Every place has its own spot with a readable name, and the map scrolls.
- **Auto-play banner on phones:** it now sits just below the menu buttons instead of covering the settings button, and no longer says "Hunting — Hunting".
- **Landscape:** the auto-play banner no longer overlaps the menu, and the map's dungeon row fits better.
- **World champions** announce themselves once when they appear, instead of every time you enter their zone.

## 2026-12-17 — v0.19.0: The Shattered Coast (Level cap 45)
- **Level cap raised to 45** and **Chapter 5 begins**: after the Burnt Grove, Elder Maren sends you north over **Frostveil Pass** (Lv 36) to **Solspire**, the city on the sun-mesa, where Hierarch Auren guards the dimming Sun-Crystal.
- **Two new zones**: **Stormbreak Coast** (Lv 36–41: shipwrecks, a ruined lighthouse, tidekin raiders) and **Thornwild Jungle** (Lv 41–47: overgrown temples, jade panthers, mask cultists), each with a camp, a mercenary captain and three named elites.
- **World champions**: Thalassa the Storm-Caller walks the coast and the Verdant Colossus wakes in the jungle — group fights with big loot, announced when they appear, back 45–60 minutes after they fall.
- **New dungeon — The Drowned Bastion** (Lv 42+): Admiral Corvane, the Tidebound, with Tidal Surge, Anchor Drop and Undertow, plus the new **Drowned blue sets** and his own weapons and necklace.
- **About 50 new quests**, including the new **escort**, **defend** and **survival-wave** quests.
- **New skills** at Lv 38 and 42 for every class, **new gear tiers** (Lv 36 and 43) and new PvP brackets for Lv 36+.
- **New mount — the Stormstrider** (Lv 40 quest from Sorrel the Waykeeper in Solspire), faster than any mount before it.
- **Bane the legendary mercenary now fights at your level.**
- The world map scrolls to show the new lands, and auto-hunt no longer wanders off after world champions.
- Fix: mercenaries knocked down or stunned now get back up (they could stay frozen for the rest of a fight).

## 2026-12-14 — v0.18.1: Patch notes
- **Patch notes on the hero select screen**: the latest update's highlights are shown under your heroes (with a NEW tag until you've read them), and "See all updates" opens the full history.

## 2026-12-14 — v0.18.0: Blessings
- **Four cleric Blessings** (party buffs, 15 minutes, saved with your hero): Blessing of Valor (+4–12% attack & skill power, Lv 6), Blessing of the Aegis (+6–18% defense, Lv 11), Blessing of Vigor (+5–15% max HP, Lv 15), Blessing of Clarity (+6–18% max MP, Lv 19). They bless you and every hired mercenary; the strongest copy wins. Castable in town; auto-play recasts them when they're about to run out.
- **The Lightbinder mercenary blesses the party**: she keeps all four up on you and your mercenaries (rank grows with her level — rank 5 at Lv 32+), between heals.
- Blessings show on the buff bar with a gold glow and minutes left.

## 2026-12-14 — v0.17.5
- Fix: the Lightbinder healer now walks toward a hurt ally who is out of her reach (she used to only heal whoever was already close, so melee mercenaries like Bane fighting on the boss's far flank got no heals). Her reach in the Cinder Caldera is 30 m (22 m elsewhere), and resurrection uses the same reach. Bane received ~9x more healing in the raid test.

## 2026-12-14 — v0.17.4
- Mailbox: the 📬 button glows and wiggles while you have unread mail, until you open your Inbox; new letters start it again. Mail is checked as soon as you enter the world (then every 90 s), and the "New mail" toast names the sender.

## 2026-12-14 — v0.17.3: Respecs
- **Skill reset**: a new Reset button on the Skills page refunds every skill point you've spent (you keep your class's free starting skill; the hotbar keeps only skills you still know). Tap twice to confirm.
- **Stat reset is now hefty**: both resets cost 800 × level² gold — 980,000g at Lv 35, 320,000g at Lv 20, 80,000g at Lv 10 — and are free up to Lv 5. Admin Tuning: statResetMult, skillResetMult.

## 2026-12-14 — v0.17.2
- Mail: the "To" box is now a hero picker. Tap it to see heroes you've mailed recently and the most recently active players; type to filter (name, class and level shown). Heroes sharing a name are flagged. (supabase/schema_v8.sql, installed)

## 2026-12-14 — v0.17.1
- Legendary mercenary Bane now costs 10x a normal mercenary (was 5x; admin knob baneCostMult).

## 2026-12-14 — v0.17.0: Legendary mercenary — Bane
- **Bane the Gladiator can be hired**: a real Lv35 hero with his own stats, +10 raid gear and look. Only at Sergeant Kira's camp in the Cinder Caldera, raid only (he waits at the camp if you leave), 5x a normal mercenary's cost (10x from v0.17.1) (admin knob baneCostMult). Counts as one of your 3 companions.
- He stays in sync with the owner's live character, so his gear and stats update as Bane's do.
  - Technical: supabase/schema_v7.sql (legend_hero); offline he uses a built-in copy from 2026-12-13.

## 2026-12-14 — v0.16.1: Class-neutral drops
- Gear drops no longer favour your own class: normal drops, set pieces, elite armor, unique and ultra-rare weapons, jewelry stat rolls and Vyrnax's raid loot now pick each class equally (was 70–80% your class, plus an extra own-class set roll). Use mail to trade off-class finds.
- Vendors (raid Ember-Warden, PvP quartermaster) and quest rewards still give gear for your class.

## 2026-12-14 — v0.16.0: Mail & trading
- **Mail (📬 in the menu, works anywhere)**: send any item or stack from your bag, gold, and a note to another hero by name.
- **Cash on delivery**: put a price on a parcel; the recipient pays that gold to take the item and it is mailed back to you automatically. They can also return the parcel unopened.
- **Postage**: 100g per item + 1% of gold sent (admin Tuning: mailPostage, mailGoldFeePct, mailPerHour).
- Unclaimed mail returns to the sender after 30 days. A "new mail" badge and toast show when something arrives.
- Safe by design: every send/take happens on the server together with your cloud save, so items can't be duplicated or lost if the connection drops. Locked 🔒 items must be unlocked before sending. Guest accounts can't use mail.
- Admin portal: new Mail tab with every letter, item, gold and cash-on-delivery payment, searchable by hero or item.
- Database: supabase/schema_v6.sql (installed).

## 2026-12-13 — v0.15.0: Stat balance pass
- **Enhancement stat gains reduced**: each + now adds orange 2–3, blue 1–2, unique 1–2, green 1, white 0–1 to every stat on the item (was 5–6 / 3–4 / 2–3 / 2 / 1). Existing gear is recalculated on load. Base rolls, weapon type and stat points matter again.
- **Every stat is useful**: INT on a Fighter, Cleric or Archer now gives Resist and MP; STR on a Mage gives defense. Re-rolls and new jewelry/weapons avoid your class's off-stat.
- **Dexterity and misses matter**: new hit model — equal aim vs evasion hits 84% of the time; DEX raises aim (1.2 per point) and evasion, up to a 95% hit cap. Monsters dodge more, and DEX builds dodge noticeably more monster and raid hits.
- **PvP (Warfront)**: potions have an 8 s cooldown, HP regen in combat is 25% of normal, and armor blocks less of PvP damage. Same-gear fighter duels now last about 20 seconds instead of never ending.
- **Warfront rivals are geared to you**: rival NPCs now have about 85% (±10%) of your HP, attack and defense, shaped by their class. (Placeholder for real players — the admin can turn them off.)
- **Class tuning**: Cleric +15% HP and +15% defense. Archer more damage, HP and armor. Mage less spell damage, more HP and armor. Greataxe is the hardest hitter again (1.4x), greatsword gets +7% crit, sword & shield trades damage for its shield. Resist reaches its cap later.
- **Vyrnax**: 1.6M health to match the new stat levels (solo kill about 10 minutes with near-perfect play).
  - Admin knobs: pvpPotCd, pvpRegenMult, pvpArmorK, pvpDmgMult, pvpRivalPct, warfrontRivals; gt_aimLv/aimDex/hitBase/hitUp/hitDown/hitMax/hitMin/mobEvaLv/mobEvaBase/intRes/intMp/strDef.

## 2026-12-13 — v0.14.2: Raid potion cooldown
- Potion cooldown in the Cinder Caldera is now 6 seconds (was 8).

## 2026-12-13 — v0.14.1: Vyrnax tuning
- Vyrnax: 2x the original health (was 3x), 1.25x damage (was 1.5x), hard enrage after 18 minutes (was 10). Still Lv 50 with 1.5x defense and the new debuffs. A top-geared hero can now win solo with near-perfect play.
- Admin portal Tuning tab shows what each value means in the game (e.g. the boss's actual HP), updating as you type.

## 2026-12-13 — v0.14.0: Vyrnax awakens (harder raid)
- Emberwyrm Vyrnax is now Lv 50 with 3x the health, hits 1.5x harder and has 1.5x the defense.
- New debuffs: Scorched Armor (Rending Claw, +10% damage taken per stack, up to 3), Cinder Weakness (Tail Sweep, -20% damage dealt) and Ash-Blind (Searing Breath, lower aim and evasion).
- Auto-play in the raid now crosses lava to reach pylons, adds and the boss while your HP is healthy (companions too), instead of stalling at the edge.

## 2026-12-13 — v0.13.9: Re-roll Stones
- New material: Re-roll Stone. Drops from elites (2%), dungeon bosses (25%) and Vyrnax (1, plus a 50% chance of a second).
- Use stones to re-roll an item's main stats: it gets a new random set of STR/END/DEX/INT/SPR (same number of stats) with fresh values. Damage, armor, Resist, block, bonuses, set and + level stay. Enhancement gains follow the new stats. The new roll always replaces the old one; locked items can't be re-rolled.
- Cost: 1 stone for normal/fine, 2 unique, 3 rare, 5 raid. Re-roll from the item view or the blacksmith's Re-roll tab.

## 2026-12-13 — v0.13.8: Auto-play knows the raid
- Auto-play in the Cinder Caldera now plays the Vyrnax fight: it dodges telegraphs and lava, stands in the Heart of Embers soak, breaks the pylons while Vyrnax is in the sky, handles adds, and goes back on the boss when he lands.

## 2026-12-13 — v0.13.7: Enhancement transfer fix
- When a + level carries over to a new item, the new item now gets its own stat gains for that level: its rarity's range (orange +5–6, blue +3–4, ...) on each of its own stats. Before, it kept the old item's gains (wrong size, missing stats).
- Items that were affected are repaired automatically the next time you load your hero.
- Each item's gain for a given level is fixed, so swapping items back and forth or failing and retrying can't reroll it.

## 2026-12-13 — v0.13.6: Compare, dungeon reload, camp mercenaries
- Compare: open any gear in your bag or storage and tap Compare to see it side by side with what you're wearing (both rings for a ring; the shield or two-hander it would replace), with the base-stat difference and Equip / Replace ring buttons.
- Reloading or logging in while inside a dungeon brings you back to that dungeon's entrance.
- Mercenary captains at every field camp: Hedge-Knight Orla (Greenmoor), Ranger-Captain Bren (Duskwood), Sellsword Garrick (Ashen Crags) and Captain Yrsa Coldhand (Frostveil).
- Dungeon auto-hunt only takes on the boss when you're within 2 levels and carry at least 3 healing potions.

## 2026-12-13 — v0.13.5: Upgrades compare base stats
- Upgrade arrows, item comparisons, auto-equip and "keep upgrades" now compare base stats with base stats, ignoring enhancement on both items. A better-rolled +0 piece now shows as an upgrade over a worse +7 one, and your + level carries over when you equip it.

## 2026-12-12 — v0.13.4: Dungeon auto-hunt takes on the boss
- Auto-hunt in a dungeon now fights the dungeon boss too, after clearing the other monsters, as long as the boss is no more than 5 levels above you.

## 2026-12-12 — v0.13.3: Auto-play accepts quests
- Auto-play now accepts quests automatically (Settings → Auto-play → Auto-accept quests, on by default; turn it off to be asked first).
- The game version now shows on the login screen and the hero select screen.

## 2026-12-12 — v0.13.2: Connection diagnostics
- If logging in can't reach the server, the game runs a connection test in the background and shows a diagnostic code (e.g. GJBBB-7K2Q) to send to the game owner.
- The connection test page (diag.html) gives the same code. Reports are logged for the owner; if the device can't reach the server, the report is saved and sent automatically later.

## 2026-12-12 — v0.13.1: Login reliability
- Logging in now retries automatically if the connection drops for a moment, and a failed connection points to the connection test page.

## 2026-12-12 — v0.13.0: Build focus, auto-equip, enhancement transfer
- Build focus (character menu): PvE, PvP or Balanced. Upgrade arrows, item comparisons, "keep upgrades" and ring swaps judge gear for your focus. Shows the recommended stat-point split for your class, and Auto-assign spends points that way.
- Auto-equip (on by default): better gear for your focus is equipped as soon as you get it. "Equip best" equips the best of your bag right away. Locked items and set bonuses are respected.
- Your enhancement carries over: equipping a new piece in the same slot moves the higher + level (and its stat gains) to the new item.
- Enhancing now adds flat stats per level by rarity: orange +5–6, blue +3–4, unique +2–3, green +2, white +1 to every primary stat on the item. Damage, armor, block and Resist still gain 7% per level. Items you already enhanced were converted.

## 2026-12-12 — v0.12.10: Enhancing tweaks
- The blacksmith's Enhance tab now lists only the gear you're wearing.
- New: Protect level. From +7 up, pay extra gold (3× the strike cost) so a failed strike doesn't drop the item's level. You still lose the gold and shards on a failure.

## 2026-12-12 — v0.12.9: Bigger bag
- The bag now has 5 pages (160 slots), up from 2. Existing heroes get the new pages automatically.

## 2026-12-12 — v0.12.8: Owner test tool
- Owner account only: Settings has a 1-hit kill toggle for testing. Warfront honor isn't submitted while it's on.

## 2026-12-12 — v0.12.7: Raid boss stays until slain
- Emberwyrm Vyrnax now stays awake until he is killed. After a kill he sleeps 24 hours, then wakes and waits again. No more 20-minute windows.
- Admin portal (Tuning tab): buttons to respawn the raid boss and all dungeon bosses for every player.
- Live tuning from the admin portal now reaches players within 3 minutes.

## 2026-12-12 — v0.12.6: Pick any rarity for bulk sell and salvage
- Bulk sell and Bulk salvage now let you pick each rarity: Normal, Fine, Unique, Rare and Raid. Unique, Rare and Raid items (including set, PvP and raid pieces) are only included when you pick them, and the button asks you to confirm.
- "Keep possible upgrades" now protects upgrades of every rarity.
- Auto-play still only ever sells Normal and Fine items.

## 2026-12-12 — v0.12.5: Jewelry buff tuning
- Blue and orange jewelry bonuses (crit, damage, HP % and so on) are now stronger than green ones, not just more numerous.

## 2026-12-12 — v0.12.4: Jewelry rework — Resist
- New stat, Resist: every necklace, earring and ring has base Resist that grows with its level. Resist cuts magic damage (caster monsters, boss and elite skills, Vyrnax's breath and meteors, rival skills in the Warfront) by up to 60%. Physical hits still use armor.
- Each slot has a theme: necklaces roll Max HP / Max MP / HP regen, earrings Crit / Crit damage / Attack speed, rings Damage / Damage reduction / MP regen.
- Jewelry stats by rarity: white 1, green 2, blue 3, orange 4 of STR/END/DEX/INT/SPR. Blue and orange pieces are much stronger than green. Raid Hoard jewelry is now orange.
- Jewelry you already own gets its Resist added automatically.

## 2026-12-12 — v0.12.3: Salvage, hover details
- Salvage: break down gear you don't need into Forge Shards from the item view, or use Bulk salvage in the bag (same filters as bulk sell, with a shard preview). Higher level and rarer items give more; part of the shards spent enhancing an item come back. Locked and equipped items can't be salvaged; blue, orange, unique, set, raid and PvP items ask first.
- On PC, hover over any item in your bag, gear or storage to see its details and how it compares to what you wear.

## 2026-12-12 — v0.12.2: Ring swap fix
- Equipping a ring when both ring slots are full now replaces the weaker of your two rings, not always the first one.

## 2026-12-12 — v0.12.1: Elite auto-hunt, admin Gear table
- Auto-hunt now goes after elites: it heads to the nearest elite in the zone, kills it and its pack, then moves on to the next one elsewhere in the zone. With no elite up, it hunts normal monsters while moving between camps, and switches back when an elite respawns.
- Admin portal: new Gear tab to tune weapon damage, rarity multipliers, stat ranges, roll rules, named weapons and the ultra-rare drop chance live, with a preview of every range.

## 2026-12-12 — v0.12.0: Raid boss Vyrnax, loot v2, off-hand shields
- New raid: Emberwyrm Vyrnax (Lv 45) in the Caldera. Portal in Ashen Crags opens at Lv 30. Three phases, hard enrage at 10 min. Respawns 24 h after a kill. Each kill drops 2–3 raid pieces for your class: orange Lv 35 weapons and shields, Wyrmforged armor, Hoard jewelry; Raid Embers buy set pieces from the Ember-Warden; 1% Cinderdrake mount.
- Companions: hire up to 3 (Guardian, Lightbinder, Ranger, Spellblade) from Captain Varek in Thornwick or Sergeant Kira at the caldera camp.
- Loot v2: weapons now come in White, Green (normal mobs), Green Unique (named dungeon-boss weapons), Blue ultra-rare Lv 25 (drops anywhere, very rare) and Orange raid Lv 35.
- Every stat on gear rolls between its base and the value of gear 5 levels higher; tooltips show the range, e.g. "+21 STR (21–26)", and a Roll % bar. High rolls are rare.
- Fighters and Clerics now have a separate Off-hand slot for shields; two-handed weapons take both hands. Old sword-and-shield weapons are split into a sword plus a shield.
- New weapon and shield models for every rarity, shown on your hero.
- Fixes: quest auto-play drinks potions while travelling; old saves with removed quests no longer stop quest progress; shield tooltips list the right classes.
- Performance: towns and fields draw far fewer objects.

## 2026-12-11 — v0.11.0: Auto-play in dungeons, fixes, faster town, new models beta
- Auto-play inside a dungeon now hunts the whole dungeon room by room and never walks you out (no sell trips there; waits for respawns). If your quest objective is in the dungeon (like the boss), quest mode works it there.
- Fixes: gated portals give one clear message; Go warns before sending you to much higher-level objectives; quest potions that don't fit go to storage; PvP gear sell price; quest auto-play skips grey side quests and finishes the current zone first.
- Phone performance: town and fields draw far fewer objects; Low quality is much lighter and quality changes apply instantly; mirrored signpost text fixed.
- New character models (beta): Settings → "New character models (beta)" swaps in the new modelled heroes (work in progress, off by default, not used on Low).

## 2026-12-11 — v0.10.2: Memory fix
- Fixed graphics memory building up every time you changed zones or swapped gear, which could slow down or crash the game on phones after a long session.

## 2026-12-11 — v0.10.1: Fix for older saves
- Heroes from before the dungeon gates were added are no longer locked out of Mossgrave Barrow, the Forge or the Sepulcher: earlier story steps you skipped past are now counted as done.
- Honor earned before PvP brackets now counts toward your bracket rank.

## 2026-12-11 — v0.10.0: PvP brackets, honor ranks, XP lock, dungeon gates, quest log
- Quest log now has Active / Available / Completed tabs. Available lists every quest you can pick up, by zone, with a Go button; upcoming quests show greyed with their level.
- Warfront PvP brackets (Lv 1–9 / 10–17 / 18–25 / 26–35) with honor ranks Recruit → Warlord and weekly / all-time leaderboards (Menu → Leaderboards).
- Honor Quartermaster in the Warfront camp sells PvP armor and jewelry sets per bracket; jewelry and dungeon sets give 2/4-piece bonuses; bosses can drop rare unique jewels.
- The Chronicler in Thornwick can lock your XP so you can gear up at any level.
- Dungeons have level and story requirements (Barrow Lv 11, Forge Lv 21, Sepulcher Lv 31).

## 2026-12-11 — v0.9.4: Smarter auto-play paths, busier dungeons, story level caps
- Auto-play now plans paths down the middle of corridors, avoids walls and props, unsticks itself, and learns trouble spots.
- Props between the camera and your hero fade out. Collisions now match what you see (crystals, pillars, houses, crates).
- Dungeons: about 1.8× the monsters in packs, normal monsters respawn in 45–60 seconds.
- Story level caps (Lv 10 / 17 / 25 / 35): kill XP drops to 20% until you finish the chapter's story finale. XP now scales with monster level (grey/green monsters give less).
- Target frame level colours; story-cap message with a Go button on the XP bar; leaderboard panel ready for PvP.

## 2026-12-11 — v0.9.3: Map travel, bigger bags, new monsters, one device at a time
- New map: painted zone view with NPC icons, quest markers and monster camps; tap anywhere to walk there. World tab: tap a zone or dungeon to travel.
- Bag has a second page (64 slots). Bulk sell at the blacksmith by rarity, item locks, and upgrade arrows (green = better, grey = better at a higher level).
- New monsters: orcs, pixies and bandits, with new camps and quests.
- More elites in every hunting zone: tougher, enrage at 40% HP, better drops.
- Auto-play sells junk at the nearest merchant when the bag is full, and asks before accepting new quests.
- One device at a time: signing in elsewhere signs out the other device, and the newest save always wins. Heroes show when and where they were last saved.

## 2026-12-11 — v0.9.2: Quest auto-play
- AUTO now runs your questline: turns in and picks up quests, travels between zones, fights only what quests need, restocks potions and sells junk in town.
- Hold AUTO for "Hunt here" mode. A status bar shows what auto-play is doing; tap it to stop.

## 2026-12-11 — v0.9.1: Auto-play and phone layout polish
- Auto-play: tap AUTO (or Z) in a hunting zone and your hero hunts nearby monsters, uses skills and potions, and stops when you move.
- Phone HUD: compact button grid beside the skills, target bar at top-centre, skill/stat point badge, full zone names.
- Nameplates stay small, never clip off the screen edge, and hide when a creature is off screen.

## 2026-12-11 — v0.9.0: Accounts, skill trees, promotions, phone layout
- Class promotions at level 26 through a questline (Gladiator, Paladin, Hawkeye, Wizard); fighters choose sword & shield, greatsword or greataxe.
- Questline and XP rebalanced: about 54 hours to reach level 35, 75 quests.
- Phone layout cleaned up: tidy skill buttons, separate Talk button, compact collapsible quest tracker, messages no longer cover the tracker, map labels no longer cut off, full-screen home-screen app fixed, version number on title screen.
- Your own name tag hidden; overlapping NPC names move or fade; far monster names hidden.
- Slimmer, layered hair for every style; thicker shield.
- Guest heroes carry over when you register an account.
- Hero import accepts codes with extra spaces or line breaks.
- Real accounts: register, log in, password reset.
- Admin portal for the owner: players, support tools, drop and combat tracking, bug reports.
- Stat points and skill points on level-up, expanded skill trees for every class.
- Stats reworked: Strength (physical damage), Endurance (HP and defense), Dexterity (aim and evasion), Spirit (MP and crit), Intelligence (magic damage).
- Aggro by level range and distance; monsters give up the chase once you get far enough from where they spotted you.
- Easier target switching on PC and phones; auto-attack on/off setting; auto-walk to quest objectives.
- Gear stats tuned per class.

## 2026-12-10 — Unique set armor, promotions art, richer hunting grounds
- Every blue set now has its own design (12 in total): e.g. Ironbark's bark-and-moss plate, Cinderguard's glowing forge plate, Vigil of Dawn's sunburst, Windrunner's wind ribbons, Pyreweaver's flame collar, Glacial Archon's ice crown.
- Promotion outfits ready for Gladiator/Knight, Paladin/Holyknight, Hawkeye/Sharpshooter, Wizard/Dark Wizard (unlocked by the promotion quests in the next update).
- Fighter weapon styles: sword & shield, two-handed greatsword, two-handed greataxe (selectable in the next update).
- Hunting zones got landmarks around each monster area: Greenmoor farmstead with windmill, turtle pond, toadstool ring, Old Tusk's lair; Duskwood bandit camp, ruined shrine, wolf den; Ashen gnoll war camp, golem quarry, whelp nests; Frostveil troll cave, frozen ruins, spider crevasse.
- Signposts at crossroads, cliffs framing the zones, puddles, butterflies, birds, bats and ice glints.
- Dungeon rooms themed: candle-lit crypts with sarcophagi, forge halls with cranes and molten crucibles, a frozen throne room.

## 2026-12-10 — Hero transfer
- Added "Transfer heroes" (export/import code) on the hero screens and in the menu, to move heroes between devices or from the claude.ai preview to the live site.
  - Cloud saves now debounce per hero, so importing several heroes saves all of them.

## 2026-12-10 — Live on GitHub Pages + Supabase
- The game is live at https://evenrg94.github.io/embervale-online/ with automatic cloud saves (Supabase, anonymous sign-in).
- Gear now looks different at every level: hide → studded leather → chainmail/scale → plate → ornate blue sets, styled per piece.
- Smoother, sculpted characters (no more blocky boxes) and a realistic walk/run cycle with knees, rolling feet, hip sway and arm swing.

## 2026-12-10 — Living world
- Mounts: Emberhorse (Lv 5), Fluffbird (Lv 15), Frostwolf (Lv 25), each with 3 armor tiers. Press R or tap the mount button.
- Day/night cycle (one day = 24 real minutes) with sunsets, stars, moon and lit windows at night.
- Weather: rain, snowstorms and ash fall.
- Animated water: town pond, fountain and a stream with a bridge in Greenmoor.
- Every monster has its own idle, attack, hit and death animations; bosses wind up big attacks.
- NPC dialogs with portraits, parchment quest cards, painted loading screen, styled damage numbers and level-up banner.

## 2026-12-10 — Art overhaul
- New anime-style heroes with faces, expressions, 7 hairstyles, gender and appearance options in character creation.
- All monsters and bosses remodeled; monster rendering made ~10× cheaper for phones.
- New landscapes: timber-frame village, lush meadows, lava fields, frozen lake, twilight forest, brick dungeons.
- Painted item and skill icons, gilded HUD, character paperdoll, model gallery page.

## 2026-12-09 — First playable version
- 4 classes, 5 stats, white/green/blue gear with sets, enhancing +1 to +10, level cap 35.
- Thornwick Village, 4 hunting zones, the Warfront PvP zone and 3 dungeons with bosses that respawn every 15–20 minutes.
- Main story and side quests, healer, blacksmith, jeweler, storage, wayfinder.
