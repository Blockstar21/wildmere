// Wildmere — game data: types, moves, creatures, trainers, story text.
// Everything here is original to Wildmere.

export const TYPES = ['Wild','Ember','Tide','Leaf','Volt','Stone','Gale','Frost','Shade'];
export const TYPE_COLORS = {
  Wild:'#b9a98a', Ember:'#ff7a3d', Tide:'#3d9bff', Leaf:'#4fc45a', Volt:'#ffd23f',
  Stone:'#a58b62', Gale:'#8fd3e8', Frost:'#a9e6ff', Shade:'#8a6ad6'
};
// attacker -> defender -> multiplier (missing = 1)
const CHART = {
  Wild:{Stone:.5, Shade:.5},
  Ember:{Leaf:2, Frost:2, Tide:.5, Stone:.5, Ember:.5},
  Tide:{Ember:2, Stone:2, Leaf:.5, Tide:.5},
  Leaf:{Tide:2, Stone:2, Ember:.5, Gale:.5, Leaf:.5},
  Volt:{Tide:2, Gale:2, Stone:.5, Leaf:.5, Volt:.5},
  Stone:{Ember:2, Gale:2, Volt:2, Leaf:.5, Stone:.5},
  Gale:{Leaf:2, Volt:.5, Stone:.5},
  Frost:{Leaf:2, Gale:2, Ember:.5, Tide:.5, Frost:.5},
  Shade:{Shade:2, Wild:2, Stone:.5},
};
export function typeMult(atkType, defTypes){
  let m = 1;
  for (const d of defTypes) m *= (CHART[atkType] && CHART[atkType][d] != null) ? CHART[atkType][d] : 1;
  return m;
}

// fx: visual effect key used by battle staging
export const MOVES = {
  nip:        {name:'Nip',          type:'Wild',  pow:35, acc:100, fx:'hit'},
  tumble:     {name:'Tumble',       type:'Wild',  pow:45, acc:95,  fx:'hit'},
  bump:       {name:'Bump',         type:'Wild',  pow:40, acc:100, fx:'hit'},
  tongue:     {name:'Tongue Snap',  type:'Wild',  pow:40, acc:100, fx:'hit'},
  fluffup:    {name:'Fluff Up',     type:'Wild',  pow:0,  acc:100, fx:'buff', self:{def:1}},
  growl:      {name:'Low Rumble',   type:'Wild',  pow:0,  acc:100, fx:'debuff', foe:{atk:-1}},
  sparkflick: {name:'Spark Flick',  type:'Ember', pow:40, acc:100, fx:'ember', status:['burn', .1]},
  hotdash:    {name:'Hot Dash',     type:'Ember', pow:55, acc:95,  fx:'ember', contact:true, status:['burn', .2]},
  cinder:     {name:'Cinder Swirl', type:'Ember', pow:70, acc:90,  fx:'ember', status:['burn', .3]},
  splashjet:  {name:'Splash Jet',   type:'Tide',  pow:40, acc:100, fx:'water'},
  bubble:     {name:'Bubble Burst', type:'Tide',  pow:55, acc:95,  fx:'water'},
  riptide:    {name:'Rip Tide',     type:'Tide',  pow:70, acc:90,  fx:'water'},
  leafflick:  {name:'Leaf Flick',   type:'Leaf',  pow:40, acc:100, fx:'leaf'},
  thornwhip:  {name:'Thorn Whip',   type:'Leaf',  pow:55, acc:95,  fx:'leaf', status:['sap', .2]},
  bloom:      {name:'Bloom Burst',  type:'Leaf',  pow:70, acc:90,  fx:'leaf', status:['sap', .15]},
  sapdrain:   {name:'Sap Drain',    type:'Leaf',  pow:45, acc:100, fx:'leaf', drain:.5},
  zap:        {name:'Zap',          type:'Volt',  pow:40, acc:100, fx:'volt', status:['shock', .2]},
  arclash:    {name:'Arc Lash',     type:'Volt',  pow:60, acc:95,  fx:'volt', status:['shock', .3]},
  staticfield:{name:'Static Field', type:'Volt',  pow:0,  acc:95,  fx:'debuff', foe:{spd:-1}},
  pebble:     {name:'Pebble Toss',  type:'Stone', pow:40, acc:100, fx:'rock'},
  rockslam:   {name:'Rock Slam',    type:'Stone', pow:65, acc:90,  fx:'rock', contact:true},
  shellguard: {name:'Shell Guard',  type:'Stone', pow:0,  acc:100, fx:'buff', self:{def:1}},
  peck:       {name:'Peck',         type:'Gale',  pow:35, acc:100, fx:'wind', contact:true},
  gust:       {name:'Gust',         type:'Gale',  pow:45, acc:100, fx:'wind'},
  wingslice:  {name:'Wing Slice',   type:'Gale',  pow:60, acc:95,  fx:'wind', contact:true},
  dustflutter:{name:'Dust Flutter', type:'Gale',  pow:0,  acc:95,  fx:'debuff', foe:{atk:-1}},
  frostnip:   {name:'Frost Nip',    type:'Frost', pow:40, acc:100, fx:'frost', status:['chill', .15]},
  hailpuff:   {name:'Hail Puff',    type:'Frost', pow:55, acc:95,  fx:'frost', status:['chill', .25]},
  spook:      {name:'Spook',        type:'Shade', pow:40, acc:100, fx:'shade', status:['drowse', .1]},
  gloom:      {name:'Gloom',        type:'Shade', pow:0,  acc:95,  fx:'debuff', foe:{atk:-1}},
  nightveil:  {name:'Night Veil',   type:'Shade', pow:60, acc:95,  fx:'shade', status:['drowse', .2]},
};

// shape: model builder key. base: [hp, atk, def, spd]. learn: [level, move]
export const SPECIES = {
  emberkit:  {name:'Emberkit',  types:['Ember'], shape:'fox',    base:[44,52,40,60], catch:45, xp:62, cry:[620,1.6], grows:[16,'pyrevix'],
              col:{a:'#ff8a3d', b:'#fff1dc', c:'#ffd24a'}, learn:[[1,'nip'],[1,'sparkflick'],[6,'growl'],[9,'hotdash'],[15,'cinder']],
              note:'A kit whose tail-tip burns warmer the happier it gets.'},
  pyrevix:   {name:'Pyrevix',   types:['Ember'], shape:'fox',    base:[60,70,52,80], catch:45, xp:150, cry:[520,1.4], size:1.3, grownFrom:'emberkit',
              col:{a:'#ff6a22', b:'#fff1dc', c:'#ffe36a'}, learn:[[1,'nip'],[1,'sparkflick'],[6,'growl'],[9,'hotdash'],[15,'cinder'],[16,'tumble'],[24,'rockslam']],
              note:'Its tail flame leaves warm sparks hanging in the air behind it.'},
  driblet:   {name:'Driblet',   types:['Tide'],  shape:'otter',  base:[50,48,48,50], catch:45, xp:62, cry:[480,1.3], grows:[16,'torrentail'],
              col:{a:'#3f9be8', b:'#e7f6ff', c:'#2a5fa8'}, learn:[[1,'nip'],[1,'splashjet'],[6,'growl'],[9,'bubble'],[15,'riptide']],
              note:'Slides along riverbanks on its belly, humming bubbles.'},
  torrentail:{name:'Torrentail',types:['Tide'],  shape:'otter',  base:[68,64,64,66], catch:45, xp:150, cry:[400,1.1], size:1.3, grownFrom:'driblet',
              col:{a:'#2a7fd8', b:'#e7f6ff', c:'#1a4a98'}, learn:[[1,'nip'],[1,'splashjet'],[6,'growl'],[9,'bubble'],[15,'riptide'],[16,'tumble'],[24,'frostnip']],
              note:'Rides river currents with its broad tail like a rudder.'},
  sproutle:  {name:'Sproutle',  types:['Leaf'],  shape:'fawn',   base:[48,49,52,48], catch:45, xp:62, cry:[700,1.1], grows:[16,'bramblehart'],
              col:{a:'#9a7a4f', b:'#f3e6cf', c:'#5bcf5f'}, learn:[[1,'nip'],[1,'leafflick'],[6,'fluffup'],[9,'thornwhip'],[15,'bloom']],
              note:'The leaves on its head turn toward warm sunlight.'},
  bramblehart:{name:'Bramblehart',types:['Leaf'],shape:'fawn',   base:[66,64,70,62], catch:45, xp:150, cry:[600,1], size:1.3, grownFrom:'sproutle',
              col:{a:'#8a6a3f', b:'#f3e6cf', c:'#3fbf4f'}, learn:[[1,'nip'],[1,'leafflick'],[6,'fluffup'],[9,'thornwhip'],[15,'bloom'],[16,'sapdrain'],[24,'rockslam']],
              note:'Flowers open along its back wherever it stands in the sun.'},
  fluffin:   {name:'Fluffin',   types:['Wild'],  shape:'bunny',  base:[40,42,36,56], catch:200, xp:38, cry:[880,1.8], grows:[12,'cloudhop'],
              col:{a:'#f4ede3', b:'#ffc9d6', c:'#c9a98a'}, learn:[[1,'nip'],[3,'fluffup'],[6,'tumble']],
              note:'Bounces through tall grass in little groups.'},
  cloudhop:  {name:'Cloudhop',  types:['Wild'],  shape:'bunny',  base:[58,56,50,74], catch:90, xp:110, cry:[760,1.6], size:1.3, grownFrom:'fluffin',
              col:{a:'#ffffff', b:'#bfe0ff', c:'#a8c8e8'}, learn:[[1,'nip'],[3,'fluffup'],[6,'tumble'],[12,'bump'],[18,'gust']],
              note:'Leaps so high that it seems to float down like a cloud.'},
  chirplet:  {name:'Chirplet',  types:['Gale'],  shape:'bird',   base:[38,45,36,62], catch:190, xp:40, cry:[1200,2.4], grows:[14,'gustwing'],
              col:{a:'#7fc6ff', b:'#fff7e0', c:'#ffb13d'}, learn:[[1,'peck'],[5,'gust'],[11,'wingslice']],
              note:'Sings at dawn from fence posts along every trail.'},
  gustwing:  {name:'Gustwing',  types:['Gale'],  shape:'bird',   base:[56,64,50,84], catch:90, xp:115, cry:[1000,2.1], size:1.3, grownFrom:'chirplet',
              col:{a:'#4fa8f0', b:'#fff7e0', c:'#ff9a2d'}, learn:[[1,'peck'],[5,'gust'],[11,'wingslice'],[14,'dustflutter'],[20,'tumble']],
              note:'Its call carries across a whole valley on the morning wind.'},
  mossnail:  {name:'Mossnail',  types:['Leaf'],  shape:'snail',  base:[46,38,58,22], catch:180, xp:42, cry:[320,.8], grows:[18,'grovesnail'],
              col:{a:'#c9b58a', b:'#6fae4c', c:'#8a5b3a'}, learn:[[1,'leafflick'],[4,'shellguard'],[9,'sapdrain']],
              note:'Grows a little garden on its shell over the years.'},
  grovesnail:{name:'Grovesnail',types:['Leaf'],  shape:'snail',  base:[64,52,80,30], catch:90, xp:120, cry:[260,.7], size:1.3, grownFrom:'mossnail',
              col:{a:'#d8c08a', b:'#4f9a3c', c:'#6a4a2a'}, learn:[[1,'leafflick'],[4,'shellguard'],[9,'sapdrain'],[18,'bloom'],[24,'pebble']],
              note:'A tiny grove of saplings has taken root on its shell.'},
  pebbuck:   {name:'Pebbuck',   types:['Stone'], shape:'turtle', base:[50,55,65,25], catch:150, xp:55, cry:[260,.9],
              col:{a:'#8d8a84', b:'#c9b48d', c:'#5f6f74'}, learn:[[1,'bump'],[3,'shellguard'],[6,'pebble'],[12,'rockslam']],
              note:'Naps on warm boulders and is often mistaken for one.'},
  voltmote:  {name:'Voltmote',  types:['Volt'],  shape:'jelly',  base:[40,50,38,66], catch:150, xp:52, cry:[1500,3.1],
              col:{a:'#ffe36b', b:'#fff9d6', c:'#7a5cff'}, learn:[[1,'zap'],[5,'staticfield'],[11,'arclash']],
              note:'Floats in lazy circles and crackles before storms.'},
  puddlop:   {name:'Puddlop',   types:['Tide'],  shape:'frog',   base:[48,46,44,50], catch:170, xp:46, cry:[380,2.0],
              col:{a:'#47c4a8', b:'#e9fff4', c:'#2b7d6e'}, learn:[[1,'tongue'],[4,'splashjet'],[10,'bubble']],
              note:'Its throat sac glows faintly when it croaks.'},
  shadewisp: {name:'Shadewisp', types:['Shade'], shape:'wisp',   base:[40,58,40,60], catch:90, xp:66, cry:[220,3.5],
              col:{a:'#6b4fc9', b:'#d9ccff', c:'#ff7ad9'}, learn:[[1,'spook'],[5,'gloom'],[12,'nightveil']],
              note:'Drifts through dark woods carrying a tiny cold light.'},
  gloamkit:  {name:'Gloamkit',  types:['Shade'], shape:'fox',    base:[46,56,42,66], catch:70, xp:72, cry:[380,2.2],
              col:{a:'#3a2f5a', b:'#cbbcf2', c:'#7affe0', flame:'#7affe0', flameE:'#2ad8c0', flameCore:'#e8fff8'}, learn:[[1,'nip'],[1,'spook'],[5,'growl'],[9,'gloom'],[14,'nightveil']],
              note:'Only comes out after dark. Its tail tip glows to light the way home.'},
  glimfly:   {name:'Glimfly',   types:['Volt'],  shape:'moth',   base:[42,44,40,58], catch:160, xp:48, cry:[1700,2.8],
              col:{a:'#d9c7ff', b:'#fff2a8', c:'#6d5a9e'}, learn:[[1,'zap'],[4,'dustflutter'],[9,'gust']],
              note:'Its wing-dust glitters gold under lantern light.'},
  frostling: {name:'Frostling', types:['Frost'], shape:'ferret', base:[44,50,42,62], catch:120, xp:58, cry:[1100,1.5],
              col:{a:'#f5fbff', b:'#bfe6ff', c:'#6aa8d8'}, learn:[[1,'nip'],[1,'frostnip'],[10,'hailpuff']],
              note:'Burrows in snowdrifts, leaving trails of sparkling frost.'},
  granitusk: {name:'Granitusk', types:['Stone'], shape:'boar',   base:[62,66,70,34], catch:60, xp:80, cry:[180,1.0],
              col:{a:'#7a746b', b:'#d8c9a8', c:'#4b4a52'}, learn:[[1,'bump'],[1,'pebble'],[8,'growl'],[10,'rockslam']],
              note:'Polishes its stone tusks on cliff faces every morning.'},
};
export const STARTERS = ['emberkit','driblet','sproutle'];

// encounter tables per grass zone: [species, minLvl, maxLvl, weight]
export const ZONES = {
  trail1:  {name:'Mossy Trail', table:[['fluffin',2,4,40],['chirplet',2,4,35,'day'],['mossnail',3,4,20],['voltmote',3,4,5],['glimfly',3,5,22,'night'],['gloamkit',3,5,12,'night']]},
  trail2:  {name:'Mossy Trail', table:[['fluffin',3,5,25],['chirplet',3,5,25,'day'],['pebbuck',4,6,25],['voltmote',4,5,15],['mossnail',4,5,10],['gloamkit',4,6,15,'night'],['shadewisp',4,6,10,'night']]},
  glassmere:{name:'Glassmere Shore', table:[['puddlop',3,6,45],['chirplet',3,5,20,'day'],['driblet',4,6,8],['glimfly',4,6,27],['puddlop',4,7,20,'night']]},
  duskwood:{name:'Duskwood', table:[['mossnail',4,6,30],['glimfly',4,7,30],['shadewisp',5,7,20],['sproutle',5,6,6],['fluffin',4,6,14,'day'],['shadewisp',6,8,20,'night'],['gloamkit',6,8,14,'night']]},
  rimecrest:{name:'Rimecrest Slope', table:[['frostling',6,9,40],['pebbuck',6,8,30],['granitusk',7,9,10],['emberkit',6,7,6],['chirplet',6,8,14,'day'],['gloamkit',7,9,10,'night']]},
};

export const ITEMS = {
  pod:   {name:'Lumen Pod', price:150, desc:'Throw at a weakened wild Wildkin to befriend it.'},
  salve: {name:'Salve',     price:120, desc:'Restores 25 HP to one Wildkin.'},
  tonic: {name:'Tonic',     price:300, desc:'Restores 60 HP to one Wildkin.'},
  glowpod:{name:'Glow Pod', price:400, crest:1, desc:'A brighter pod that befriends wild Wildkin far more easily.'},
  sprig: {name:'Revive Sprig', price:550, crest:1, desc:'Wakes a fainted Wildkin with half its HP.'},
};

// Trainers. team: [species, level]. reward: coins
export const TRAINERS = {
  lyle:  {name:'Camper Lyle', look:'camper', team:[['fluffin',4],['chirplet',4]], reward:120,
          intro:['Hey! You just got your first partner?','Then let us see how it moves!'],
          lose:'Wow, you two already move like a team.'},
  ivy:   {name:'Picnicker Ivy', look:'picnic', team:[['mossnail',5]], reward:110,
          intro:['My Mossnail and I were having lunch.','A battle sounds like dessert!'],
          lose:'Okay, okay. You earned the last sandwich.'},
  dorran:{name:'Hiker Dorran', look:'hiker', team:[['pebbuck',6],['pebbuck',7]], reward:180,
          intro:['These hills are full of stone Wildkin.','Mine are the toughest of them all!'],
          lose:'Hah! You cracked my rock-solid plan.'},
  tavi:  {name:'Rival Tavi', look:'rival', team:'rival', reward:240,
          intro:['There you are! I picked my partner right after you.','Let us find out whose pick was smarter!'],
          lose:'Ugh! Fine, you win this one. I will be stronger at the next town!'},
  grunt1:{name:'Hush Agent', look:'grunt', team:[['shadewisp',7],['glimfly',6]], reward:200,
          intro:['The Hush is quietly bottling the springs of Wildmere.','Nobody was supposed to see me here. Now you have to forget it!'],
          lose:'Tch. The Hush will remember your face, kid.'},
  pell:  {name:'Angler Pell', look:'camper', team:[['puddlop',10],['driblet',11]], reward:260,
          intro:['Shh, the fish are biting!','Oh, a ranger. Fine, a quick battle while I wait.'],
          lose:'Reeled in by a rookie! Warden Maren waits on the dock.'},
  maren: {name:'Warden Maren', look:'maren', team:[['puddlop',13],['glimfly',13],['torrentail',15]], reward:900, leader:true, needCrest:1, crest:'ripple',
          intro:['The lake is calm today, ranger. Let us see if your bond is calm too.','I guard the Ripple Crest of Glassmere.','Show me how your team flows!'],
          lose:'You moved like water around stone. The Ripple Crest is yours.'},
  bram:  {name:'Warden Bram', look:'warden', team:[['pebbuck',9],['granitusk',11]], reward:600, leader:true,
          intro:['Welcome to the Stone Circle, young ranger.','Each Warden guards one of the eight Crests of Wildmere.','Mine is the Cobble Crest. Earn it if your bond is solid!'],
          lose:'Your bond held firm like bedrock. The Cobble Crest is yours.'},
};

export const STORY = {
  intro: [
    'Welcome to Wildmere, a land of tall grass, old springs and the wild beings we call Wildkin.',
    'People here who travel with Wildkin are called rangers.',
    'Every ranger dreams of earning the eight Crests from the Wardens,',
    'and standing before the Summit Council at Highmere Peak.',
    'Your journey starts in the quiet town of Fernhollow.',
  ],
  hazelGreet: [
    'Ah, there you are! I am Dr. Hazel Rook, and this is my field lab.',
    'Something odd is happening across Wildmere. Some of the old springs are going quiet.',
    'I need a sharp young ranger to travel, battle the Wardens and keep your eyes open.',
    'Pick one of these three partners. Each one hatched right here in Fernhollow.',
  ],
  hazelAfter: [
    'Wonderful choice! Take these Lumen Pods and Salves too.',
    'Walk through tall grass and wild Wildkin will jump out. Weaken one, then throw a pod.',
    'Rest at any Rest Spring to heal your team.',
    'Head north along the Mossy Trail to Cobblereach. Warden Bram waits at the Stone Circle.',
  ],
  tooEarly: ['Dr. Hazel is waiting for you in the field lab!', 'Tall grass is not safe without a partner.'],
  afterCrest2: [
    'Two Crests already! Maren is one of the toughest Wardens in the east.',
    'The Hush were seen carrying bottles up toward Rimecrest. Stay sharp out there.',
  ],
  afterCrest: [
    'The Cobble Crest! That is your first of eight.',
    'I hear a group calling itself the Hush has been seen near the Duskwood springs.',
    'More Wardens wait beyond the mountains. Your journey has only begun!',
  ],
};

// battle conditions: last until the battle ends
export const STATUS = {
  burn:   { name: 'Burned',  color: '#ff7a3d', msg: 'was burned!' },
  shock:  { name: 'Static',  color: '#e0b800', msg: 'is crackling with static!' },
  chill:  { name: 'Chilled', color: '#6ac0ee', msg: 'is chilled to the bone!' },
  sap:    { name: 'Sapped',  color: '#4fae4f', msg: 'is being sapped by thorns!' },
  drowse: { name: 'Drowsy',  color: '#8a6ad6', msg: 'fell into a drowsy sleep!' },
};
