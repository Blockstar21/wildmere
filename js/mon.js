// Wildmere — creature stats, levels and moves (pure logic, no rendering).
import { SPECIES, MOVES, typeMult } from './data.js';

let uidN = Date.now() % 100000;
export const xpForLevel = (l) => Math.floor(Math.pow(l, 3) * .8);
export function stats(mon) {
  const b = SPECIES[mon.sp].base, l = mon.lvl;
  return {
    maxhp: Math.floor(b[0] * 2 * l / 100) + l + 10,
    atk: Math.floor(b[1] * 2 * l / 100) + 5,
    def: Math.floor(b[2] * 2 * l / 100) + 5,
    spd: Math.floor(b[3] * 2 * l / 100) + 5,
  };
}
export function movesFor(sp, lvl) {
  const learned = SPECIES[sp].learn.filter(([l]) => l <= lvl).map(([, m]) => m);
  return [...new Set(learned)].slice(-4);
}
export function makeMon(sp, lvl) {
  const m = { sp, lvl, xp: xpForLevel(lvl), moves: movesFor(sp, lvl), uid: 'm' + (uidN++) + Math.floor(Math.random() * 1000) };
  m.hp = stats(m).maxhp; return m;
}
export function nameOf(m) { return m.nick || SPECIES[m.sp].name; }
export function healAll(team) { team.forEach(m => { m.hp = stats(m).maxhp; }); }
export const stageMult = (s) => s >= 0 ? (2 + s) / 2 : 2 / (2 - s);

// returns {dmg, mult, crit, miss}
export function calcDamage(att, def, moveId, aStages, dStages, rnd = Math.random) {
  const mv = MOVES[moveId];
  if (rnd() * 100 >= mv.acc) return { miss: true, dmg: 0, mult: 1 };
  if (!mv.pow) return { dmg: 0, mult: 1 };
  const a = stats(att), d = stats(def);
  const A = a.atk * stageMult(aStages.atk || 0), D = d.def * stageMult(dStages.def || 0);
  const mult = typeMult(mv.type, SPECIES[def.sp].types);
  const stab = SPECIES[att.sp].types.includes(mv.type) ? 1.5 : 1;
  const crit = rnd() < 1 / 16;
  let dmg = ((2 * att.lvl / 5 + 2) * mv.pow * A / D) / 50 + 2;
  dmg *= stab * mult * (crit ? 1.5 : 1) * (.85 + rnd() * .15);
  dmg = mult === 0 ? 0 : Math.max(1, Math.floor(dmg));
  return { dmg, mult, crit };
}
// level-up: returns list of events [{type:'level', lvl}, {type:'learn', move}]
export function gainXp(mon, amount) {
  const ev = []; mon.xp += amount;
  while (mon.lvl < 60 && mon.xp >= xpForLevel(mon.lvl + 1)) {
    const before = stats(mon).maxhp; mon.lvl++;
    mon.hp += stats(mon).maxhp - before;
    ev.push({ type: 'level', lvl: mon.lvl });
    for (const [l, mv] of SPECIES[mon.sp].learn) if (l === mon.lvl && !mon.moves.includes(mv)) ev.push({ type: 'learn', move: mv });
  }
  return ev;
}
export function xpReward(foe, trainer) { return Math.floor(SPECIES[foe.sp].xp * foe.lvl / 5 * (trainer ? 1.5 : 1)); }
export function catchChance(foe, podBonus = 1) {
  const mh = stats(foe).maxhp; const rate = SPECIES[foe.sp].catch;
  const a = ((3 * mh - 2 * foe.hp) * rate * podBonus) / (3 * mh);
  return Math.min(.97, a / 255 + .04);
}
export function xpFrac(mon) {
  const a = xpForLevel(mon.lvl), b = xpForLevel(mon.lvl + 1); return Math.max(0, Math.min(1, (mon.xp - a) / (b - a)));
}
