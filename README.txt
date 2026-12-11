Embervale Online - Chapter I: The Ember Wakes
A 3D fantasy MMORPG that runs in the browser, on desktop or phone.

Play: https://evenrg94.github.io/embervale-online/
Model gallery: https://evenrg94.github.io/embervale-online/gallery.html

Files:
  index.html             page, HUD and styles
  js/game.js             engine: movement, combat, AI, bosses, loot, quests, saving
  js/ui.js               HUD, menus, NPC shops, enhancing, storage, title screen
  js/data.js             ALL the tunable content: classes, skills, gear, sets, monsters,
                         zones, NPCs, quests, XP curve. Edit this to add or rebalance things.
  js/items.js            item generation and stat math
  js/models.js           the 3D characters and monsters (built from shapes, no art files)
  js/world.js            terrain, town, camps, dungeons, portals
  js/net.js              Supabase cloud saves (off until you add your keys)
  supabase/schema.sql    database table for cloud saves
  manifest.webmanifest, sw.js, icon-*.png   home-screen app + offline support

Host it free on GitHub Pages:
  1. github.com -> New repository -> name it embervale-online -> Public -> Create.
  2. Click "uploading an existing file", drag ALL the files and folders in, Commit.
     (Keep the js/ and supabase/ folders as folders.)
  3. Settings -> Pages -> Source: "Deploy from a branch" -> Branch: main, folder: / (root) -> Save.
  4. Wait about a minute. Your game is at https://YOUR-USERNAME.github.io/embervale-online/

Install on iPhone: open the link in Safari -> Share -> Add to Home Screen.
Note: it needs to be served from a web address (GitHub Pages is fine). Double-clicking
index.html on your computer won't work, because browsers block modules from local files.

Turning on Supabase (cloud saves):
  1. Create a project at supabase.com.
  2. SQL Editor -> paste supabase/schema.sql -> Run.
  3. Authentication -> Sign In / Providers -> turn on "Anonymous sign-ins".
  4. Project Settings -> API: copy the Project URL and the publishable (anon) key into
     the top of js/net.js (SUPABASE_URL and SUPABASE_KEY). Commit.
  Heroes are then backed up online automatically. Live multiplayer (seeing other players,
  chat, real PvP) is the next step and plugs into js/net.js.

What's in Chapter I:
  - 4 classes: Fighter, Cleric, Archer, Mage. Each has 4 skills (unlocked at levels 1/5/12/20)
    plus a 5th set skill.
  - Stats: Strength, Endurance, Dexterity, Intelligence, Spirit.
  - Gear: Normal (white), Fine (green, random stats) and Set (blue). Each class has 3 blue
    armor sets (top, pants, boots) from the dungeons. Wearing 2 pieces gives a buff; all 3
    unlock the class set skill (rank goes up with set tier).
  - Class headgear (helm, coif, hood, hat), plus necklace, earring and 2 rings with bonus buffs.
  - Blacksmith enhancing +1 to +10 with Forge Shards. Failing at +7 and up drops one level.
  - Level cap 35, slow XP curve. Monsters far below your level give almost nothing.
  - Thornwick Village (safe), 4 hunting zones, the Warfront PvP zone (rival adventurers
    for now), and 3 dungeons whose bosses respawn every 15-20 minutes.
  - 9-part main story plus side quests and repeatable bounties.
  - NPCs: Elder (story), Guard Captain, Healer (potions, free heal), Blacksmith (buy/sell/
    enhance), Jeweler, Storage Keeper (48-slot vault), Wayfinder (fast travel), camp
    quest-givers in each zone, and the Warfront Marshal (Honor shop).

Saves are kept on the device (and online once Supabase is on). Type __G in the browser
console while playing to poke at the game state.
