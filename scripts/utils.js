import { measureDist } from "./movement.js";
import { onScreen, sceneBetween } from "./scene-stage.js";
import { RUNE_REGISTRY } from "./rune-registry.js";
import { getCustomRunesByCategory } from "./rune-store.js";
import { movementSpeed } from "./compat.js";

export const MODULE_ICON = "fas fa-hammer";

const ARMOR_AMBIGUOUS_SUBTYPES = ["clothing", "rod", "trinket", "wondrous"];

export function findAttackActivity(item) {
  const acts = item?.system?.activities;
  if (!acts) return null;
  const list = typeof acts.find === "function" ? acts : Object.values(acts);
  return list.find?.(a => a?.type === "attack") ?? null;
}

export function getAttackCategory(item) {
  const attack = findAttackActivity(item);
  const declared = attack?.attack?.type?.value;
  if (declared === "melee") return "melee";
  if (declared === "ranged") return "ranged";

  if (item?.type !== "weapon") return attack ? "melee" : null;

  const sub = item.system?.type?.value ?? "";
  if (sub.endsWith("M") || sub === "improv") return "melee";
  if (sub.endsWith("R") || sub === "siege") return "ranged";

  const legacy = item.system?._source?.actionType ?? item.system?.actionType ?? "";
  if (legacy === "mwak") return "melee";
  if (legacy === "rwak") return "ranged";

  const props = item.system?.properties;
  const thrown = props instanceof Set ? props.has("thr") : props?.thr === true;
  return thrown ? "ranged" : "melee";
}

const hasSlots = item => Object.keys(item.flags?.["gm-runic-items"] ?? {}).some(key => /^((power|emp)-\d|legacy-(feat|spell))$/.test(key));

export function getItemCategory(item) {
  if (item.type === "equipment") {
    const sub = item.system?.type?.value ?? "";
    if (sub === "natural" || sub === "vehicle") return null;

    const plain = sub === "wand" || (ARMOR_AMBIGUOUS_SUBTYPES.includes(sub) && !(Number(item.system?.armor?.value) > 0));
    if (plain && !hasSlots(item)) return null;

    return "armor";
  }

  if (item.type !== "weapon") return null;

  const weaponSub = item.system?.type?.value ?? "";
  if (weaponSub === "natural") return null;

  // dnd5e 4.x activity system
  const activities = item.system?.activities;
  if (activities) {
    const attack = activities.find?.(a => a.type === "attack");
    if (attack) {
      const v = attack.attack?.type?.value;
      if (v === "melee") return "melee";
      if (v === "ranged") return "ranged";
    }
  }

  // subtype options: simpleM / martialM / simpleR / martialR / improv / siege
  if (weaponSub.endsWith("M") || weaponSub === "improv") return "melee";
  if (weaponSub.endsWith("R")) return "ranged";

  // pre-4.x actionType fallback
  const legacy = item.system?._source?.actionType ?? item.system?.actionType ?? "";
  if (legacy === "mwak") return "melee";
  if (legacy === "rwak") return "ranged";

  const props = item.system?.properties;
  const thrown = props instanceof Set ? props.has("thr") : props?.thr === true;
  if (thrown) return "ranged";

  return "melee";
}

export function meetsRequirements(item) {
  const isEquipped = item.system?.equipped ?? false;
  const attunement = item.system?.attunement ?? "";
  const isAttuned = item.system?.attuned ?? false;
  const requiresAttunement = Object.keys(CONFIG?.DND5E?.attunementTypes ?? {}).includes("required")
    && attunement === "required";
  return isEquipped && (!requiresAttunement || isAttuned);
}

export function getRunePool(item) {
  const category = getItemCategory(item);
  if (!category) return [];
  const core = RUNE_REGISTRY[category] ?? [];
  const customs = getCustomRunesByCategory(category).map(d => ({
    id: d.id,
    name: d.name,
    color: d.color,
    glyph: d.glyph,
    glyphMode: d.glyphMode ?? "path",
    glyphView: d.glyphView ?? null,
    cursed: d.cursed === true,
    description: d.description ?? "",
    custom: true
  }));
  return [...core, ...customs];
}

export function getRuneById(id, category) {
  return (RUNE_REGISTRY[category] ?? []).find(r => r.id === id) ?? null;
}

export function rarityFromCounts(powerCount, secondaryCount) {
  const score = (powerCount * 3) + secondaryCount;
  if (score === 0) return "Common";
  if (score <= 3) return "Uncommon";
  if (score <= 7) return "Rare";
  if (score <= 11) return "Very Rare";
  return "Legendary";
}

export function computeRunicRarity(item) {
  const flags = item.flags?.["gm-runic-items"] ?? {};

  const powerCount = [flags["power-0"], flags["power-1"], flags["power-2"]]
    .filter(Boolean).length;

  const secondaryCount = [
    ...Array.from({ length: 5 }, (_, i) => flags[`emp-${i}`]),
    flags["legacy-feat"],
    flags["legacy-spell"]
  ].filter(Boolean).length;

  return rarityFromCounts(powerCount, secondaryCount);
}

export function getRarityDie(rarity) {
  const map = { "Common": "1d4", "Uncommon": "1d4", "Rare": "1d6", "Very Rare": "1d8", "Legendary": "1d10" };
  return map[rarity] ?? "1d4";
}

export function getRarityAcBonus(rarity) {
  const map = { "Common": 0, "Uncommon": 1, "Rare": 1, "Very Rare": 2, "Legendary": 3 };
  return map[rarity] ?? 0;
}

// handlebars helpers moved to foundry.applications.handlebars in v13
export function renderTemplateCompat(path, data) {
  const fn = foundry.applications?.handlebars?.renderTemplate ?? globalThis.renderTemplate;
  return fn(path, data);
}

export function loadTemplatesCompat(paths) {
  const fn = foundry.applications?.handlebars?.loadTemplates ?? globalThis.loadTemplates;
  return fn(paths);
}

// dnd5e 4.1 lacks convertLength so these are 4.4's conversion factors
const FEET_PER_UNIT = { ft: 1, mi: 5280, m: 10 / 3, km: 10000 / 3 };

function dnd5eConvertLength(value, from, to) {
  const convert = globalThis.dnd5e?.utils?.convertLength;
  if (typeof convert !== "function") return FEET_PER_UNIT[from] && FEET_PER_UNIT[to] ? value * FEET_PER_UNIT[from] / FEET_PER_UNIT[to] : value;
  try {
    if (convert.length >= 3) return convert(value, from, to, { strict: false });
    return convert(value, from, { to, strict: false, legacy: false }).value;
  } catch {
    return value;
  }
}

function sceneGridInfo(scene) {
  if (!onScreen(scene)) return { units: scene.grid?.units || "ft", distance: scene.grid?.distance || 5 };
  const units = canvas?.scene?.grid?.units || canvas?.grid?.units || "ft";
  const distance = canvas?.scene?.grid?.distance || canvas?.grid?.distance || 5;
  return { units, distance };
}

export function feetPerGridSquare(scene) {
  const { units, distance } = sceneGridInfo(scene);
  return dnd5eConvertLength(distance, units, "ft") || 5;
}

export function gridSquaresForFeet(feet, scene) {
  const perSquare = feetPerGridSquare(scene);
  if (!perSquare) return 0;
  return Math.max(0, Math.round(feet / perSquare));
}

export function feetToSceneDistance(feet, scene) {
  const { units } = sceneGridInfo(scene);
  return dnd5eConvertLength(feet, "ft", units);
}

export function sceneDistanceToFeet(distance, scene) {
  const { units } = sceneGridInfo(scene);
  return dnd5eConvertLength(distance, units, "ft");
}

function dnd5eDisplayUnitKey() {
  const api = globalThis.dnd5e?.utils;
  if (typeof api?.convertLength !== "function") return "ft";
  try {
    if (typeof api.defaultUnits === "function") return api.defaultUnits("length") || "ft";
    if (game.settings.settings.has("dnd5e.metricLengthUnits") && game.settings.get("dnd5e", "metricLengthUnits")) {
      return CONFIG.DND5E?.defaultUnits?.length?.metric ?? "m";
    }
  } catch {
    // dnd5e < 4.4 doesn't have defaultUnits or metric settings
  }
  return "ft";
}

export function withinFeet(a, b, feet) {
  return measureDist(a, b) <= feetToSceneDistance(feet, sceneBetween(a, b));
}
function actorLengthUnits(actor) {
  const units = actor?.system?.attributes?.movement?.units;
  if (units) return units;
  try {
    const fallback = globalThis.dnd5e?.utils?.defaultUnits;
    if (typeof fallback === "function") return fallback("length") || "ft";
  } catch {
    // dnd5e < 4.4 doesn't have defaultUnits or metric settings so feet is the only unit
  }
  return "ft";
}
export function feetToActorUnits(actor, feet) {
  return dnd5eConvertLength(feet, "ft", actorLengthUnits(actor));
}
export function actorUnitsToFeet(actor, value) {
  return dnd5eConvertLength(value, actorLengthUnits(actor), "ft");
}
export function actorSpeedInSceneUnits(actor, key = "walk", scene) {
  const units = actorLengthUnits(actor);
  const raw = movementSpeed(actor, key) ?? dnd5eConvertLength(30, "ft", units);
  return dnd5eConvertLength(raw, units, sceneGridInfo(scene).units);
}
export function dnd5eDisplayDistance(feet) {
  const unitKey = dnd5eDisplayUnitKey();
  const value = Math.round(dnd5eConvertLength(feet, "ft", unitKey) * 10) / 10;
  const unit = CONFIG.DND5E?.movementUnits?.[unitKey]?.abbreviation ?? unitKey;
  return { value, unit };
}

export function statusLabel(id) {
  const label = CONFIG.statusEffects?.find(s => s.id === id)?.name;
  return label ? game.i18n.localize(label) : id;
}

export function abilityLabel(ability) {
  return CONFIG.DND5E?.abilities?.[ability]?.label ?? ability;
}

export function damageTypeLabel(dtype) {
  const cfg = CONFIG.DND5E?.damageTypes?.[dtype];
  return cfg ? game.i18n.localize(cfg.label ?? cfg) : dtype;
}

// dnd5e 6 gives Bloodied as a percentage
export function bloodiedAt(maxHP, hp = null) {
  if (Number.isFinite(hp?.bloodied)) return maxHP * hp.bloodied / 100;
  const threshold = CONFIG.DND5E?.bloodied?.threshold ?? 0.5;
  return maxHP * (threshold > 1 ? threshold / 100 : threshold);
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function runeHtml(key, data) {
  if (!data) return runeText(key);
  return runeText(key, Object.fromEntries(Object.entries(data).map(([field, value]) => [field, typeof value === "string" ? escapeHtml(value) : value])));
}

// v12 puts a toast on the page as HTML
export function runeNotify(kind, message) {
  ui.notifications[kind](escapeHtml(message));
}

export function runeText(key, data) {
  if (!data) return game.i18n.localize(`gm-runic-items.${key}`);
  const out = { ...data };
  for (const field of ["distance", "penalty", "remaining", "radius"]) {
    if (typeof out[field] !== "number") continue;
    const shown = dnd5eDisplayDistance(out[field]);
    out[field] = shown.value;
    out.unit = shown.unit;
  }
  for (const [field, value] of Object.entries(out)) {
    if (value && typeof value === "object" && "damageType" in value) out[field] = damageTypeLabel(value.damageType);
    if (value && typeof value === "object" && "statusId" in value) out[field] = statusLabel(value.statusId);
    if (value && typeof value === "object" && "ability" in value) out[field] = abilityLabel(value.ability);
    if (value && typeof value === "object" && "text" in value) out[field] = game.i18n.localize(`gm-runic-items.${value.text}`);
  }
  return game.i18n.format(`gm-runic-items.${key}`, out);
}

// Challenge Visibility follows the poster but these saves come from GMs
export function seesDC(wearer) {
  if (game.user.isGM || wearer?.isOwner) return true;
  const rule = game.settings.settings.has("dnd5e.challengeVisibility") ? game.settings.get("dnd5e", "challengeVisibility") : "all";
  return rule === "all" || (rule === "player" && !!wearer?.hasPlayerOwner);
}

export function saveLine(key, data, wearer) {
  const uuid = typeof wearer === "string" ? wearer : wearer?.uuid ?? "";
  return `<span class="runic-save-line" data-full="${escapeHtml(runeText(key, data))}" data-wearer="${escapeHtml(uuid)}">${escapeHtml(runeText(`${key}NoDc`, data))}</span>`;
}

export function showSaveDCs(root) {
  for (const line of root?.querySelectorAll?.(".runic-save-line[data-full]") ?? []) {
    const wearer = line.dataset.wearer ? fromUuidSync(line.dataset.wearer, { strict: false }) : null;
    line.dataset.plain ??= line.textContent;
    line.textContent = seesDC(wearer) ? line.dataset.full : line.dataset.plain;
  }
}

// rollAbilitySave was replaced by rollSavingThrow in dnd5e 4.x
export async function rollSave(actor, ability, dc, flavor, mode = null) {
  let result;
  if (typeof actor.rollSavingThrow === "function") {
    result = await actor.rollSavingThrow({ ability, target: dc }, { configure: false }, { data: { flavor }, ...(mode ? { rollMode: mode } : {}) });
  } else {
    result = await actor.rollAbilitySave(ability, { flavor, targetValue: dc, ...(mode ? { rollMode: mode } : {}) });
  }
  const roll = Array.isArray(result) ? result[0] : result;
  return roll?.total ?? Infinity;
}

export function rollBeatsAC(token, total, critical) {
  // dnd5e has no AC for a creature behind total cover
  if (token.actor?.statuses?.has("coverTotal")) return false;
  const ac = token.actor?.system?.attributes?.ac?.value;
  return critical === true || (ac != null && typeof total === "number" && total >= ac);
}

const _caches = new Map();

export function getCache(key) {
  if (!_caches.has(key)) _caches.set(key, new Set());
  return _caches.get(key);
}

export function withCache(cacheKey, id, ttl, fn) {
  const cache = getCache(cacheKey);
  if (cache.has(id)) return;
  cache.add(id);
  setTimeout(() => cache.delete(id), ttl);
  return fn();
}
