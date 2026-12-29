import { WASTEBLIGHT_CONTAGION_DC, getCoreDefById } from "./rune-defs.js";
import { getItemCategory, getAttackCategory, meetsRequirements, computeRunicRarity, getRarityDie, withinFeet, actorSpeedInSceneUnits, rollBeatsAC, bloodiedAt, escapeHtml } from "./utils.js";
import { getOrderedActiveDefs, getActiveComboMerged } from "./rune-store.js";
import {
  dispatchDefs, executeRune, runRune, tickRuneClouds, countDownCloud, brandHits, cloudTurn, contagionReaches,
  clearUseLimits, checkUseLimit, triggerMatches, onEngineEffectEnded, onEngineEffectResumed, releaseRuneLights
} from "./rune-engine.js";
import { measureDist } from "./movement.js";
import { areAllies, areEnemies, tokenSide } from "./rune-engine.js";
import { expireOwnEffects, keptAfterCombat, overdueCoreEffects, forgetDeletedEffect, ranOut, moveCircle, midiChecksHits, midiTokens } from "./compat.js";
import { occurrence } from "./rune-table.js";
import { needsTarget } from "./rune-rules.js";
import { cardsMode } from "./rune-cards.js";
import { narrateUntargeted } from "./rune-narrate.js";
import { promptRiderTarget, CANCELED } from "./target-picker.js";
import { sceneOf, sceneOfActor, tokensOn, tokenOn, tokenFor, tokenOfDocument, cloudsOn, combatOn, centerOf, cloudCreature, creatureKey } from "./scene-stage.js";
import { damageFrom, creatureRef } from "./rune-ops.js";
import { recoverKeptGrants } from "./effect-manager.js";

const MODULE_ID = "gm-runic-items";

function getEquippedRunicArmors(actor) {
  return actor.items.filter(i =>
    getItemCategory(i) === "armor" &&
    i.flags?.[MODULE_ID] &&
    meetsRequirements(i) &&
    getActiveRuneSlots(i).length > 0
  );
}

function getActiveRuneSlots(item) {
  const flags = item.flags?.[MODULE_ID] ?? {};
  return [flags["power-0"], flags["power-1"], flags["power-2"]].filter(Boolean);
}

const sceneById = id => (id ? game.scenes.get(id) ?? null : null);
const sceneOfMember = (combat, member) => sceneById(member?.sceneId) ?? combat?.scene ?? null;

let noGmTold = false;

function tellNoGm() {
  if (noGmTold) return;
  noGmTold = true;
  ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.combat.noGm`));
}

export function registerCombatHooks() {
  Hooks.on("dnd5e.preRollAttackV2", onPreRollAttack);
  Hooks.on("dnd5e.rollAttackV2", onRollAttackV2);
  Hooks.on("midi-qol.hitsChecked", onMidiHitsChecked);
  Hooks.on("dnd5e.preApplyDamage", noteHpBefore);
  Hooks.on("dnd5e.applyDamage", onDamageApplied);
  Hooks.on("dnd5e.postUseActivity", onPostUseActivity);
  Hooks.on("dnd5e.endConcentration", onEndConcentration);
  Hooks.on("combatTurnChange", onCombatTurnStart);
  Hooks.on("combatStart", onCombatStart);
  Hooks.on("updateToken", onUpdateTokenProximity);
  Hooks.on("deleteCombat", onDeleteCombat);
  Hooks.on("dnd5e.restCompleted", onRestCompleted);
  Hooks.on("createActiveEffect", onCreateActiveEffect);
  Hooks.on("deleteActiveEffect", onDeleteActiveEffect);
  Hooks.on("deleteActiveEffect", forgetDeletedEffect);
  Hooks.on("updateActiveEffect", onUpdateActiveEffect);


  // players lack the permission to apply armor reactions so now they emit and the GM executes
  game.socket.on(`module.${MODULE_ID}`, onSocketMessage);
}

const midiUses = new Map();
const awaitingVerdict = new WeakSet();
const useKey = activity => activity?.uuid ?? activity?.item?.uuid ?? null;

// MidiQOL hands dnd5e its workflow in the roll's config
function onPreRollAttack(config) {
  const key = useKey(config?.subject);
  if (!key) return;
  if (config.workflow) midiUses.set(key, config.workflow);
  else midiUses.delete(key);
}

async function onRollAttackV2(rolls, data) {
  const item = data?.subject?.item;
  const roll = rolls?.[0];
  if (!item || !roll) return;
  const key = useKey(data.subject), workflow = midiUses.get(key);
  midiUses.delete(key);
  if (workflow && midiChecksHits()) {
    awaitingVerdict.add(workflow);
    return;
  }
  await handleAttackRoll(item, roll);
}

function onMidiHitsChecked(workflow) {
  if (!workflow || !awaitingVerdict.has(workflow)) return;
  awaitingVerdict.delete(workflow);
  if (!workflow.item || !workflow.attackRoll) return;
  // MidiQOL waits for these hooks to finish
  handleAttackRoll(workflow.item, workflow.attackRoll, workflow).catch(err => console.warn(`[${MODULE_ID}] couldn't take MidiQOL's hit`, err));
}

// dnd5e posts before this hook, MidiQOL uses its own card
function shownTo(roll, verdict) {
  const card = verdict?.itemCardUuid ? fromUuidSync(verdict.itemCardUuid, { strict: false }) : null;
  const recent = game.messages?.contents ?? Array.from(game.messages?.values?.() ?? []);
  const message = card ?? recent.slice(-5).reverse().find(m => (m.author ?? m.user)?.id === game.user.id && m.rolls?.some(r => r.total === roll.total && r.formula === roll.formula));
  const hitsHidden = verdict?.whisperAttackCard === true;
  if (!message?.blind && !message?.whisper?.length && !hitsHidden) return null;
  const blind = !!message?.blind;
  const users = blind || !message?.whisper?.length ? [] : [game.user.id, ...message.whisper.map(user => user?.id ?? user)];
  return { users: [...new Set(users)], blind };
}

async function handleAttackRoll(item, roll, verdict = null) {
  const attacker = item.actor;
  if (!attacker) return;

  // MidiQOL 12 can leave a creature targeting itself
  const targets = (verdict ? midiTokens(verdict.targets) : Array.from(game.user?.targets ?? [])).filter(token => token.actor !== attacker);
  const struck = verdict ? new Set(midiTokens(verdict.hitTargets).map(token => token.id)) : null;
  const critical = verdict ? verdict.isCritical === true : roll.isCritical === true;
  const fumble = verdict ? verdict.isFumble === true : !!roll.isFumble;

  const hitTargets = [];
  const missTargets = [];
  for (const targetToken of targets) {
    if (!targetToken.actor) continue;
    // compare total to each target's AC directly
    const hit = struck ? struck.has(targetToken.id) : !roll.isFumble && (roll.isSuccess === true || rollBeatsAC(targetToken, roll.total, roll.isCritical));
    if (hit) hitTargets.push(targetToken);
    else missTargets.push(targetToken);
  }
  const nothingTargeted = !hitTargets.length && !missTargets.length;
  if (nothingTargeted) {
    if (!itemHasAttackRunes(item)) return;
    if (fumble) return;
    if (!narrationEnabled()) return;
  }

  const chosen = cardsMode() ? null : await pickRiderTarget(item, hitTargets);

  const payload = {
    type: "attackHit",
    itemUuid: item.uuid,
    targetTokenIds: hitTargets.map(t => t.id),
    missTokenIds: missTargets.map(t => t.id),
    isCritical: critical,
    riderTokenId: chosen === CANCELED ? null : (chosen?.id ?? null),
    ridersDeclined: chosen === CANCELED,
    sceneId: canvas?.scene?.id ?? null
  };
  // dnd5e marks thrown melee attacks here without changing their type
  if (roll.options?.attackMode?.startsWith?.("thrown")) payload.thrown = true;
  const seen = shownTo(roll, verdict);
  if (seen) payload.seen = seen;
  const sheetless = targets.filter(t => !t.actor).map(t => t.name);
  if (sheetless.length) payload.sheetless = sheetless;
  if (nothingTargeted && cardsMode()) payload.total = roll.total;
  if (game.users?.activeGM === game.user) await executeAttackHit(payload);
  else if (game.users?.activeGM) game.socket.emit(`module.${MODULE_ID}`, payload);
  else if (itemHasAttackRunes(item) || targets.some(t => t.actor && getEquippedRunicArmors(t.actor).length)) tellNoGm();
}

async function pickRiderTarget(item, hitTargets) {
  if (hitTargets.length < 2 || !itemHasAttackRunes(item)) return null;
  const originToken = item.actor?.getActiveTokens?.()[0] ?? null;
  const chosen = await promptRiderTarget(item, hitTargets, originToken);
  if (chosen === CANCELED) {
    ChatMessage.create({
      speaker: { actor: item.actor },
      content: game.i18n.format(`${MODULE_ID}.picker.declined`, { item: escapeHtml(item.name) })
    });
    return CANCELED;
  }
  return chosen;
}

function narrationEnabled() {
  const cfg = game.settings.settings?.get(`${MODULE_ID}.narrateUntargeted`);
  if (!cfg) return true;
  return game.settings.get(MODULE_ID, "narrateUntargeted") !== false;
}

function itemHasAttackRunes(item) {
  if (!item?.flags?.[MODULE_ID] || !meetsRequirements(item)) return false;
  const category = getItemCategory(item);
  if (category !== "melee" && category !== "ranged") return false;
  const runes = getActiveRuneSlots(item);
  if (!runes.length) return false;
  return getOrderedActiveDefs(item, category, runes)
    .some(d => d.trigger === "onHit" || d.trigger === "onCrit");
}

const SENT_TRIGGERS = ["onSpellCast", "concBreak"];

// the server relays socket messages from any user
async function onSocketMessage(data, senderId) {
  if (game.users?.activeGM !== game.user) return;
  const sender = game.users.get(senderId);
  const type = data?.type;
  if (type === "combatStarted") {
    const combat = sender?.isGM ? game.combats?.get(data.combatId) : null;
    return combat ? beginCombat(combat) : undefined;
  }
  if (!sender || !["attackHit", "runeTrigger", "killed", "halfHp"].includes(type)) return;
  const subject = await fromUuid(type === "attackHit" ? data.itemUuid : data.actorUuid).catch(() => null);
  const actor = type === "attackHit" ? subject?.actor : subject;
  if (!actor?.testUserPermission?.(sender, "OWNER")) return;
  if (type === "attackHit") return executeAttackHit({ ...data, waiting: undefined, picked: undefined, reached: undefined });
  if (type === "runeTrigger") return SENT_TRIGGERS.includes(data.trigger) ? executeRuneTrigger(data) : undefined;
  if (type === "killed") return creditKill(data);
  return halfHpFrom(data);
}

export const __testExecuteAttackHit = payload => executeAttackHit(payload);

export const resolveSwing = payload => executeAttackHit(payload);

async function executeAttackHit({ itemUuid, targetTokenIds, missTokenIds, isCritical, riderTokenId, ridersDeclined, sheetless, total, waiting, sceneId, picked, reached, thrown, seen: sent }) {
  const seen = sent && typeof sent === "object" ? { users: Array.isArray(sent.users) ? sent.users.filter(id => typeof id === "string") : [], blind: sent.blind === true } : null;
  const item = await fromUuid(itemUuid).catch(() => null);
  const attacker = item?.actor;
  if (!item || !attacker) return;

  const scene = sceneById(sceneId);
  const hitTargets = (targetTokenIds ?? []).map(id => tokenOn(scene, id)).filter(t => t?.actor);
  const missTargets = (missTokenIds ?? []).map(id => tokenOn(scene, id)).filter(t => t?.actor);

  const unseen = (tokens, seen = []) => tokens.filter(t => !seen.includes(t.id));
  const newHits = unseen(hitTargets, reached?.hits);

  for (const targetToken of newHits) {
    recordLastHit(targetToken.actor, item, combatOn(scene));
    await dispatchArmorReactions(attacker, targetToken, item, thrown, seen);
  }
  if (newHits.length) {
    await processGuardiansRush(attacker, item, newHits, thrown, seen);
    await dispatchAllyStruckDefs(attacker, item, newHits[0], thrown, seen);
  }

  await brandHits(attacker, newHits, isCritical === true, seen);
  if (!ridersDeclined) {
    const nothingTargeted = !hitTargets.length && !missTargets.length;
    await dispatchWeaponHit(attacker, item, hitTargets, isCritical === true, riderTokenId ?? null, nothingTargeted, { sheetless, total, waiting, scene, picked, thrown, seen });
  }

  for (const missToken of unseen(missTargets, reached?.misses)) {
    await dispatchWeaponMiss(attacker, missToken, item, seen);
    await dispatchArmorMissed(attacker, missToken, item, thrown, seen);
  }
}

async function dispatchWeaponHit(attacker, item, hitTargets, isCritical, riderTokenId, nothingTargeted, swing = {}) {
  if (!item.flags?.[MODULE_ID] || !meetsRequirements(item)) return;
  const category = getItemCategory(item);
  if (category !== "melee" && category !== "ranged") return;
  const runes = getActiveRuneSlots(item);
  if (!runes.length) return;

  const defs = getOrderedActiveDefs(item, category, runes).filter(def => !swing.waiting || swing.waiting.includes(def.id));
  if (!defs.length) return;

  const rarity = computeRunicRarity(item);
  const baseCtx = {
    trigger: isCritical ? "onCrit" : "onHit",
    item,
    actor: attacker,
    ownerToken: tokenFor(attacker, swing.scene ?? sceneOf(hitTargets[0])) ?? null,
    isCritical,
    msg: null,
    die: getRarityDie(rarity),
    rarity,
    combo: getActiveComboMerged(runes),
    runes,
    ...(swing.picked ? { picked: swing.picked } : {}),
    ...(swing.seen ? { seen: swing.seen } : {})
  };

  const rider = riderTokenId ? hitTargets.find(t => t.id === riderTokenId) : null;
  const recipients = rider ? [rider] : hitTargets;

  // a swing that missed should apply nothing and say nothing
  if (!recipients.length) {
    if (nothingTargeted && cardsMode()) await postSwing(defs, item, baseCtx, swing);
    else if (nothingTargeted) await narrateUntargeted(defs, item, baseCtx);
    return;
  }
  if (recipients.length > 1 && cardsMode() && !swing.picked) {
    await postSwing(defs, item, { ...baseCtx, struck: recipients.length }, { scene: swing.scene, thrown: swing.thrown, hits: recipients });
    return;
  }

  for (const targetToken of recipients) {
    await dispatchDefs(defs, item, { ...baseCtx, targetToken, targetActor: targetToken.actor });
  }
}

async function postSwing(defs, item, ctx, { total, sheetless, scene, thrown, hits }) {
  await dispatchDefs(defs.filter(def => !needsTarget(def)), item, ctx);
  // game.combat follows the viewed scene, not this one
  const fight = combatOn(scene ?? sceneOf(ctx.ownerToken));
  const waiting = defs.filter(def => needsTarget(def) && triggerMatches(def.trigger, ctx) && checkUseLimit(def, ctx.actor, fight));
  if (!waiting.length) return;
  const def = { id: "swing", name: item.name, trigger: ctx.trigger, save: null, uses: null, actions: [] };
  const limits = Object.fromEntries(waiting.filter(d => d.uses?.per).map(d => [d.id, d.uses.per]));
  const swing = { total: total ?? null, waiting: waiting.map(d => d.id), limits, sheetless: sheetless ?? [], ...(thrown ? { thrown: true } : {}),
    ...(hits ? { hits: hits.map(token => creatureRef(token, token.actor)) } : {}) };
  await runRune(occurrence("swing", def, item, ctx, { swing }), { ctx, holder: ctx.actor });
}

async function dispatchArmorReactions(attacker, defenderToken, item, thrown, seen) {
  for (const armor of getEquippedRunicArmors(defenderToken.actor)) await armorReaction(attacker, defenderToken, item, armor, thrown, seen);
}

async function armorReaction(attacker, defenderToken, item, armor, thrown, seen) {
  const defenderActor = defenderToken.actor;
  if (thrown || getAttackCategory(item) !== "melee") return;

  const runes = getActiveRuneSlots(armor);
  if (!runes.length) return;

  const ctx = {
    trigger: "whenStruck",
    seen,
    item: armor,
    actor: defenderActor,
    ownerToken: defenderToken,
    attackerActor: attacker,
    attackerToken: tokenFor(attacker, sceneOf(defenderToken)) ?? null,
    targetToken: tokenFor(attacker, sceneOf(defenderToken)) ?? null,
    isCritical: false,
    die: getRarityDie(computeRunicRarity(armor)),
    rarity: computeRunicRarity(armor),
    combo: getActiveComboMerged(runes),
    runes
  };
  const defs = getOrderedActiveDefs(armor, "armor", runes).filter(d => d.trigger === "whenStruck");
  await dispatchDefs(defs, armor, ctx);
}

async function dispatchWeaponMiss(attacker, missToken, item, seen) {
  const category = getItemCategory(item);
  if (category !== "melee" && category !== "ranged") return;
  if (!item.flags?.[MODULE_ID] || !meetsRequirements(item)) return;
  const runes = getActiveRuneSlots(item);
  if (!runes.length) return;
  const defs = getOrderedActiveDefs(item, category, runes).filter(d => d.trigger === "onMiss");
  if (!defs.length) return;
  const ctx = {
    trigger: "onMiss",
    seen,
    item,
    actor: attacker,
    ownerToken: tokenFor(attacker, sceneOf(missToken)) ?? null,
    targetToken: missToken,
    targetActor: missToken.actor,
    isCritical: false,
    die: getRarityDie(computeRunicRarity(item)),
    rarity: computeRunicRarity(item),
    combo: getActiveComboMerged(runes),
    runes
  };
  await dispatchDefs(defs, item, ctx);
}

async function dispatchArmorMissed(attacker, defenderToken, item, thrown, seen) {
  for (const armor of getEquippedRunicArmors(defenderToken.actor)) await armorMissed(attacker, defenderToken, item, armor, thrown, seen);
}

async function armorMissed(attacker, defenderToken, item, armor, thrown, seen) {
  if (thrown || getAttackCategory(item) !== "melee") return;
  const defenderActor = defenderToken.actor;
  const runes = getActiveRuneSlots(armor);
  if (!runes.length) return;
  const defs = getOrderedActiveDefs(armor, "armor", runes).filter(d => d.trigger === "whenMissed");
  if (!defs.length) return;
  const attackerToken = tokenFor(attacker, sceneOf(defenderToken)) ?? null;
  const ctx = {
    trigger: "whenMissed",
    seen,
    item: armor,
    actor: defenderActor,
    ownerToken: defenderToken,
    attackerActor: attacker,
    attackerToken,
    targetToken: attackerToken,
    isCritical: false,
    die: getRarityDie(computeRunicRarity(armor)),
    rarity: computeRunicRarity(armor),
    combo: getActiveComboMerged(runes),
    runes
  };
  await dispatchDefs(defs, armor, ctx);
}

const _lastHitBy = new Map();
const LAST_HIT_MAX_AGE_MS = 60000;
// a macro can reuse one options object across calls
const _hpBefore = new WeakMap();
const _hpLeft = new Map();
const HP_LEFT_KEPT = 200;
let _damageCalls = 0;

function recordLastHit(targetActor, item, fight) {
  if (!targetActor || !item) return;
  _lastHitBy.set(creatureKey(targetActor), { itemUuid: item.uuid, ts: Date.now(), combat: fight?.id ?? null, round: fight?.round, turn: fight?.turn });
}

function stillLastHit(entry, fight) {
  if (entry.combat) return fight?.id === entry.combat && fight.round === entry.round && fight.turn === entry.turn;
  return Date.now() - entry.ts <= LAST_HIT_MAX_AGE_MS;
}

function damageSource(options) {
  if (damageFrom.has(options)) return damageFrom.get(options);
  const message = options?.originatingMessage ?? options?.origin;
  return message?.getAssociatedItem?.()?.uuid ?? null;
}

function noteHpBefore(actor, amount, _updates, options) {
  const hp = actor.system?.attributes?.hp;
  if (!hp || !options || typeof options !== "object") return;
  if (!_hpBefore.has(options)) _hpBefore.set(options, new Map());
  const calls = _hpBefore.get(options);
  const key = creatureKey(actor);
  calls.set(key, [...(calls.get(key) ?? []), { hp: hp.value, maxHP: hp.effectiveMax ?? hp.max, amount, call: ++_damageCalls }]);
}

// dnd5e fires this hook even after a refused update
function hpChange(actor, amount, options) {
  const key = creatureKey(actor);
  const calls = options && typeof options === "object" ? _hpBefore.get(options) : null;
  const notes = calls?.get(key) ?? [];
  const at = notes.findLastIndex(note => note.amount === amount);
  const [noted] = notes.splice(at < 0 ? -1 : at, 1);
  if (calls?.get(key)?.length === 0) calls.delete(key);
  const hpAfter = actor.system?.attributes?.hp?.value;
  const left = _hpLeft.get(key);
  _hpLeft.delete(key);
  _hpLeft.set(key, { hp: hpAfter, call: ++_damageCalls });
  if (_hpLeft.size > HP_LEFT_KEPT) _hpLeft.delete(_hpLeft.keys().next().value);
  if (!noted) return null;
  return { hp: left?.call > noted.call ? left.hp : noted.hp, maxHP: noted.maxHP, hpAfter };
}

async function onDamageApplied(actor, amount, options) {
  const change = hpChange(actor, amount, options);
  if (!change) return;
  const kill = change.hp > 0 && change.hpAfter <= 0 ? reportKill(actor, options) : null;
  reportHalfHp(actor, change);
  await kill;
}

function reportKill(actor, options) {
  const payload = { type: "killed", actorUuid: actor.uuid, source: damageSource(options) };
  if (game.users?.activeGM === game.user) return creditKill(payload);
  if (game.users?.activeGM) game.socket.emit(`module.${MODULE_ID}`, payload);
}

async function creditKill({ actorUuid, source }) {
  const actor = await fromUuid(actorUuid).catch(() => null);
  if (!actor) return;
  const key = creatureKey(actor);
  const entry = _lastHitBy.get(key);
  _lastHitBy.delete(key);
  const itemUuid = source ?? (entry && stillLastHit(entry, combatOn(sceneOfActor(actor))) ? entry.itemUuid : null);
  if (!itemUuid) return;
  const item = await fromUuid(itemUuid).catch(() => null);
  const killer = item?.actor;
  if (!item || !killer || !meetsRequirements(item)) return;
  const category = getItemCategory(item);
  if (category !== "melee" && category !== "ranged") return;
  const runes = getActiveRuneSlots(item);
  const defs = getOrderedActiveDefs(item, category, runes).filter(d => d.trigger === "onKill");
  if (!defs.length) return;
  const scene = sceneOfActor(actor);
  const ctx = {
    trigger: "onKill",
    item,
    actor: killer,
    ownerToken: tokenFor(killer, scene) ?? null,
    targetToken: tokenFor(actor, scene) ?? null,
    targetActor: actor,
    isCritical: false,
    die: getRarityDie(computeRunicRarity(item)),
    rarity: computeRunicRarity(item),
    combo: getActiveComboMerged(runes),
    runes
  };
  await dispatchDefs(defs, item, ctx);
}

export async function processGuardiansRush(attacker, item, targets, thrown, seen) {
  const allyToken = targets[0];
  const scene = sceneOf(allyToken);
  const combat = combatOn(scene);
  if (!combat) return;
  if (thrown || getAttackCategory(item) !== "melee") return;

  const allyActor = allyToken?.actor;
  if (!allyActor) return;

  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor || creatureKey(actor) === creatureKey(allyActor)) continue;

    const armor = getEquippedRunicArmors(actor).find(a => getActiveRuneSlots(a).includes("vanguard"));
    if (!armor) continue;

    const armorRunes = getActiveRuneSlots(armor);

    const combo = getActiveComboMerged(armorRunes);
    const isFreeAction = combo?.id === "morrains-resolve";

    const used = actor.getFlag(MODULE_ID, "guardianRushUsed");
    if (isFreeAction ? used === combat.round : used) continue;

    const defenderToken = tokenFor(actor, scene);
    if (!defenderToken) continue;
    if (!areAllies(defenderToken, allyToken)) continue;

    const dist = measureDist(defenderToken, allyToken);
    if (dist > actorSpeedInSceneUnits(actor, "walk", scene)) continue;

    const ctx = {
      trigger: "allyStruck",
      seen,
      combo,
      item: armor,
      actor,
      ownerToken: defenderToken,
      targetToken: allyToken,
      targetActor: allyActor,
      attackerActor: attacker,
      attackerToken: tokenFor(attacker, scene) ?? null
    };
    await runRune(occurrence("vanguard", getCoreDefById("vanguard"), armor, ctx, { free: isFreeAction }), { ctx, holder: actor });
  }
}

async function dispatchAllyStruckDefs(attacker, item, allyToken, thrown, seen) {
  const combat = combatOn(sceneOf(allyToken));
  if (!combat || thrown || getAttackCategory(item) !== "melee") return;
  const allyActor = allyToken?.actor;
  if (!allyActor) return;

  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor || creatureKey(actor) === creatureKey(allyActor)) continue;
    for (const armor of getEquippedRunicArmors(actor)) await allyStruckFor(attacker, allyToken, actor, armor, seen);
  }
}

async function allyStruckFor(attacker, allyToken, actor, armor, seen) {
  const allyActor = allyToken.actor;
  const runes = getActiveRuneSlots(armor);
  if (!runes.length) return;
  const defs = getOrderedActiveDefs(armor, "armor", runes).filter(d =>
    d.trigger === "allyStruck" && !d.actions?.some(a => a.type === "scripted")
  );
  if (!defs.length) return;

  const wearerToken = tokenFor(actor, sceneOf(allyToken));
  if (!wearerToken) return;
  if (!areAllies(wearerToken, allyToken)) return;

  const ctx = {
    trigger: "allyStruck",
    seen,
    item: armor,
    actor,
    ownerToken: wearerToken,
    attackerActor: attacker,
    attackerToken: tokenFor(attacker, sceneOf(allyToken)) ?? null,
    targetToken: allyToken,
    targetActor: allyActor,
    isCritical: false,
    die: getRarityDie(computeRunicRarity(armor)),
    rarity: computeRunicRarity(armor),
    combo: getActiveComboMerged(runes),
    runes
  };
  await dispatchDefs(defs, armor, ctx);
}

const _halfHpQueue = new Map();

const halfHpArmors = actor => getEquippedRunicArmors(actor).filter(armor =>
  getOrderedActiveDefs(armor, "armor", getActiveRuneSlots(armor)).some(d => d.trigger === "halfHp"));

function reportHalfHp(actor, change) {
  if (!halfHpArmors(actor).length) return;
  if (game.users?.activeGM === game.user) return halfHpReactions(actor, change);
  if (game.users?.activeGM) game.socket.emit(`module.${MODULE_ID}`, { type: "halfHp", actorUuid: actor.uuid, ...change });
  else tellNoGm();
}

async function halfHpFrom({ actorUuid, hp, maxHP, hpAfter }) {
  const actor = await fromUuid(actorUuid).catch(() => null);
  if (actor) halfHpReactions(actor, { hp, maxHP, hpAfter });
}

// healing before the damage update saves gets overwritten
function halfHpReactions(actor, change) {
  const key = actor.uuid;
  const run = (_halfHpQueue.get(key) ?? Promise.resolve()).then(async () => {
    for (const armor of halfHpArmors(actor)) await armorHalfHp(actor, change, armor);
  }).catch(err => console.warn(`[${MODULE_ID}] half HP reaction failed`, err));
  _halfHpQueue.set(key, run);
  run.finally(() => { if (_halfHpQueue.get(key) === run) _halfHpQueue.delete(key); });
}

async function armorHalfHp(actor, { hp, maxHP, hpAfter }, armor) {
  const runes = getActiveRuneSlots(armor);
  if (!runes.length) return;
  const rarity = computeRunicRarity(armor);
  const die = getRarityDie(rarity);

  const ctx = {
    trigger: "halfHp",
    item: armor,
    actor,
    ownerToken: tokenFor(actor, sceneOfActor(actor)) ?? null,
    hp, maxHP, hpAfter, bloodied: bloodiedAt(maxHP, actor.system.attributes?.hp),
    isCritical: false,
    die,
    rarity,
    combo: getActiveComboMerged(runes),
    runes
  };

  const crossed = hp > ctx.bloodied && hpAfter <= ctx.bloodied;
  const defs = getOrderedActiveDefs(armor, "armor", runes).filter(d =>
    d.trigger === "halfHp" && (crossed || d.actions?.some(a => a.type === "scripted"))
  );
  await dispatchDefs(defs, armor, ctx);
}

const scenesOf = combat => new Set([combat.scene, ...Array.from(combat.combatants, member => sceneOfMember(combat, member))].filter(Boolean));

function everyoneAt(combat) {
  const actors = new Set(Array.from(combat.combatants, c => c.actor).filter(Boolean));
  for (const scene of scenesOf(combat)) {
    for (const token of tokensOn(scene)) if (token.actor) actors.add(token.actor);
  }
  return [...actors];
}

// v12 and v13 left timed effects running through 1.4
export async function endLeftoverEffects() {
  const fighting = new Set(game.combats.filter(combat => combat.started).flatMap(everyoneAt));
  const copies = game.scenes.contents.flatMap(scene => scene.tokens.filter(t => !t.actorLink && t.delta?._source?.effects?.length).map(t => t.actor));
  const actors = [...game.actors, ...copies].filter(actor => actor && !fighting.has(actor));
  await expireOwnEffects(actors, { combatOver: true });
  for (const effect of keptAfterCombat(actors)) {
    await effect.update({ disabled: true }).catch(err => console.warn(`[${MODULE_ID}] couldn't switch off ${effect.name}`, err));
  }
}

// Previous Turn fires the same hook as Next Turn
function steppedBack(prior, current) {
  if (!Number.isFinite(prior?.round) || !Number.isFinite(current?.round)) return false;
  if (current.round !== prior.round) return current.round < prior.round;
  return Number.isFinite(prior.turn) && Number.isFinite(current.turn) && current.turn < prior.turn;
}

async function onCombatTurnStart(combat, prior, current) {
  // Active GM executes effects when occurs
  if (game.users?.activeGM !== game.user) return;
  const combatant = current?.combatantId ? combat.combatants.get(current.combatantId) : combat.combatant;
  const actor = combatant?.actor;

  const fighters = everyoneAt(combat);
  await expireOwnEffects(fighters, { combat });
  await releaseRuneLights(overdueCoreEffects(fighters, combat));
  if (steppedBack(prior, current)) return;

  const scene = sceneOfMember(combat, combatant);
  const priorMember = prior?.combatantId ? combat.combatants.get(prior.combatantId) : null;
  const priorActor = priorMember?.actor ?? null;
  const priorToken = tokenFor(priorActor, sceneOfMember(combat, priorMember)) ?? null;
  if (priorToken) await dispatchActorItemRunes(priorActor, priorToken, "turnEnd");

  if (!actor) return;

  const ashcloudTemplates = cloudsOn(scene).filter(t =>
    t.document.flags?.[MODULE_ID]?.clusterEffect === "ashcloud"
  );
  const token = tokenFor(actor, scene);
  for (const template of ashcloudTemplates) {
    const tFlags = template.document.flags?.[MODULE_ID] ?? {};
    if (await countDownCloud(template)) continue;

    let center = template.center;
    if (tFlags.blightField) {
      const blightedToken = cloudCreature(scene, tFlags.blightedToken, tFlags.blightedActorId);
      if (blightedToken) {
        center = centerOf(blightedToken);
        if (template.center.x !== center.x || template.center.y !== center.y) {
          await moveCircle(template.document, center.x, center.y);
        }
      }
    }
    if (!token || measureDist(token, center) > template.distance) continue;

    await cloudTurn(template, token);
  }

  if (token) {
    await tickRuneClouds(token);
    await dispatchActorItemRunes(actor, token, "turnStart");
  }

  for (const combatant of priorToken ? combat.combatants : []) {
    const blightedActor = combatant.actor;
    if (!blightedActor) continue;

    const sources = blightedActor.effects.filter(e => e.active !== false && !ranOut(e, combat) && (
      e.flags?.[MODULE_ID]?.effectKey === "wasteblight" || e.flags?.[MODULE_ID]?.contagionDie
    ) && stillCarries(blightedActor, e));
    if (!sources.length) continue;

    const blightedToken = tokenFor(blightedActor, sceneOfMember(combat, combatant));
    if (!blightedToken) continue;

    for (const source of sources) {
      const sFlags = source.flags[MODULE_ID];
      const isCore = sFlags.effectKey === "wasteblight";
      const damageDie = isCore ? sFlags.damageDie : sFlags.contagionDie;
      if (!damageDie) continue;
      const dc = isCore ? WASTEBLIGHT_CONTAGION_DC : (sFlags.contagionDc ?? WASTEBLIGHT_CONTAGION_DC);
      const ability = isCore ? "con" : (sFlags.contagionAbility ?? "con");
      const status = isCore ? "poisoned" : (sFlags.contagionStatus ?? "poisoned");
      // Spread Wasteblight only to enemies
      const affects = isCore ? "enemies" : (sFlags.contagionAffects ?? "all");
      const bearerSide = isCore ? undefined : sFlags.contagionSide;
      const matchesAffects = t => {
        if (affects !== "enemies" && affects !== "allies") return true;
        if (bearerSide === undefined) return affects === "enemies" ? areAllies(blightedToken, t) : areEnemies(blightedToken, t);
        const side = tokenSide(t);
        if (bearerSide === null || side === null) return false;
        return (affects === "allies") === (side === bearerSide);
      };
      const adjacentTokens = [priorToken].filter(t =>
        t.actor && t.id !== blightedToken.id &&
        matchesAffects(t) &&
        withinFeet(blightedToken, t, 5)
      );

      for (const adjToken of adjacentTokens) {
        if (adjToken.actor.effects.some(e => e.statuses?.has(status))) continue;
        await contagionReaches(source, blightedToken, adjToken, { core: isCore, die: damageDie, dc, ability, status, type: isCore ? null : sFlags.contagionType ?? null });
      }
    }
  }
}

// dnd5e leaves out statuses the creature is immune to
function stillCarries(actor, effect) {
  const flags = effect.flags[MODULE_ID];
  const needs = flags.effectKey === "wasteblight" ? "poisoned" : flags.contagionWhile;
  return !needs || actor.statuses.has(needs);
}

async function dispatchActorItemRunes(actor, token, trigger) {
  for (const item of actor.items) {
    if (!item.flags?.[MODULE_ID]) continue;
    const category = getItemCategory(item);
    if (!category || !meetsRequirements(item)) continue;
    const runes = getActiveRuneSlots(item);
    if (!runes.length) continue;
    const defs = getOrderedActiveDefs(item, category, runes).filter(d => d.trigger === trigger);
    if (!defs.length) continue;
    const ctx = {
      trigger,
      item,
      actor,
      ownerToken: token,
      isCritical: false,
      die: getRarityDie(computeRunicRarity(item)),
      rarity: computeRunicRarity(item),
      combo: getActiveComboMerged(runes),
      runes
    };
    await dispatchDefs(defs, item, ctx);
  }
}

async function onCombatStart(combat) {
  if (game.users?.activeGM === game.user) return beginCombat(combat);
  // core calls this hook only for whoever began the combat
  if (game.user.isGM && game.users?.activeGM) game.socket.emit(`module.${MODULE_ID}`, { type: "combatStarted", combatId: combat.id });
}

async function beginCombat(combat) {
  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor) continue;
    // a per-combat allowance must reset here. deleteCombat by itself misses a tracker left standing
    await actor.unsetFlag(MODULE_ID, "guardianRushUsed");
    await actor.unsetFlag(MODULE_ID, "stonewardenUsed");
    await actor.unsetFlag(MODULE_ID, "wardpulseRound");
    await clearUseLimits(actor, "combat");
    const token = tokenFor(actor, sceneOfMember(combat, combatant));
    if (!token) continue;
    await dispatchActorItemRunes(actor, token, "combatStart");
  }
}

function emitOrExecuteRuneTrigger(payload) {
  if (game.users?.activeGM === game.user) return executeRuneTrigger(payload);
  if (game.users?.activeGM) game.socket.emit(`module.${MODULE_ID}`, payload);
  else tellNoGm();
}

async function executeRuneTrigger({ trigger, actorUuid, sceneId }) {
  const actor = await fromUuid(actorUuid).catch(() => null);
  if (!actor) return;
  const token = tokenFor(actor, sceneById(sceneId));
  if (!token) return;
  await dispatchActorItemRunes(actor, token, trigger);
}

function actorHasTriggerRunes(actor, trigger) {
  for (const item of actor.items) {
    if (!item.flags?.[MODULE_ID]) continue;
    const category = getItemCategory(item);
    if (!category || !meetsRequirements(item)) continue;
    const runes = getActiveRuneSlots(item);
    if (!runes.length) continue;
    if (getOrderedActiveDefs(item, category, runes).some(d => d.trigger === trigger)) return true;
  }
  return false;
}

async function onPostUseActivity(activity) {
  const actor = activity?.actor;
  if (!actor || activity?.item?.type !== "spell") return;
  if (!actorHasTriggerRunes(actor, "onSpellCast")) return;
  await emitOrExecuteRuneTrigger({ type: "runeTrigger", trigger: "onSpellCast", actorUuid: actor.uuid, sceneId: canvas?.scene?.id ?? null });
}

async function onEndConcentration(actor) {
  if (!actor || !actorHasTriggerRunes(actor, "concBreak")) return;
  await emitOrExecuteRuneTrigger({ type: "runeTrigger", trigger: "concBreak", actorUuid: actor.uuid, sceneId: canvas?.scene?.id ?? null });
}

const PROXIMITY_RADIUS = 10;
const _proximityWithin = new Map();

async function onUpdateTokenProximity(tokenDoc, change) {
  if (game.users?.activeGM !== game.user) return;
  if (change?.x === undefined && change?.y === undefined) return;
  const mover = tokenOfDocument(tokenDoc);
  if (!mover?.actor) return;
  const fight = combatOn(tokenDoc.parent);

  for (const wearerToken of tokensOn(tokenDoc.parent)) {
    if (!wearerToken.actor || wearerToken.id === mover.id) continue;
    if (!areEnemies(wearerToken, mover)) continue;

    const triggered = getEquippedRunicArmors(wearerToken.actor).map(armor => {
      const runes = getActiveRuneSlots(armor);
      return { armor, runes, defs: getOrderedActiveDefs(armor, "armor", runes).filter(d => d.trigger === "proximity") };
    }).filter(t => t.defs.length);
    if (!triggered.length) continue;

    const key = `${wearerToken.id}:${mover.id}`;
    const within = withinFeet(wearerToken, mover, PROXIMITY_RADIUS);
    const wasWithin = _proximityWithin.get(key) === true;
    _proximityWithin.set(key, within);
    if (!within || wasWithin) continue;
    if (!fight?.started || !fight.combatants.some(member => member.actor === wearerToken.actor)) continue;

    for (const { armor, runes, defs } of triggered) {
      const ctx = {
        trigger: "proximity",
        item: armor,
        actor: wearerToken.actor,
        ownerToken: wearerToken,
        attackerToken: mover,
        attackerActor: mover.actor,
        targetToken: mover,
        isCritical: false,
        die: getRarityDie(computeRunicRarity(armor)),
        rarity: computeRunicRarity(armor),
        combo: getActiveComboMerged(runes),
        runes
      };
      await dispatchDefs(defs, armor, ctx);
    }
  }
}

async function onDeleteCombat(combat) {
  if (game.users?.activeGM !== game.user) return;

  // keyed by token pairs and not actor ids
  _proximityWithin.clear();

  const fought = everyoneAt(combat);
  await expireOwnEffects(fought, { combatOver: true });
  await releaseRuneLights(keptAfterCombat(fought));

  for (const scene of scenesOf(combat)) {
    for (const cloud of cloudsOn(scene)) {
      if (!cloud.document.flags?.[MODULE_ID]?.clusterEffect) continue;
      await cloud.document.delete().catch(() => {});
    }
  }

  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor) continue;
    await actor.unsetFlag(MODULE_ID, "guardianRushUsed");
    await actor.unsetFlag(MODULE_ID, "stonewardenUsed");
    await actor.unsetFlag(MODULE_ID, "wardpulseRound");
    await clearUseLimits(actor, "combat");
  }
}

async function onRestCompleted(actor, result, config) {
  await actor.unsetFlag(MODULE_ID, "ashenmantleUsed");
  await actor.unsetFlag(MODULE_ID, "stonewardenUsed");
  await actor.unsetFlag(MODULE_ID, "guardianRushUsed");
  await clearUseLimits(actor, "rest");
  await recoverKeptGrants(actor, config);
}

function onDeleteActiveEffect(effect, options) {
  if (game.users?.activeGM !== game.user) return;
  if (options?.[MODULE_ID]?.keepLight) return;
  onEngineEffectEnded(effect);
}

async function onUpdateActiveEffect(effect, changes) {
  if (game.users?.activeGM !== game.user) return;
  if (!("disabled" in (changes ?? {})) && !foundry.utils.hasProperty(changes ?? {}, "duration.expired")) return;
  if (effect.active === false) {
    proneOn.delete(effect);
    return onEngineEffectEnded(effect);
  }
  onEngineEffectResumed(effect);
  await wentProne(effect, false);
}

async function onCreateActiveEffect(effect) {
  if (game.users?.activeGM !== game.user) return;
  await wentProne(effect, true);
}

const isProneEffect = effect => effect.statuses?.has?.("prone") || effect.name === "Prone";
const proneOn = new WeakSet();

async function wentProne(effect, made) {
  const actor = effect.parent;
  if (actor?.documentName !== "Actor" || !isProneEffect(effect) || effect.active === false || proneOn.has(effect)) return;
  proneOn.add(effect);
  const own = [...actor.effects.values()], at = own.indexOf(effect);
  // batched effects all exist before their create hooks run
  const already = [...actor.allApplicableEffects()].some(other => other !== effect && other.active !== false && isProneEffect(other)
    && (!made || other.parent !== actor || own.indexOf(other) < at));
  if (already) return;

  for (const armor of getEquippedRunicArmors(actor)) await armorProne(actor, armor);
}

async function armorProne(actor, armor) {
  const runes = getActiveRuneSlots(armor);
  const proneDefs = getOrderedActiveDefs(armor, "armor", runes).filter(d =>
    d.trigger === "whenProne" && !d.actions?.some(a => a.type === "scripted")
  );
  if (proneDefs.length) {
    const token = tokenFor(actor, sceneOfActor(actor));
    if (token) {
      await dispatchDefs(proneDefs, armor, {
        trigger: "whenProne",
        item: armor,
        actor,
        ownerToken: token,
        isCritical: false,
        die: getRarityDie(computeRunicRarity(armor)),
        rarity: computeRunicRarity(armor),
        combo: getActiveComboMerged(runes),
        runes
      });
    }
  }

  if (!runes.includes("stonewarden")) return;
  if (actor.getFlag(MODULE_ID, "stonewardenUsed")) return;

  const hp = actor.system.attributes.hp.value;
  const maxHP = actor.system.attributes.hp.effectiveMax ?? actor.system.attributes.hp.max;
  if (hp > bloodiedAt(maxHP, actor.system.attributes.hp)) return;

  const ctx = { trigger: "whenProne", item: armor, actor, ownerToken: tokenFor(actor, sceneOfActor(actor)) ?? null, die: getRarityDie(computeRunicRarity(armor)) };
  await runRune(occurrence("stonewardenProne", getCoreDefById("stonewarden"), armor, ctx), { ctx, holder: actor });
}
