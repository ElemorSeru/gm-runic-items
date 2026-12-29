import { toEffectData, speedKey, acKey, unheldSpeeds, midiDenyReactionChanges, midiDenyBonusChanges, midiDisadvCheckChanges, dnd5eVersionAtLeast, ranOut, moveAlong, placeCircle, viewedCombat } from "./compat.js";
import {
  computeRayDestination, computeBlinkDestination, findReachableCells, findBestAdjacentCell, findBestCellTowardTarget, findBestCellAwayFrom, routeTo, costsTo,
  angleBetween, measureDist, standing, touching, squareTaken
} from "./movement.js";
import {
  gridSquaresForFeet, sceneDistanceToFeet, feetToSceneDistance, feetToActorUnits, actorUnitsToFeet,
  actorSpeedInSceneUnits, runeText
} from "./utils.js";
import { tokenOfDocument, onScreen, onOtherLevel, sceneOf, combatOn, centerOf, spotOf, gridOf, levelOf } from "./scene-stage.js";
import { getCoreDefById } from "./rune-defs.js";
import { tokenSide } from "./rune-roles.js";

const MODULE_ID = "gm-runic-items";

// unlinked tokens have their own actor so resolve it through the token
export function tokenOf(ref) {
  return ref?.token ? fromUuidSync(ref.token)?.object ?? null : null;
}

function tokenOnStage(ref) {
  return ref?.token ? tokenOfDocument(fromUuidSync(ref.token)) : null;
}

const sideOf = ref => {
  const doc = ref?.token ? fromUuidSync(ref.token) : null;
  return doc ? tokenSide({ document: doc }) : null;
};

const branding = ref => ({ brandSide: sideOf(ref), brandBy: ref?.token ?? ref?.actor ?? null });

function opScene(op) {
  const uuid = (op.at ?? op.who)?.token;
  return uuid ? fromUuidSync(uuid)?.parent ?? null : null;
}

export function actorOf(ref) {
  if (!ref) return null;
  return (ref.token ? fromUuidSync(ref.token)?.actor : null) ?? (ref.actor ? fromUuidSync(ref.actor) : null) ?? null;
}

export function creatureRef(token, actor) {
  const owner = actor ?? token?.actor ?? null;
  if (!token && !owner) return null;
  return {
    key: token?.id ?? owner.id,
    token: token?.document?.uuid ?? null,
    actor: actor?.uuid ?? null,
    name: token?.name ?? owner.name,
    actorName: owner?.name ?? token.name
  };
}

const ALL_DAMAGE_TYPES = [
  "bludgeoning", "piercing", "slashing", "fire", "cold", "lightning",
  "acid", "poison", "necrotic", "radiant", "psychic", "thunder", "force"
];

export function readFact(kind, who, key) {
  const actor = actorOf(who);
  if (kind === "flag") return actor?.getFlag(MODULE_ID, key) ?? null;
  if (kind === "reach") {
    const from = tokenOnStage(who);
    const to = tokenOnStage(key);
    return !!from && !!to && measureDist(from, to) <= actorSpeedInSceneUnits(actor, "walk", sceneOf(from));
  }
  if (kind === "spot") {
    const token = tokenOnStage(who);
    if (!token) return null;
    const { x, y } = centerOf(token);
    return { x, y };
  }
  const marks = (actor?.effects ?? []).filter(e => e.flags?.[MODULE_ID]?.effectKey === key);
  // v14 disables expired effects and Times Up deletes them later
  const fight = combatOn(who?.token ? fromUuidSync(who.token)?.parent ?? null : null);
  const live = e => e.active !== false && !ranOut(e, fight);
  if (kind === "held") return !!marks[0] && live(marks[0]);
  if (kind === "immovable") return (actor?.effects ?? []).find(e => e.flags?.[MODULE_ID]?.immovable && live(e))?.name ?? null;
  if (kind === "anchored") return marks.some(e => live(e) && e.flags[MODULE_ID].anchored);
  return kind === "active" ? marks.some(live) : marks.length > 0;
}

function safeFlagKey(id) {
  return String(id).replace(/[.\s]/g, "_");
}

export function checkUseLimit(def, actor, combat = viewedCombat()) {
  if (!def.uses?.per) return true;
  const uses = actor.getFlag(MODULE_ID, "runeUses") ?? {};
  const entry = uses[safeFlagKey(def.id)];
  if (!entry) return true;
  if (def.uses.per === "round") {
    return entry.combatId !== (combat?.id ?? null) || entry.round !== (combat?.round ?? 0);
  }
  if (def.uses.per === "combat") {
    return entry.combatId !== (combat?.id ?? null);
  }
  return false;
}

export function attackUsed(attack, runeId) {
  return !!attack && !!game.messages?.get(attack)?.flags?.[MODULE_ID]?.used?.[safeFlagKey(runeId)];
}

export function useClosed(def, actor, at, fight) {
  if (!def.uses?.per || attackUsed(at.attack, def.id)) return null;
  if (def.uses.per !== "rest" && (fight?.id ?? null) !== at.combat) return "expired";
  if (def.uses.per === "round" && (fight?.round ?? 0) !== at.round) return "expired";
  return checkUseLimit(def, actor, fight) ? null : "used";
}

export async function clearUseLimits(actor, scope) {
  const uses = actor.getFlag(MODULE_ID, "runeUses");
  if (!uses) return;
  const keep = {};
  if (scope === "combat") {
    for (const [key, entry] of Object.entries(uses)) {
      if (entry?.per === "rest") keep[key] = entry;
    }
  }
  await actor.unsetFlag(MODULE_ID, "runeUses");
  if (Object.keys(keep).length) await actor.setFlag(MODULE_ID, "runeUses", keep);
}

function resistAll() {
  const types = [...ALL_DAMAGE_TYPES, ...Object.keys(CONFIG.DND5E?.damageTypes ?? {}).filter(t => !ALL_DAMAGE_TYPES.includes(t))];
  return types.map(t => ({ key: "system.traits.dr.value", type: "add", value: t, priority: 20 }));
}

const walkFirst = (a, b) => (b === "walk") - (a === "walk");

function speedTypes(which = "all") {
  if (which !== "all") return [which];
  const types = Object.entries(CONFIG.DND5E?.movementTypes ?? {}).filter(([, type]) => !type?.hidden).map(([key]) => key);
  return (types.length ? types : ["walk", "burrow", "climb", "fly", "swim"]).sort(walkFirst);
}

function speedLoss(actor, feet, which) {
  const penalty = feetToActorUnits(actor, feet);
  const floor = feetToActorUnits(actor, 5);
  const types = speedTypes(which);
  const speeds = unheldSpeeds(actor, types);
  const had = which === "all" ? types.filter(type => (speeds[type] ?? 0) > 0) : types;
  const cuts = (had.length ? had : ["walk"]).map(type => {
    const speed = speeds[type] ?? (type === "walk" ? feetToActorUnits(actor, 30) : 0);
    return { type, cut: Math.max(0, Math.min(penalty, speed - floor)) };
  });
  return {
    changes: cuts.filter(c => c.cut > 0).map(c => ({ key: speedKey(actor, c.type), type: "add", value: `-${c.cut}`, priority: 20 })),
    feet: actorUnitsToFeet(actor, cuts[0].cut)
  };
}

const liveEffect = effect => effect.active !== false && !ranOut(effect);

function damageTaken(actor, parts) {
  if (typeof actor?.calculateDamage !== "function") return null;
  const out = actor.calculateDamage(parts, {});
  if (!out) return null;
  // dnd5e before 5.2 returns parts so truncate their sum
  return out.amount ?? Math.trunc(out.reduce((sum, part) => sum + (["temphp", "maximum"].includes(part.type) ? 0 : part.value ?? 0), 0));
}

function rolledLoss(actor, effect) {
  const rolled = effect.flags?.[MODULE_ID]?.penalty;
  if (Number.isFinite(rolled)) return rolled;
  const changes = effect.system?.changes ?? effect.changes ?? [];
  if (changes.some(c => c.type === "override" || c.mode === CONST.ACTIVE_EFFECT_MODES?.OVERRIDE)) return Infinity;
  const cuts = changes.map(c => -Number(c.value)).filter(n => Number.isFinite(n) && n > 0);
  return cuts.length ? actorUnitsToFeet(actor, Math.max(...cuts)) : 0;
}

function effectChanges(change, actor) {
  if (change.midi === "denyReaction") return midiDenyReactionChanges();
  if (change.midi === "denyBonus") return midiDenyBonusChanges();
  if (change.midi === "disadvCheck") return midiDisadvCheckChanges();
  if (change.resist === "all") return resistAll(actor);
  if (change.ac) {
    const { ac, ...rest } = change;
    return [{ key: acKey(actor), ...rest }];
  }
  if (!change.speed) return [change];
  const { speed, ...rest } = change;
  return speedTypes(speed).map(type => ({ key: speedKey(actor, type), ...rest }));
}

const inFight = (combatant, ref) => !!ref && (ref.token
  ? !!combatant.tokenId && ref.token.endsWith(`.Token.${combatant.tokenId}`)
  : !!ref.actor && combatant.actor?.uuid === ref.actor);

function endsAt(fight, until) {
  const count = fight.turns?.length ?? 0;
  if (!count || !(fight.round > 0)) return null;
  const round = fight.round;
  const now = fight.turn ?? 0;
  if (until.at === "roundEnd") return { round: round + 1, turn: 0 };
  const index = fight.turns.findIndex(combatant => inFight(combatant, until.of));
  if (index < 0) return null;
  const next = index > now ? { round, turn: index } : { round: round + 1, turn: index };
  if (until.at === "turnStart") return next;
  return next.turn + 1 < count ? { round: next.round, turn: next.turn + 1 } : { round: next.round + 1, turn: 0 };
}

function sinceRune(fight, rounds, since) {
  const turn = fight.turn ?? 0;
  if (since.combat !== fight.id || !(fight.round > 0) || !fight.turns?.[since.turn]) return null;
  if (since.round === fight.round && since.turn === turn) return null;
  let start = since.round;
  while (start + rounds < fight.round || (start + rounds === fight.round && since.turn <= turn)) start++;
  return { rounds, startRound: start, startTurn: since.turn, combat: fight.id, combatant: fight.turns[since.turn].id };
}

function durationIn(fight, rounds, startRound, until = null, since = null) {
  const end = until && fight ? endsAt(fight, until) : null;
  if (end) return { rounds: 1, startRound: end.round - 1, startTurn: end.turn, combat: fight.id, combatant: fight.turns[end.turn].id };
  const late = fight && since ? sinceRune(fight, rounds ?? 1, since) : null;
  if (late) return late;
  const duration = { rounds: rounds ?? 1, startRound: startRound ?? fight?.round ?? 0 };
  // core stamps the viewed scene's combat on new effects
  if (fight && fight !== game.combat) Object.assign(duration, { startTurn: fight.turn ?? 0, combat: fight.id });
  return duration;
}

function buildEffect(spec, actor, fight, extra = {}) {
  const data = {
    name: runeText(...spec.name),
    img: spec.img,
    origin: spec.origin,
    duration: durationIn(fight, spec.rounds, spec.startRound, spec.until, extra.since)
  };
  const changes = extra.changes ?? spec.changes;
  if (changes) data.changes = changes.flatMap(change => effectChanges(change, actor));
  data.description = runeText(spec.description[0], spec.description[1] || extra.description ? { ...spec.description[1], ...extra.description } : undefined);
  data.flags = { [MODULE_ID]: spec.flags };
  return data;
}

// Times Up can be deleting the same spent effect
async function dropEffect(actor, effect, options) {
  try {
    await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id], options);
  } catch (err) {
    if (actor.effects.has(effect.id)) throw err;
  }
}

async function placeEffect(actor, replace, data, redo) {
  const before = redo ? actor.effects.get(redo) : null;
  if (before) await dropEffect(actor, before);
  if (replace) {
    const matches = actor.effects.filter(e => e.flags?.[MODULE_ID]?.effectKey === replace.effectKey && (!replace.origin || e.origin === replace.origin));
    for (const existing of replace.all ? matches : matches.slice(0, 1)) await dropEffect(actor, existing);
  }
  const [made] = await actor.createEmbeddedDocuments("ActiveEffect", [toEffectData(data)]);
  return made?.id ?? null;
}

const STAT_CHANGES = {
  "ac-bonus": actor => [{ key: acKey(actor), type: "add", value: "2", priority: 20 }],
  "ac-penalty": actor => [{ key: acKey(actor), type: "add", value: "-2", priority: 20 }],
  "speed-half": (actor, op) => speedTypes(op.speeds).map(type => ({ key: speedKey(actor, type), type: "multiply", value: "0.5", priority: 20 })),
  "speed-zero": (actor, op) => speedTypes(op.speeds).map(type => ({ key: speedKey(actor, type), type: "override", value: "0", priority: 30 })),
  "disadv-attack": () => [{ key: "flags.midi-qol.disadvantage.attack.all", type: "override", value: "1", priority: 20 }],
  "disadv-check": () => [
    ...midiDisadvCheckChanges(),
    // handle per ability in core
    ...["str", "dex", "con", "int", "wis", "cha"].map(a => ({ key: `system.abilities.${a}.check.roll.mode`, type: "add", value: "-1", priority: 20 }))
  ],
  // only midi-qol enforces these action flags
  "deny-bonus": () => midiDenyBonusChanges(),
  "deny-reaction": () => midiDenyReactionChanges(),
  // writes to whichever initiative flag is live
  "init-adv": () => (dnd5eVersionAtLeast(5, 1)
    ? [{ key: "system.attributes.init.roll.mode", type: "add", value: "1", priority: 20 }]
    : [{ key: "flags.dnd5e.initiativeAdv", type: "override", value: "1", priority: 20 }]),
  "resist-all": resistAll,
  immovable: () => []
};

function forgeEffect(op, actionKey, description, changes, extraFlags = {}) {
  return {
    name: op.rune.name,
    img: op.item.img ?? "icons/svg/aura.svg",
    origin: op.item.uuid ?? undefined,
    duration: durationIn(combatOn(opScene(op)), op.rounds, undefined, op.until, op.since),
    changes: changes ?? [],
    description,
    flags: { [MODULE_ID]: { effectKey: `engine.${op.rune.id}.${actionKey}`, sourceItem: op.item.id ?? undefined, ...extraFlags } }
  };
}

const forgeCopy = (actor, data) => actor.effects.find(e => e.flags?.[MODULE_ID]?.effectKey === data.flags[MODULE_ID].effectKey);

async function replaceForgeEffect(actor, data) {
  const existing = forgeCopy(actor, data);
  if (existing) await dropEffect(actor, existing);
  await actor.createEmbeddedDocuments("ActiveEffect", [toEffectData(data)]);
}

export function tokenLight(doc) {
  return { bright: Number(doc?.light?.bright) || 0, dim: Number(doc?.light?.dim) || 0 };
}

export function sameLight(a, b) {
  return Math.abs((a?.bright ?? 0) - (b?.bright ?? 0)) < 0.01 && Math.abs((a?.dim ?? 0) - (b?.dim ?? 0)) < 0.01;
}

function lightsToken(flags, doc) {
  return !!flags?.lightPrev && (flags.lightToken ? flags.lightToken === doc.uuid : flags.lightTokenId === doc.id);
}

export function lightSources(doc, actor) {
  return Array.from(doc?.actor?.effects ?? actor?.effects ?? []).filter(e => lightsToken(e.flags?.[MODULE_ID], doc));
}

export function runeLightHeld(effect, doc) {
  const flags = effect.flags?.[MODULE_ID];
  if (!flags?.lightPrev) return false;
  if (flags.lightSet) return sameLight(tokenLight(doc), flags.lightSet);
  // 1.2 wrote feet and 1.3 scene units
  const old = [{ bright: 20, dim: 40 }, { bright: feetToSceneDistance(20, doc.parent), dim: feetToSceneDistance(40, doc.parent) }];
  return effect.active !== false && old.some(light => sameLight(tokenLight(doc), light));
}

const sameSpot = (a, b) => a.x === b.x && a.y === b.y;
const tenths = feet => Math.round(feet * 10) / 10;

function partway(a, b, p) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / length : 0;
  if (t < 0 || t > 1) return null;
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) <= 1 ? t : null;
}

function feetAlong(start, path, spot, whole = false) {
  let from = { x: start.at.x, y: start.at.y, cost: 0 };
  for (const to of path) {
    const t = partway(from, to, spot);
    if (t !== null && whole) return Math.hypot(to.x - spot.x, to.y - spot.y) <= 1 ? to.cost : from.cost;
    if (t !== null) return from.cost + t * (to.cost - from.cost);
    from = to;
  }
  return null;
}

// Regions and dnd5e can stop a move between squares
function traveled(token, start, path, left = null) {
  const end = spotOf(token);
  if (sameSpot(end, start.at)) return 0;
  const whole = !gridOf(sceneOf(token))?.isGridless;
  const here = feetAlong(start, path, end, whole);
  if (here !== null) return tenths(here);
  const there = left ? feetAlong(start, path, left, whole) : null;
  if (there !== null) return tenths(there);
  return tenths(Math.min(sceneDistanceToFeet(measureDist(start.center, centerOf(token)), sceneOf(token)), path.at(-1)?.cost ?? Infinity));
}

// v14's Teleport Token checks the token is still inside
const teleportsFrom = doc => [...(doc.regions ?? [])].some(region => region.behaviors.some(b => b.type === "teleportToken" && !b.disabled));

async function settle(token, start, path) {
  const doc = token.document;
  if (gridOf(sceneOf(token))?.isGridless || doc.parent?.tokens?.get(doc.id) !== doc || teleportsFrom(doc)) return;
  const end = spotOf(token);
  let from = start.at;
  for (const to of path) {
    const t = partway(from, to, end);
    if (t !== null && t > 0 && t < 1) {
      if (!squareTaken(token, from)) await moveAlong(doc, [{ x: from.x, y: from.y }], { blink: true });
      return;
    }
    from = to;
  }
}

const startOf = token => ({ at: spotOf(token), center: { ...centerOf(token), scene: sceneOf(token) } });
const costed = (reachable, route) => {
  const costs = route.length ? costsTo(reachable, route.at(-1)) : [];
  return route.map((at, i) => ({ ...at, cost: sceneDistanceToFeet(costs[i]) }));
};

const heldFast = who => readFact("held", who, "ashenmantleImmovable") || readFact("immovable", who);

const OPS = {
  async push(op) {
    const token = tokenOf(op.who);
    const from = tokenOf(op.from);
    if (!token || !from) return { squares: 0, distance: 0 };
    const held = heldFast(op.who);
    if (held) return { distance: 0, held };
    const angle = op.toward ? angleBetween(standing(token), standing(from)) : angleBetween(standing(from), standing(token));
    const dest = computeRayDestination(token, angle, gridSquaresForFeet(op.feet));
    const start = startOf(token);
    const path = dest.route.map((at, i) => ({ ...at, cost: sceneDistanceToFeet(dest.costs[i]) }));
    const left = dest.squares > 0 ? await moveAlong(token.document, dest.route, { forced: true }) : null;
    await settle(token, start, path);
    return { distance: traveled(token, start, path, left) };
  },

  async rush(op) {
    const token = tokenOf(op.who);
    const ally = tokenOf(op.to);
    const reachable = findReachableCells(token, actorSpeedInSceneUnits(actorOf(op.who)), standing(ally));
    const { cell, isAdjacent } = findBestAdjacentCell(token, reachable, ally, tokenOf(op.facing));
    if (cell.cost === 0 && !isAdjacent) return { stuck: true, adjacent: false, distance: 0 };
    const route = routeTo(reachable, cell);
    const start = startOf(token);
    const path = costed(reachable, route);
    const left = cell.cost > 0 ? await moveAlong(token.document, route) : null;
    await settle(token, start, path);
    const distance = traveled(token, start, path, left);
    const adjacent = touching(token, ally);
    return { stuck: distance === 0 && !adjacent, adjacent, distance };
  },

  async shove(op) {
    const held = heldFast(op.who);
    if (held) return { distance: 0, held };
    const token = tokenOf(op.who);
    const from = tokenOf(op.from);
    const reachable = findReachableCells(token, feetToSceneDistance(op.feet), standing(from));
    const cell = op.toward
      ? findBestCellTowardTarget(reachable, standing(from))
      : findBestCellAwayFrom(reachable, standing(from), standing(token));
    const distance = cell ? Math.round(sceneDistanceToFeet(cell.cost) * 10) / 10 : 0;
    if (!cell || distance <= 0) return { distance: 0 };
    const route = routeTo(reachable, cell);
    const start = startOf(token);
    const path = costed(reachable, route);
    const left = await moveAlong(token.document, route, { forced: true });
    await settle(token, start, path);
    return { distance: traveled(token, start, path, left) };
  },

  async dash(op) {
    const token = tokenOf(op.who);
    const reachable = findReachableCells(token, feetToSceneDistance(op.feet), standing(tokenOf(op.to)));
    const best = findBestCellTowardTarget(reachable, standing(tokenOf(op.to)));
    const distance = Math.round(sceneDistanceToFeet(best.cost) * 10) / 10;
    const route = routeTo(reachable, best);
    const start = startOf(token);
    const path = costed(reachable, route);
    const left = distance > 0 ? await moveAlong(token.document, route) : null;
    await settle(token, start, path);
    const went = traveled(token, start, path, left);
    return { distance: went, remaining: Math.max(0, Math.round((op.feet - went) * 10) / 10) };
  },

  async blink(op) {
    const held = heldFast(op.who);
    if (held) return { distance: 0, held };
    const token = tokenOf(op.who);
    const from = tokenOf(op.from);
    const angle = op.toward ? angleBetween(standing(token), standing(from)) : angleBetween(standing(from), standing(token));
    const dest = computeBlinkDestination(token, angle, gridSquaresForFeet(op.feet));
    if (dest.squares === 0) return { distance: 0 };
    const start = startOf(token);
    const left = await moveAlong(token.document, [dest], { blink: true });
    return { distance: traveled(token, start, [{ x: dest.x, y: dest.y, cost: sceneDistanceToFeet(dest.cost) }], left) };
  },

  async effect(op, fight) {
    const actor = actorOf(op.who);
    const data = buildEffect(op.effect, actor, fight, { since: op.since });
    if (op.brandBy) data.flags[MODULE_ID] = { ...data.flags[MODULE_ID], ...branding(op.brandBy) };
    return { made: await placeEffect(actor, op.replace, data, op.redo) };
  },

  async anchor(op, fight) {
    const actor = actorOf(op.who);
    const speed = unheldSpeeds(actor, ["walk"]).walk ?? 30;
    return { speed, made: await placeEffect(actor, op.replace, buildEffect(op.effect, actor, fight, { since: op.since }), op.redo) };
  },

  async stat(op) {
    const actor = actorOf(op.who);
    if (op.stat === "speed-penalty") {
      const data = forgeEffect(op, "stat.speed-penalty", "", [], { penalty: op.feet });
      const other = forgeCopy(actor, data);
      if (other && liveEffect(other) && rolledLoss(actor, other) > op.feet) return { kept: true };
      if (other) await dropEffect(actor, other);
      const { changes, feet } = speedLoss(actor, op.feet, op.speeds);
      data.changes = changes;
      data.description = runeText(`engine.${op.text}Desc`, { penalty: feet, rune: op.rune.name });
      await actor.createEmbeddedDocuments("ActiveEffect", [toEffectData(data)]);
      return { penalty: feet };
    }
    await replaceForgeEffect(actor, forgeEffect(op, op.key ?? `stat.${op.stat}`,
      runeText(`engine.${op.text}Desc`, { rune: op.rune.name }), STAT_CHANGES[op.stat](actor, op), op.stat === "immovable" ? { immovable: true } : {}));
    return {};
  },

  async tempHp(op) {
    const actor = actorOf(op.who);
    const current = actor.system.attributes?.hp?.temp ?? 0;
    if (op.amount > current) await actor.update({ "system.attributes.hp.temp": op.amount });
    return { total: Math.max(op.amount, current) };
  },

  async status(op) {
    const held = op.status === "prone" && heldFast(op.who);
    if (held) return { held };
    await actorOf(op.who).toggleStatusEffect(op.status, { active: true });
    return {};
  },

  async mark(op) {
    const description = op.text ? runeText(...op.text) : op.description;
    const sided = op.contagionBy ? { ...op.flags, contagionSide: sideOf(op.contagionBy) } : op.flags;
    const flags = op.brandBy ? { ...sided, ...branding(op.brandBy) } : sided;
    await replaceForgeEffect(actorOf(op.who), forgeEffect(op, op.key, description, [], flags));
    return {};
  },

  async cloud(op, fight) {
    const at = tokenOnStage(op.at);
    const center = op.center ?? centerOf(at);
    const scene = sceneOf(at) ?? canvas.scene;
    const owner = actorOf(op.by)?.id ?? null;
    const round = fight?.round ?? 0;
    const flags = op.core
      ? {
        clusterEffect: "ashcloud", damageDie: op.die, roundsRemaining: 3, lastRound: round,
        blightField: !!op.blight, blightedActorId: op.blight ? actorOf(op.blight)?.id : null, blightedToken: op.blight?.token ?? null,
        ownerActorId: owner, ownerToken: op.by?.token ?? null, ownerSide: sideOf(op.by), runeName: op.name
      }
      : {
        clusterEffect: "runeCloud", runeId: op.rune, runeName: op.name, damageDie: op.die, dc: op.dc, ability: op.ability, status: op.status,
        affects: op.affects, ownerActorId: owner, ownerToken: op.by?.token ?? null, ownerSide: sideOf(op.by), roundsRemaining: op.rounds, lastRound: round,
        ...(op.type ? { damageType: op.type } : {})
      };
    const rune = op.core ? getCoreDefById("ashcloud").name : op.name;
    const [doc] = await placeCircle(scene, {
      x: center.x, y: center.y, distance: feetToSceneDistance(7.5, scene), color: op.color, name: `${rune} [${game.user.name}]`, flags: { [MODULE_ID]: flags }, level: levelOf(at)
    });
    return { template: doc?.uuid ?? null };
  },

  async light(op) {
    const token = tokenOnStage(op.who);
    const actor = token.actor;
    const lit = { bright: feetToSceneDistance(20, sceneOf(token)), dim: feetToSceneDistance(40, sceneOf(token)) };
    const showing = lightSources(token.document, actor).find(e => runeLightHeld(e, token.document));
    const baseline = showing ? showing.flags[MODULE_ID].lightPrev : tokenLight(token.document);
    const data = forgeEffect(op, `light.${op.index}`, runeText("engine.lightDesc", { rune: op.rune.name }), [],
      { lightPrev: baseline, lightSet: lit, lightToken: token.document.uuid, lightTokenId: token.id });
    const earlier = actor?.effects.find(e => e.flags?.[MODULE_ID]?.effectKey === data.flags[MODULE_ID].effectKey && e.origin === data.origin);
    if (earlier) await dropEffect(actor, earlier, { [MODULE_ID]: { keepLight: true } });
    await token.document.update({ light: lit });
    await actor.createEmbeddedDocuments("ActiveEffect", [toEffectData(data)]);
    return {};
  },

  async slow(op, fight) {
    const actor = actorOf(op.who);
    const before = op.redo ? actor.effects.get(op.redo) : null;
    if (before) await dropEffect(actor, before);
    const other = actor.effects.find(e => e.flags?.[MODULE_ID]?.effectKey === op.replace.effectKey);
    if (other && liveEffect(other) && rolledLoss(actor, other) > op.feet) return { kept: true, made: null };
    if (other) await dropEffect(actor, other);
    const { changes, feet } = speedLoss(actor, op.feet, op.speeds);
    const data = buildEffect(op.effect, actor, fight, { changes, description: { penalty: feet }, since: op.since });
    data.flags[MODULE_ID] = { ...data.flags[MODULE_ID], penalty: op.feet };
    const [made] = await actor.createEmbeddedDocuments("ActiveEffect", [toEffectData(data)]);
    return { penalty: feet, made: made?.id ?? null };
  },

  async damage(op) {
    const options = {};
    if (op.sourceItem) damageFrom.set(options, op.sourceItem);
    const actor = actorOf(op.who);
    const parts = [{ value: op.amount, ...(op.type ? { type: op.type } : {}), properties: new Set(["mgc"]) }];
    const taken = damageTaken(actor, parts);
    await actor.applyDamage(parts, options);
    return { amount: op.amount, ...(taken === null ? {} : { taken }) };
  },

  async heal(op) {
    const actor = actorOf(op.who);
    const before = actor.system.attributes?.hp?.value;
    await actor.applyDamage(op.amount, { multiplier: -1 });
    const after = actor.system.attributes?.hp?.value;
    return { amount: op.amount, ...(Number.isFinite(before) && Number.isFinite(after) ? { healed: Math.max(0, after - before) } : {}) };
  },

  async flag(op) {
    await actorOf(op.who).setFlag(MODULE_ID, op.key, op.value);
    return {};
  },

  async use(op, fight) {
    if (attackUsed(op.attack, op.rune)) return {};
    const actor = actorOf(op.who);
    const uses = foundry.utils.deepClone(actor.getFlag(MODULE_ID, "runeUses") ?? {});
    uses[safeFlagKey(op.rune)] = {
      per: op.per,
      combatId: op.combatId !== undefined ? op.combatId : fight?.id ?? null,
      round: op.round ?? fight?.round ?? 0
    };
    await actor.setFlag(MODULE_ID, "runeUses", uses);
    if (op.attack) await game.messages.get(op.attack)?.update({ [`flags.${MODULE_ID}.used.${safeFlagKey(op.rune)}`]: true });
    return {};
  }
};

export const damageFrom = new WeakMap();

// applyDamage reads local HP so finish the previous update first
const turns = new Map();

export function runOp(op) {
  const run = () => OPS[op.op](op, combatOn(opScene(op)));
  const key = op.who ? actorOf(op.who)?.uuid : null;
  if (!key) return run();
  const before = turns.get(key);
  const result = before ? before.then(run) : run();
  const settled = result.catch(() => {});
  turns.set(key, settled);
  settled.then(() => {
    if (turns.get(key) === settled) turns.delete(key);
  });
  return result;
}

// walls are only available for the displayed scene and Level
const MOVES = {
  push: op => ({ squares: Math.round(op.feet / 5), distance: op.feet }),
  shove: op => ({ distance: op.feet }),
  dash: op => ({ distance: op.feet, remaining: 0 }),
  blink: op => ({ distance: op.feet }),
  rush: () => ({ stuck: false, adjacent: true, distance: 0 })
};

export function moveOffScreen(op) {
  if (!MOVES[op.op]) return false;
  if (!onScreen(opScene(op))) return true;
  const uuid = (op.at ?? op.who)?.token;
  const doc = uuid ? fromUuidSync(uuid) : null;
  return !!doc && !doc.object;
}

export function moveOffLevel(op) {
  const uuid = (op.at ?? op.who)?.token;
  return onOtherLevel(uuid ? fromUuidSync(uuid) : null);
}

export function moveByHand(op) {
  return MOVES[op.op](op);
}

const ON_THE_CANVAS = new Set(["push", "rush", "shove", "dash", "blink", "light", "cloud"]);

export function opStage(op) {
  if (!ON_THE_CANVAS.has(op.op)) return undefined;
  const uuid = (op.at ?? op.who)?.token;
  return uuid ? fromUuidSync(uuid) ?? null : null;
}

export function opSubject(op) {
  if (op.by) return actorOf(op.by);
  return ON_THE_CANVAS.has(op.op) ? opStage(op) : actorOf(op.who);
}

export function opReady(needs, receipts) {
  if (!needs?.adjacent) return true;
  const known = needs.after ? receipts?.[needs.after] : null;
  if (typeof known?.adjacent === "boolean") return known.adjacent;
  const [a, b] = needs.adjacent.map(tokenOnStage);
  if (!a || !b) return false;
  return touching(a, b);
}
