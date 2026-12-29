import { getCustomRunes, getRuneDef, saveCustomRune } from "./rune-store.js";
import { markRunicWeapons } from "./magic-weapons.js";
import { endLeftoverEffects } from "./combat-effects.js";

const MODULE_ID = "gm-runic-items";

export const WORLD_DATA_VERSION = 3;

const POWER_KEYS = ["power-0", "power-1", "power-2"];

function checkItemRuneFlags(item, warnings) {
  const flags = item.flags?.[MODULE_ID];
  if (!flags) return;
  for (const key of POWER_KEYS) {
    const runeId = flags[key];
    if (!runeId) continue;
    if (!getRuneDef(runeId)) {
      warnings.push(`${item.name ?? item.id} (${key}): rune "${runeId}" not found in the core registry or custom runes`);
    }
  }
}

function* iterateCandidateItems() {
  for (const actor of game.actors ?? []) {
    for (const item of actor.items) {
      if (item.type === "equipment" || item.type === "weapon") yield item;
    }
  }
  for (const item of game.items ?? []) {
    if (item.type === "equipment" || item.type === "weapon") yield item;
  }
}

// 1.2 saved damage runes as "takes undefined fire damage"
async function fixRuneText() {
  const broken = getCustomRunes().filter(d => /\bundefined\b/.test(d.description ?? ""));
  if (!broken.length) return;
  const { buildDescription, stateFromDef } = await import("./runeforge-app.js");
  for (const def of broken) {
    await saveCustomRune({ ...foundry.utils.deepClone(def), description: buildDescription(stateFromDef(def)) })
      .catch(err => console.warn(`[${MODULE_ID}] couldn't rewrite the text of ${def.name}`, err));
  }
}

export async function runWorldDataCheck() {
  if (!game.user?.isGM || game.users?.activeGM !== game.user) return;

  const stored = game.settings.get(MODULE_ID, "worldDataVersion") ?? 0;
  if (stored >= WORLD_DATA_VERSION) return;

  if (stored < 1) {
    const warnings = [];
    for (const item of iterateCandidateItems()) {
      checkItemRuneFlags(item, warnings);
    }

    if (warnings.length) {
      console.warn(`[${MODULE_ID}] world data check found ${warnings.length} unresolved rune reference(s):`);
      for (const w of warnings) console.warn(`[${MODULE_ID}]   ${w}`);
      ui.notifications.warn(game.i18n.format(`${MODULE_ID}.migration.warnFound`, { count: warnings.length }));
    } else {
      console.log(`[${MODULE_ID}] world data check: no unresolved rune references found.`);
    }
  }
  let reached = WORLD_DATA_VERSION;
  if (stored < 2 && !(await markRunicWeapons())) {
    reached = 1;
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.migration.magicalMissed`));
  }

  if (stored < 3) {
    await fixRuneText();
    await endLeftoverEffects();
  }

  if (reached > stored) await game.settings.set(MODULE_ID, "worldDataVersion", reached);
}
