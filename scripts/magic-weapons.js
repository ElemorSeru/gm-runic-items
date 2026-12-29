import { computeRunicRarity, meetsRequirements } from "./utils.js";

const MODULE_ID = "gm-runic-items";
const MARK = "madeMagical";

const inscribed = flags => computeRunicRarity({ flags: { [MODULE_ID]: flags ?? {} } }) !== "Common";
const canBeMagical = item => item.type === "weapon" && CONFIG.DND5E?.validProperties?.weapon?.has?.("mgc") === true;
const propertiesOf = data => [...(data?.system?.properties ?? [])];
// v14 turns "-=" keys into ForcedDeletion before preUpdate
const deleted = value => !!foundry.data?.operators?.ForcedDeletion && value instanceof foundry.data.operators.ForcedDeletion;

function flagsAfter(own, update) {
  const after = { ...own };
  for (const [key, value] of Object.entries(update)) {
    if (key.startsWith("-=")) delete after[key.slice(2)];
    else if (deleted(value)) delete after[key];
    else after[key] = value;
  }
  return after;
}

// dnd5e only applies a magic bonus while the weapon is Magical
function hasOwnBonus(item) {
  const bonus = item._source.system?.magicalBonus;
  return bonus !== null && bonus !== undefined && bonus !== "" && Number(bonus) !== 0;
}

function onPreCreateItem(item) {
  const flags = item._source.flags?.[MODULE_ID];
  if (!canBeMagical(item) || !flags || flags[MARK] != null || !inscribed(flags)) return;
  const properties = propertiesOf(item._source);
  if (properties.includes("mgc")) return;
  item.updateSource({ "system.properties": [...properties, "mgc"], [`flags.${MODULE_ID}.${MARK}`]: true });
}

function onPreUpdateItem(item, changes) {
  if (!canBeMagical(item)) return;
  const own = item._source.flags?.[MODULE_ID] ?? {};
  const stripped = !!changes.flags && (`-=${MODULE_ID}` in changes.flags || deleted(changes.flags[MODULE_ID]));
  const update = stripped ? null : changes.flags?.[MODULE_ID];
  const mark = own[MARK];
  const had = propertiesOf(item._source).includes("mgc");
  const properties = changes.system && "properties" in changes.system ? propertiesOf(changes) : propertiesOf(item._source);
  const before = inscribed(own);

  if (properties.includes("mgc") !== had && !(update && MARK in update)) {
    if (before || mark != null) foundry.utils.setProperty(changes, `flags.${MODULE_ID}.${MARK}`, false);
    return;
  }

  const after = !stripped && inscribed(update ? flagsAfter(own, update) : own);
  if (!before && after && mark !== false && !properties.includes("mgc")) {
    foundry.utils.setProperty(changes, "system.properties", [...properties, "mgc"]);
    foundry.utils.setProperty(changes, `flags.${MODULE_ID}.${MARK}`, true);
  } else if (before && !after && mark === true) {
    if (!hasOwnBonus(item)) foundry.utils.setProperty(changes, "system.properties", properties.filter(p => p !== "mgc"));
    if (!stripped) foundry.utils.setProperty(changes, `flags.${MODULE_ID}.${MARK}`, null);
  }
}

const unmarked = items => items.filter(item => {
  const flags = item._source.flags?.[MODULE_ID];
  return canBeMagical(item) && flags && flags[MARK] == null && inscribed(flags) && !propertiesOf(item._source).includes("mgc");
}).map(item => ({ _id: item.id, "system.properties": [...propertiesOf(item._source), "mgc"], [`flags.${MODULE_ID}.${MARK}`]: true }));

const unlinkedActors = scene => scene.tokens.contents.filter(t => !t.actorLink && t.actor).map(t => t.actor);

async function markAll(where, updates, write) {
  if (!updates.length) return { marked: 0, missed: 0 };
  try {
    // another module's hook can reject an item update
    const done = await write(updates);
    return { marked: done.length, missed: updates.length - done.length };
  } catch (err) {
    console.error(`[${MODULE_ID}] couldn't mark runic weapons as Magical: ${where}`, err);
    return { marked: 0, missed: updates.length };
  }
}

const markOn = actor => markAll(actor.name, unmarked(actor.items), updates => actor.updateEmbeddedDocuments("Item", updates));

export async function markRunicWeapons() {
  let marked = 0, missed = 0;
  const unattuned = [];
  const add = result => { marked += result.marked; missed += result.missed; };
  for (const actor of [...game.actors, ...game.scenes.contents.flatMap(unlinkedActors)]) {
    const working = actor.items.filter(item => canBeMagical(item) && meetsRequirements(item));
    add(await markOn(actor));
    // dnd5e 5.0+ ignores weapon attunement unless it's Magical
    unattuned.push(...working.filter(item => !meetsRequirements(item)).map(item => `${item.name} (${actor.name})`));
  }
  add(await markAll("Items directory", unmarked(game.items), updates => CONFIG.Item.documentClass.updateDocuments(updates)));
  if (marked) console.log(`[${MODULE_ID}] marked ${marked} runic weapon(s) as Magical`);
  if (unattuned.length) {
    const names = unattuned.slice(0, 8).join(", ") + (unattuned.length > 8 ? ", ..." : "");
    ui.notifications.warn(game.i18n.format(`${MODULE_ID}.migration.attuneFirst`, { names }), { permanent: true });
  }
  return missed === 0;
}

function onPreCreateActor(actor) {
  for (const item of actor.items) onPreCreateItem(item);
}

function asActiveGm(fn) {
  return (...args) => {
    if (game.users?.activeGM === game.user) fn(...args);
  };
}

export function registerMagicWeapons() {
  Hooks.on("preCreateItem", onPreCreateItem);
  Hooks.on("preUpdateItem", onPreUpdateItem);
  Hooks.on("preCreateActor", onPreCreateActor);
  // Import Data and adventures replace documents without the item hooks
  Hooks.on("updateActor", asActiveGm((actor, changes) => {
    if ("items" in changes) markOn(actor);
  }));
  Hooks.on("updateItem", asActiveGm(item => {
    const [update] = unmarked([item]);
    if (update) markAll(item.name, [update], async () => [await item.update(update)].filter(Boolean));
  }));
  Hooks.on("createScene", asActiveGm(scene => unlinkedActors(scene).forEach(markOn)));
  Hooks.on("updateScene", asActiveGm((scene, changes) => {
    if ("tokens" in changes) unlinkedActors(scene).forEach(markOn);
  }));
}
