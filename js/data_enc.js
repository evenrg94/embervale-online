// Embervale Online — Lv60 expansion: escort / defend / survival quests (objective types run by game.js QUEST ENCOUNTERS).
// Installed by data.js after Chapters 5-7. Givers are the camp NPCs of each zone.
const W = (...g) => g; // one wave = list of [monster, level, count] groups
export function installEnc(D) {
  const R = (lv, w, gold, more) => ({ xp: D.qx(lv, w), gold, ...more });
  const Q = {
    // ----- Chapter 5 -----
    sb10: { name: 'The Salt Caravan', giver: 'corin', lvl: 38, obj: [{ t: 'escort', zone: 'stormbreak', from: [-100, 10], path: [[-60, 0], [-20, -20]], to: [10, -40], who: 'Saltmonger Pell', label: 'the Lighthouse Watch',
      ambush: [{ at: 0.3, g: [['tidekin', 37, 3]] }, { at: 0.72, g: [['wrecker', 39, 2], ['tidekin', 38, 2]] }], look: { robe: 0x2a6a7a, hood: true } }],
      text: 'Pell carries the camp\'s salt to the lighthouse every week, and every week the tidekin try to take it. Walk with her. Keep her alive.', done: 'Salt, delivered. Pell says she owes you a drink. She never pays.', reward: R(38, 0.5, 2700, { item: { slot: 'boots', rarity: 'green' } }) },
    sb11: { name: 'Stand at the Seer Circle', giver: 'corin', lvl: 39, pre: 'c5_4', obj: [{ t: 'survive', zone: 'stormbreak', x: 30, z: -95, r: 12, label: 'the Seer Circle',
      waves: [W(['tidekin_seer', 38, 3]), W(['tidekin', 38, 4]), W(['tidekin_seer', 39, 3], ['tidekin', 39, 2])] }],
      text: 'The seers are trying to call the storm back. Stand inside their circle and break every chant they start.', done: 'The stones went quiet. You held the circle alone.', reward: R(39, 0.55, 2900) },
    tw11: { name: 'The Lantern-Ward', giver: 'nalu', lvl: 42, obj: [{ t: 'defend', zone: 'thornwild', x: -85, z: 45, r: 12, label: 'the Lantern-Ward',
      waves: [W(['vinestalker', 41, 4]), W(['jadepanther', 42, 3], ['vinestalker', 42, 2]), W(['maskcultist', 43, 3], ['thornape', 43, 1])] }],
      text: 'Our lantern-ward keeps the jungle off the camp at night. Something is coming to put it out. Guard it until dawn.', done: 'The ward still burns. So does the camp, in the good way.', reward: R(42, 0.55, 3200, { item: { slot: 'helmet', rarity: 'green' } }) },
    // ----- Chapter 6 -----
    gw12: { name: 'Water for the Wells', giver: 'qadira', lvl: 48, obj: [{ t: 'escort', zone: 'glasswind', from: [-100, 5], path: [[-60, -10]], to: [-20, 20], who: 'Well-keeper Amsa', label: 'the Dry Wells',
      ambush: [{ at: 0.4, g: [['sandnomad', 47, 3]] }, { at: 0.78, g: [['glassscorp', 48, 3]] }], look: { robe: 0xd8b878, hood: true } }],
      text: 'Amsa can wake the old wells, but the nomads want that water for themselves. Get her there.', done: 'Water in the Wastes. The nomads will have to ask now.', reward: R(48, 0.5, 4600, { item: { slot: 'gloves', rarity: 'green' } }) },
    sh13: { name: 'The Star-Lens', giver: 'orsolya', lvl: 53, obj: [{ t: 'defend', zone: 'starfall', x: -90, z: -10, r: 12, label: 'the Star-Lens',
      waves: [W(['starmoth', 52, 4]), W(['comethound', 53, 3]), W(['shardling', 53, 3], ['starsworn', 54, 1])] }],
      text: 'My star-lens is calibrating. It takes an hour, and the hounds can smell the light. Keep them off it.', done: 'Calibrated! Now I can see what Veylith was looking at.', reward: R(53, 0.55, 5600, { item: { slot: 'earring', rarity: 'green' } }) },
    sh14: { name: 'Meteor Night', giver: 'orsolya', lvl: 54, obj: [{ t: 'survive', zone: 'starfall', x: 30, z: 40, r: 13, label: 'the Impact Field',
      waves: [W(['comethound', 53, 4]), W(['meteorgolem', 54, 2]), W(['comethound', 54, 3], ['starsworn', 54, 2])] }],
      text: 'Tonight the sky falls on the impact field, and everything that hunts stars comes with it. Stand there and prove the highlands can be held.', done: 'You stood under a falling sky. The Sunguard will sing about it.', reward: R(54, 0.6, 5900) },
    // ----- Chapter 7 -----
    vr23: { name: 'Through the Rift', giver: 'kesh', lvl: 57, obj: [{ t: 'escort', zone: 'voidscar', from: [-100, 5], path: [[-70, -20], [-40, -30]], to: [-10, -50], who: 'Riftscout Ilen', label: 'the Ashen Ledge',
      ambush: [{ at: 0.3, g: [['voidwisp', 56, 3]] }, { at: 0.6, g: [['ashhound', 57, 3]] }, { at: 0.85, g: [['voidcrawler', 57, 2], ['unmadethrall', 58, 1]] }], look: { robe: 0x3a2a4a, hood: true, trim: 0xb84aff } }],
      text: 'Ilen mapped a path through the rift, but only she can read it. Keep her breathing until she reaches the ledge.', done: 'Ilen made it. Her map is the first one of the Rift that isn\'t on fire.', reward: R(57, 0.5, 8200, { item: { slot: 'pants', rarity: 'green' } }) },
    vr24: { name: 'The Last Lantern', giver: 'kesh', lvl: 57, obj: [{ t: 'defend', zone: 'voidscar', x: -95, z: 25, r: 12, label: 'the Last Lantern',
      waves: [W(['voidwisp', 56, 4]), W(['ashhound', 57, 4]), W(['unmadethrall', 58, 2], ['voidcrawler', 57, 2]), W(['riftgolem', 58, 1], ['voidwisp', 58, 3])] }],
      text: 'This lantern holds a spark of the Sun-Crystal. While it burns, the void can\'t swallow the camp. The void knows that.', done: 'Still burning. I didn\'t think it would be.', reward: R(57, 0.6, 8600, { item: { slot: 'necklace', rarity: 'green' } }) },
    vr25: { name: 'The Unmaking', giver: 'kesh', lvl: 58, obj: [{ t: 'survive', zone: 'voidscar', x: 0, z: 40, r: 14, label: 'the Unmaking Field',
      waves: [W(['voidcrawler', 57, 4]), W(['ashcantor', 57, 3], ['voidwisp', 57, 2]), W(['unmadethrall', 58, 3]), W(['riftravager', 59, 2], ['voidwisp', 58, 3])] }],
      text: 'Where the rift is thinnest, the void tests anything that stands still. Stand still. Let it fail.', done: 'Four waves, and you\'re still you. Malzor should be afraid.', reward: R(58, 0.65, 9200) },
  };
  for (const [id, q] of Object.entries(Q)) if (!D.QUESTS[id]) D.QUESTS[id] = q;
}
