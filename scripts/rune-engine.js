import { runeText, runeHtml } from "./utils.js";
import { validateRuneDef, formatValidationError } from "./rune-defs.js";
import { getActiveComboMerged, getCustomCombos, getRuneDef } from "./rune-store.js";
import { measureDist } from "./movement.js";
import { ranOut } from "./compat.js";
import { tokenSide, areAllies, areEnemies, resolveRole, cloudBurns, cloudOwner } from "./rune-roles.js";
import { checkUseLimit, useClosed, clearUseLimits, tokenLight, sameLight, lightSources, runeLightHeld, moveOffLevel } from "./rune-ops.js";
import { occurrence, runAutomatic } from "./rune-table.js";
import { RULES, hasScripted } from "./rune-rules.js";
import { cardsMode, postCard } from "./rune-cards.js";
import { sceneOf, sceneOfContext, tokenFor, cloudsOn, combatOn } from "./scene-stage.js";

const MODULE_ID = "gm-runic-items";

const i18n = (key, data) => runeText(`engine.${key}`, data);

function lightTokenDoc(flags) {
  const doc = flags.lightToken ? fromUuidSync(flags.lightToken) : null;
  return doc ?? canvas?.tokens?.get(flags.lightTokenId)?.document ?? null;
}

export function onEngineEffectEnded(effect, ending = [effect]) {
  const flags = effect.flags?.[MODULE_ID];
  if (!flags?.lightPrev || flags.lightReleased) return;
  const doc = lightTokenDoc(flags);
  if (!doc || !runeLightHeld({ flags: effect.flags, active: true }, doc)) return;
  const gone = new Set([effect.id, ...ending.map(e => e.id)]);
  if (lightSources(doc, effect.parent).some(e => !gone.has(e.id) && e.active !== false && !e.disabled && (!e.flags[MODULE_ID].lightReleased || lightJoining.has(e.id)))) return;
  doc.update({ light: flags.lightPrev }).catch(err => console.warn(`[${MODULE_ID}] token light couldn't be restored`, err));
}

export async function releaseRuneLights(effects) {
  const lit = effects.filter(e => e.flags?.[MODULE_ID]?.lightPrev && !e.flags[MODULE_ID].lightReleased);
  for (const effect of lit) onEngineEffectEnded(effect, lit);
  for (const effect of lit) {
    await effect.update({ [`flags.${MODULE_ID}.lightReleased`]: true }).catch(err => console.warn(`[${MODULE_ID}] couldn't mark a light as ended`, err));
  }
}

const lightJoining = new Set();

function sharesLight(effect, doc) {
  const prev = effect.flags[MODULE_ID].lightPrev;
  return lightSources(doc, effect.parent).some(e => e.id !== effect.id && e.active !== false && !e.disabled
    && !e.flags[MODULE_ID].lightReleased && sameLight(e.flags[MODULE_ID].lightPrev, prev));
}

function stillOn(effect) {
  return !!effect.parent?.effects?.has(effect.id) && effect.active !== false;
}

export async function onEngineEffectResumed(effect) {
  const flags = effect.flags?.[MODULE_ID];
  if (!flags?.lightSet || !flags.lightPrev) return;
  const doc = lightTokenDoc(flags);
  if (!doc) return;
  if (sameLight(tokenLight(doc), flags.lightSet)) {
    if (!flags.lightReleased || !sharesLight(effect, doc)) return;
    lightJoining.add(effect.id);
    try {
      await effect.update({ [`flags.${MODULE_ID}.lightReleased`]: false });
      if (!stillOn(effect)) onEngineEffectEnded(effect);
    } catch (err) {
      console.warn(`[${MODULE_ID}] token light couldn't be restored`, err);
    } finally {
      lightJoining.delete(effect.id);
    }
    return;
  }
  if (!sameLight(tokenLight(doc), flags.lightPrev)) return;
  try {
    if (flags.lightReleased) await effect.update({ [`flags.${MODULE_ID}.lightReleased`]: false });
    if (!stillOn(effect)) return;
    await doc.update({ light: flags.lightSet });
    if (!stillOn(effect)) onEngineEffectEnded(effect);
  } catch (err) {
    console.warn(`[${MODULE_ID}] token light couldn't be restored`, err);
  }
}

export function runRune(occ, live) {
  if (cardsMode()) return postCard(occ, live.ctx);
  const byHand = move => postCard({ ...occ, rule: "byHand", move: { ...move, gm: game.user.name, level: moveOffLevel(move.op) } }, live.ctx);
  return runAutomatic(RULES[occ.rule], occ, { ...live, byHand });
}

export async function executeRune(def, item, ctx, opts = {}) {
  // bail cleanly on invalid stored data
  const check = validateRuneDef(def);
  if (!check.ok) {
    console.warn(`[${MODULE_ID}] rune "${def?.name ?? def?.id ?? "?"}" failed validation and was skipped:`, check.errors.map(formatValidationError));
    ui.notifications.warn(runeHtml("engine.misconfigured", { name: def?.name ?? def?.id ?? "?" }));
    return;
  }

  const actor = item?.actor ?? ctx.actor;
  if (!actor) return;
  const fight = combatOn(sceneOfContext(ctx));
  if (ctx.picked ? useClosed(def, actor, ctx.picked, fight) : !checkUseLimit(def, actor, fight)) return;

  const combo = ctx.combo ?? null;
  const skipSave = opts.skipSave === true
    || (combo && Array.isArray(combo.skipSaveFor) && combo.skipSaveFor.includes(def.id));
  const live = skipSave ? { ...ctx, skipSave: true } : ctx;

  for (const action of def.actions ?? []) {
    if (action.type === "scripted" && !hasScripted(action.key)) console.warn(`[${MODULE_ID}] no rule for "${action.key}"; rune "${def.name}" did nothing`);
  }

  await runRune(occurrence("rune", def, item, live), { ctx: live, holder: actor });
}

export function triggerMatches(defTrigger, ctx) {
  if (defTrigger === ctx.trigger) return true;
  return defTrigger === "onHit" && ctx.trigger === "onCrit";
}

export async function dispatchDefs(defs, item, ctx) {
  const comboFired = new Set();
  // hit resolves before crit for combo timing
  const ordered = [...defs].sort((a, b) => Number(a.trigger === "onCrit") - Number(b.trigger === "onCrit"));
  for (const def of ordered) {
    if (!triggerMatches(def.trigger, ctx)) continue;
    await executeRune(def, item, ctx);
    const combo = ctx.combo;
    if (combo && !combo.id?.startsWith?.("custom-combo.")) continue;
    if (combo && combo.runes.includes(def.id) && !comboFired.has(combo.id) && Array.isArray(combo.extraActions) && combo.extraActions.length) {
      comboFired.add(combo.id);
      await executeRune({
        id: combo.id,
        name: combo.name,
        category: def.category,
        color: combo.color,
        glyph: combo.glyph,
        trigger: def.trigger,
        save: null,
        uses: null,
        actions: combo.extraActions
      }, item, ctx);
    }
  }
}

function leftBy(runeId, name) {
  return getRuneDef(runeId) ?? { id: runeId ?? "", name, description: "", trigger: null, save: null, uses: null, actions: [] };
}

const FORGE_EFFECT = /^engine\.(.+)\.(?:brand|contagion)\.\d+$/;

function sourceOf(effect, coreId) {
  const item = effect.origin ? fromUuidSync(effect.origin, { strict: false }) : null;
  const runeId = coreId ?? effect.flags[MODULE_ID].effectKey?.match(FORGE_EFFECT)?.[1];
  return { def: leftBy(runeId, effect.name), item: item?.documentName === "Item" ? item : null };
}

function hitsForBrand(flags, attacker, targetToken) {
  if (!("brandSide" in flags)) return true;
  const token = tokenFor(attacker, sceneOf(targetToken));
  if (flags.brandBy && (token?.document?.uuid === flags.brandBy || attacker.uuid === flags.brandBy)) return true;
  return flags.brandSide !== null && tokenSide(token) === flags.brandSide;
}

export async function brandHits(attacker, targets, isCritical = false, seen = null) {
  for (const targetToken of targets) {
    const brands = (targetToken.actor?.effects ?? []).filter(e => e.active !== false && !ranOut(e) && (
      e.flags?.[MODULE_ID]?.effectKey === "emberbranded" || e.flags?.[MODULE_ID]?.brandDie
    ));
    for (const effect of brands) {
      const flags = effect.flags[MODULE_ID];
      const die = flags.damageDie ?? flags.brandDie;
      if (!die || !hitsForBrand(flags, attacker, targetToken)) continue;
      const core = flags.effectKey === "emberbranded";
      const { def, item } = sourceOf(effect, core ? "emberbrand" : null);
      const ctx = { trigger: "brandTick", actor: attacker, ownerToken: tokenFor(attacker, sceneOf(targetToken)) ?? null, targetToken, targetActor: targetToken.actor, die, isCritical, seen };
      const brand = { core, name: effect.name, type: core ? flags.damageType ?? "fire" : flags.brandType ?? null };
      await runRune(occurrence("brandTick", def, item, ctx, { brand }), { ctx, holder: attacker });
    }
  }
}

export async function cloudTurn(template, token) {
  const flags = template.document.flags?.[MODULE_ID] ?? {};
  const core = flags.clusterEffect === "ashcloud";
  const maker = cloudOwner(sceneOf(token), flags);
  const burns = cloudBurns(token, maker, !core && flags.affects !== "enemies");
  const blight = core && !!flags.blightField;
  if (!burns && !blight) return;
  const owner = maker.token;
  const def = leftBy(core ? "ashcloud" : flags.runeId, flags.runeName ?? "?");
  const item = core ? owner?.actor.items.getName(flags.runeName) ?? null : null;
  const die = flags.damageDie ?? "1d4";
  const ctx = { trigger: "cloudTick", actor: owner?.actor ?? token.actor, ownerToken: owner ?? token, targetToken: token, targetActor: token.actor, die,
    ...(owner ? {} : { wearer: game.actors.get(maker.actorId)?.uuid ?? null }) };
  const cloud = core
    ? { core: true, burns, blight, template: template.document.uuid, die, dc: 14, ability: "con", status: "poisoned", type: "poison" }
    : { burns, die, name: flags.runeName ?? "?", dc: flags.dc ?? 13, ability: flags.ability ?? "con", status: flags.status ?? null, type: flags.damageType ?? null };
  await runRune(occurrence("cloudTick", def, item, ctx, { cloud }), { ctx, holder: ctx.actor });
}

export async function contagionReaches(source, carrier, token, plague) {
  const { def, item } = sourceOf(source, plague.core ? "wasteblight" : null);
  const wielder = item?.actor ?? null;
  const ctx = {
    trigger: "contagionSpread",
    actor: wielder ?? token.actor,
    ownerToken: wielder ? tokenFor(wielder, sceneOf(token)) ?? null : token,
    targetToken: token,
    targetActor: token.actor,
    attackerToken: carrier,
    die: plague.die,
    ...(wielder ? {} : { wearer: null })
  };
  const { die, ...rest } = plague;
  await runRune(occurrence("contagionSpread", def, item, ctx, { plague: { ...rest, name: source.name } }), { ctx, holder: ctx.actor });
}

export async function tickRuneClouds(currentToken) {
  const templates = cloudsOn(sceneOf(currentToken)).filter(t =>
    t.document.flags?.[MODULE_ID]?.clusterEffect === "runeCloud"
  );
  for (const template of templates) {
    if (await countDownCloud(template)) continue;
    if (currentToken && measureDist(currentToken, template.center) <= template.distance) {
      await cloudTurn(template, currentToken);
    }
  }
}

export async function countDownCloud(template) {
  const flags = template.document.flags?.[MODULE_ID] ?? {};
  const round = combatOn(sceneOf(template))?.round ?? 0;
  if (round === flags.lastRound) return false;
  const remaining = (flags.roundsRemaining ?? 3) - 1;
  if (remaining <= 0) {
    await template.document.delete().catch(() => {});
    return true;
  }
  await template.document.update({
    [`flags.${MODULE_ID}.roundsRemaining`]: remaining,
    [`flags.${MODULE_ID}.lastRound`]: round
  });
  return false;
}

export { getActiveComboMerged, getCustomCombos, checkUseLimit, clearUseLimits, tokenSide, areAllies, areEnemies, resolveRole };
