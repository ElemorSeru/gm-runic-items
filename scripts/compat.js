const RUNIC_ID = "gm-runic-items";

function coreExpires(effect) {
  return typeof effect.duration?.expired === "boolean";
}

// v12 and v13 use the viewed combat for durations
function remainingIn(effect, combat) {
  const d = effect.duration ?? {};
  if (!Number.isFinite(combat?.round) || (d.combat && d.combat !== combat.id)) return d.remaining;
  const time = (round, turn, nTurns) => Math.max(round || 0, 0) + Math.max(nTurns === undefined ? (turn || 0) : Math.min(turn || 0, nTurns), 0) / 100;
  const current = time(combat.round, combat.turn);
  const start = time(d.startRound, d.startTurn, combat.turns?.length || 1);
  const length = time(d.rounds, d.turns);
  if (current <= start) return length;
  return Math.max(Math.round((start + length - current) * 100) / 100, 0);
}

// Times Up ends nothing while its switch is off
function timesUpEnds() {
  if (!game.modules?.get("times-up")?.active) return false;
  return !game.settings.settings.has("times-up.TimesUpEnabled") || game.settings.get("times-up", "TimesUpEnabled") !== false;
}

// 14.369 reads game.combat from the tracker once it redraws
export function viewedCombat() {
  return ui.combat ? game.combats.viewed : game.combat ?? null;
}

export function ranOut(effect, combat = viewedCombat()) {
  if (coreExpires(effect)) return effect.duration.expired;
  if (!(effect.duration?.rounds || effect.duration?.turns)) return false;
  const left = remainingIn(effect, combat);
  return Number.isFinite(left) && left <= 0;
}

export async function expireOwnEffects(actors, { combatOver = false, combat = null } = {}) {
  if (timesUpEnds()) return;
  for (const actor of new Set(actors)) {
    const updates = actor.effects.filter(e => {
      if (!e.flags?.[RUNIC_ID] || e.disabled || !e.isTemporary || coreExpires(e)) return false;
      if (!(e.duration?.rounds || e.duration?.turns)) return false;
      return combatOver || (remainingIn(e, combat) <= 0);
    }).map(e => ({ _id: e.id, disabled: true }));
    if (!updates.length) continue;
    try {
      await actor.updateEmbeddedDocuments("ActiveEffect", updates);
    } catch (err) {
      console.warn(`[${RUNIC_ID}] expiry skipped an effect that was already gone`, err);
    }
  }
}

export function runeDamageRoll(formula, { critical = false, damage = null } = {}) {
  // dnd5e's Apply Damage menu reads these from any roll
  const dealt = damage ? { ...(damage.type ? { type: damage.type } : {}), properties: ["mgc"] } : {};
  const DamageRoll = CONFIG.Dice?.DamageRoll;
  if (!critical || !DamageRoll) return new Roll(formula, {}, dealt);
  const setting = key => (game.settings.settings.has(`dnd5e.${key}`) ? game.settings.get("dnd5e", key) : false);
  return new DamageRoll(formula, {}, { ...dealt, isCritical: true, critical: { multiplyNumeric: setting("criticalDamageModifiers"), powerfulCritical: setting("criticalDamageMaxDice") } });
}

// dnd5e puts its own damage tray on a DamageRoll's message
export const withoutDamageTray = roll => (roll.constructor === Roll ? roll : Roll.fromData({ ...roll.toJSON(), class: "Roll" }));

// v13+ counts movement against the creature's allowance for this turn
const FORCED_MOVE = "runicForced";

export function registerForcedMovement() {
  const actions = globalThis.CONFIG?.Token?.movement?.actions;
  if (!actions || FORCED_MOVE in actions) return;
  actions[FORCED_MOVE] = {
    label: `${RUNIC_ID}.movement.forced`,
    icon: "fa-solid fa-person-walking-arrow-right",
    order: 9,
    canSelect: () => false,
    deriveTerrainDifficulty: () => 1,
    getCostFunction: () => () => 0
  };
}

// dnd5e 5 movement automation stops at hostile creatures
export async function moveAlong(doc, route, { blink = false, forced = false } = {}) {
  const end = route.at(-1);
  if (typeof doc.move !== "function") {
    await doc.update({ x: end.x, y: end.y });
    return { x: doc._source.x, y: doc._source.y };
  }
  const before = doc.movement.id;
  const spots = [];
  const hook = Hooks.on("updateToken", token => {
    if (token === doc) spots.push({ id: doc.movement.id, chain: doc.movement.chain, self: !!doc.movement.user?.isSelf, x: doc._source.x, y: doc._source.y });
  });
  try {
    const pushed = forced && globalThis.CONFIG?.Token?.movement?.actions?.[FORCED_MOVE];
    await doc.move(blink ? [{ x: end.x, y: end.y, action: "displace" }] : pushed ? route.map(at => ({ ...at, action: FORCED_MOVE })) : route);
    const mine = spots.find(spot => spot.id !== before && spot.self)?.id;
    if (!mine) return null;
    const ours = move => move.id === mine || (move.chain ?? []).includes(mine);
    // a Region can pause a move and v13 saves it in parts
    for (let drawing = 0; doc.parent?.tokens?.get(doc.id) === doc && ours(doc.movement) && !["completed", "stopped"].includes(doc.movement.state);) {
      drawing = doc.movement.state === "paused" ? 0 : drawing + 100;
      if (drawing > 30000) break;
      await new Promise(r => setTimeout(r, 100));
    }
    const last = spots.filter(ours).at(-1);
    return last ? { x: last.x, y: last.y } : null;
  } finally {
    Hooks.off("updateToken", hook);
  }
}

// v14 keeps round effects after combat so end their side effects
export function keptAfterCombat(actors) {
  if (timesUpEnds()) return [];
  const combatTimed = d => (d && "units" in d ? ["rounds", "turns"].includes(d.units) && Number.isFinite(d.value) : !!(d?.rounds || d?.turns));
  return [...new Set(actors)].flatMap(actor => actor.effects.filter(e => e.flags?.[RUNIC_ID] && !e.disabled && e.active !== false
    && coreExpires(e) && combatTimed(e._source?.duration ?? e.duration)));
}

// v14 can skip disabling a spent effect
export function overdueCoreEffects(actors, combat) {
  if (timesUpEnds()) return [];
  return [...new Set(actors)].flatMap(actor => actor.effects.filter(e => {
    if (!e.flags?.[RUNIC_ID] || e.disabled || e.active === false || !coreExpires(e) || e.duration.expired) return false;
    const remaining = (e.updateDuration?.({ combat }) ?? e.duration).remaining;
    return Number.isFinite(remaining) && remaining <= 0 && !!e.isExpiryEvent?.(e.duration.expiry, { combat });
  }));
}

// 14.361 keeps deleted effects in its expiry registry
export function forgetDeletedEffect(effect) {
  foundry.documents?.ActiveEffect?.registry?.delete?.(effect);
}

export function privateMode(message) {
  const modern = !!CONFIG.ChatMessage?.modes;
  if (message.blind) return modern ? "blind" : "blindroll";
  if (message.whisper?.length) return modern ? "gm" : "gmroll";
  return null;
}

export function rollVisibility(message) {
  const modern = !!CONFIG.ChatMessage?.modes;
  const mode = privateMode(message) ?? game.settings.get("core", modern ? "messageMode" : "rollMode");
  return modern ? { messageMode: mode } : { rollMode: mode };
}

// Midiqol only decides hits while its hit check is on
export function midiChecksHits() {
  if (!game.modules.get("midi-qol")?.active) return false;
  const mode = game.settings.get("midi-qol", "ConfigSettings")?.autoCheckHit;
  return !!mode && mode !== "none";
}

export const midiTokens = list => Array.from(list ?? [], entry => entry?.object ?? entry).filter(Boolean);

// v14 turned templates into regions with their own permission
export function templatesAreRegions() {
  return "REGION_CREATE" in CONST.USER_PERMISSIONS;
}

export function canPlaceTemplates() {
  return game.user.can(templatesAreRegions() ? "REGION_CREATE" : "TEMPLATE_CREATE");
}

export function placeCircle(scene, { x, y, distance, color, name, flags, level }) {
  if (!templatesAreRegions()) return scene.createEmbeddedDocuments("MeasuredTemplate", [{ t: "circle", user: game.user.id, x, y, distance, fillColor: color, flags }]);
  const { NONE, OWNER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  return scene.createEmbeddedDocuments("Region", [{
    name,
    color,
    shapes: [{ type: "circle", x: Math.round(x), y: Math.round(y), radius: distance * (scene.grid.size / scene.grid.distance) }],
    elevation: { bottom: 0, top: null },
    visibility: CONST.REGION_VISIBILITY.ALWAYS,
    highlightMode: "coverage",
    displayMeasurements: true,
    ownership: { default: NONE, [game.user.id]: OWNER },
    ...(level ? { levels: [level] } : {}),
    flags
  }]);
}

export function moveCircle(doc, x, y) {
  if (doc.documentName !== "Region") return doc.update({ x, y });
  const shapes = doc.shapes.map((s, i) => ({ ...(s.toObject?.() ?? s), ...(i === 0 ? { x, y } : {}) }));
  return doc.update({ shapes });
}

export function dnd5eVersionAtLeast(major, minor = 0, patch = 0) {
  const parts = String(game.system?.version ?? "0").split(".").map(n => parseInt(n, 10) || 0);
  const a = parts[0] ?? 0, b = parts[1] ?? 0, c = parts[2] ?? 0;
  if (a !== major) return a > major;
  if (b !== minor) return b > minor;
  return c >= patch;
}

const midiChange = key => ({ key, type: "override", value: "1", priority: 20 });

// v12 and v13 store modes as numbers instead
const LEGACY_MODES = { custom: 0, multiply: 1, add: 2, downgrade: 3, upgrade: 4, override: 5 };
const LEGACY_TYPES = Object.fromEntries(Object.entries(LEGACY_MODES).map(([type, mode]) => [mode, type]));

// v14 migrated JSON values handling
function parseChangeValue(value) {
  if (typeof value !== "string" || value === "") return value;
  try {
    return parseChangeValue(JSON.parse(value));
  } catch {
    return value;
  }
}

export function toEffectData(data) {
  const { changes: topChanges, duration, system, ...rest } = data;
  const { changes: systemChanges, ...systemRest } = system ?? {};
  const changes = topChanges ?? systemChanges ?? [];
  const rounds = duration?.rounds ?? (duration?.units === "rounds" ? duration.value : null);
  const out = { ...rest };
  if (CONST.ACTIVE_EFFECT_CHANGE_TYPES) {
    out.system = {
      ...systemRest,
      changes: changes.map(c => ({
        key: c.key,
        type: c.type ?? LEGACY_TYPES[c.mode] ?? `custom.${c.mode}`,
        value: parseChangeValue(c.value),
        priority: c.priority
      }))
    };
    // v14 fills start from the running combat
    if (rounds != null) out.duration = { value: rounds, units: "rounds" };
    else if (duration) out.duration = duration;
    const fight = duration?.combat ? game.combats.get(duration.combat) : null;
    const start = fight ? CONFIG.ActiveEffect?.documentClass?.getEffectStart?.(fight) : null;
    if (fight && duration.combatant) {
      out.start = { ...(start ?? { combat: fight.id, time: game.time?.worldTime ?? 0 }), combatant: duration.combatant,
        initiative: fight.combatants.get(duration.combatant)?.initiative ?? null, round: duration.startRound, turn: duration.startTurn };
    } else if (start) out.start = start;
    return out;
  }
  if (Object.keys(systemRest).length) out.system = systemRest;
  out.changes = changes.map(c => ({
    key: c.key,
    mode: c.mode ?? LEGACY_MODES[c.type] ?? LEGACY_MODES.custom,
    value: typeof c.value === "string" ? c.value : JSON.stringify(c.value),
    priority: c.priority
  }));
  if (rounds != null) {
    out.duration = { rounds, startRound: duration?.startRound ?? game.combat?.round ?? 0 };
    if (duration?.startTurn != null) out.duration.startTurn = duration.startTurn;
  } else if (duration) out.duration = duration;
  return out;
}

export function effectChanges(effect) {
  return Array.isArray(effect?.system?.changes) ? effect.system.changes : (effect?.changes ?? []);
}

// dnd5e 6 moved speeds under movement.speeds
function hasSpeedsField(actor) {
  const movement = actor?.system?.attributes?.movement;
  if (movement) return !!movement.speeds && typeof movement.speeds === "object";
  return !!CONFIG.Actor?.dataModels?.character?.schema?.getField?.("attributes.movement.speeds");
}

export function speedKey(actor, type = "walk") {
  return hasSpeedsField(actor) ? `system.attributes.movement.speeds.${type}` : `system.attributes.movement.${type}`;
}

const AC_KEYS = ["system.attributes.ac.bonus", "system.attributes.ac.flat", "system.attributes.ac.override"];

// Flat AC skips bonuses. Dnd5e 6 stores it as override
export function acKey(actor) {
  const ac = actor?._source?.system?.attributes?.ac ?? {};
  if (Number.isFinite(ac.override)) return "system.attributes.ac.override";
  if (ac.calc === "flat" && Number.isFinite(ac.flat)) return "system.attributes.ac.flat";
  return "system.attributes.ac.bonus";
}

async function moveAcChanges(actor) {
  const key = acKey(actor);
  for (const effect of [...(actor.effects ?? [])]) {
    if (!effect.flags?.[RUNIC_ID]) continue;
    const changes = effectChanges(effect);
    if (!changes.some(c => AC_KEYS.includes(c.key) && c.key !== key)) continue;
    const moved = changes.map(c => (AC_KEYS.includes(c.key) ? { ...c, key } : c));
    try {
      await effect.update(Array.isArray(effect.system?.changes) ? { "system.changes": moved } : { changes: moved });
    } catch (err) {
      if (actor.effects.has(effect.id)) console.error(`[${RUNIC_ID}] couldn't move the AC change of ${effect.name}`, err);
    }
  }
}

const acPasses = new Map();

export function rekeyAc(actor) {
  const id = actor.uuid;
  const pass = (acPasses.get(id) ?? Promise.resolve()).then(() => moveAcChanges(actor));
  acPasses.set(id, pass);
  return pass.finally(() => {
    if (acPasses.get(id) === pass) acPasses.delete(id);
  });
}

export function registerAcModes() {
  Hooks.on("updateActor", (actor, changes) => {
    if (game.users?.activeGM !== game.user) return;
    const ac = foundry.utils.getProperty(changes, "system.attributes.ac");
    if (ac && ["calc", "flat", "override"].some(k => k in ac)) rekeyAc(actor);
  });
}

export function movementSpeed(actor, type = "walk") {
  const movement = actor?.system?.attributes?.movement;
  return movement?.speeds?.[type] ?? movement?.[type];
}

const zeroValue = value => (typeof value === "number" ? value === 0 : String(value ?? "").trim() !== "" && Number(value) === 0);

function holdsSpeed(effect, conditions) {
  if ([...(effect.statuses ?? [])].some(status => conditions.has(status))) return true;
  return effectChanges(effect).some(change => {
    const key = String(change.key ?? "");
    if (!key.startsWith("system.attributes.movement.") || !zeroValue(change.value)) return false;
    const type = change.type ?? LEGACY_TYPES[change.mode];
    // DAE takes a custom 0 on movement.all
    return ["override", "downgrade", "multiply"].includes(type) || (type === "custom" && key.endsWith(".all"));
  });
}

export function unheldSpeeds(actor, types) {
  const read = () => Object.fromEntries(types.map(type => [type, movementSpeed(actor, type)]));
  const conditions = CONFIG.DND5E?.conditionEffects ?? {};
  const stopping = new Set([...(conditions.noMovement ?? []), ...(conditions.crawl ?? [])]);
  const holds = [...actor.allApplicableEffects()].filter(effect => effect.active && holdsSpeed(effect, stopping));
  if (!holds.length) return read();
  for (const effect of holds) Object.defineProperty(effect, "active", { value: false, configurable: true });
  try {
    actor.reset();
    return read();
  } finally {
    for (const effect of holds) delete effect.active;
    actor.reset();
  }
}

const CHECK_MODE = /^system\.abilities\.(\w+)\.check\.roll\.mode$/;

function checkMode(actor, ability) {
  let mode = 0;
  for (const effect of actor?.appliedEffects ?? []) {
    if (!effect.flags?.[RUNIC_ID] || ranOut(effect)) continue;
    for (const change of effectChanges(effect)) if (CHECK_MODE.exec(change.key)?.[1] === ability) mode += Number(change.value) || 0;
  }
  return Math.sign(mode);
}

// before dnd5e 5.1 nothing reads a check's roll mode
export function registerCheckModes() {
  if (dnd5eVersionAtLeast(5, 1) || game.modules?.get("midi-qol")?.active) return;
  const initiativeOf = actor => actor?.system?.attributes?.init?.ability || CONFIG.DND5E?.defaultAbilities?.initiative || "dex";
  Hooks.on("dnd5e.preRollAbilityCheckV2", config => {
    const ability = config.ability ?? (config.hookNames?.includes("initiativeDialog") ? initiativeOf(config.subject) : null);
    const mode = ability ? checkMode(config.subject, ability) : 0;
    if (!mode) return;
    for (const roll of config.rolls ?? []) {
      roll.options ??= {};
      roll.options[mode > 0 ? "advantage" : "disadvantage"] = true;
    }
  });
  Hooks.on("dnd5e.preConfigureInitiative", (actor, config) => {
    const mode = checkMode(actor, initiativeOf(actor));
    if (!mode) return;
    const options = config.options ??= {};
    options[mode > 0 ? "advantage" : "disadvantage"] = true;
    const ADV = CONFIG.Dice?.D20Roll?.ADV_MODE;
    if (!ADV) return;
    const advantage = options.advantage || options.advantageMode === ADV.ADVANTAGE;
    const disadvantage = options.disadvantage || options.advantageMode === ADV.DISADVANTAGE;
    options.advantageMode = advantage === disadvantage ? ADV.NORMAL : advantage ? ADV.ADVANTAGE : ADV.DISADVANTAGE;
  });
}

// midiqol 13.0.18 switched to used/max counters
export function midiUsesActionCounters() {
  const midi = globalThis.game?.modules?.get?.("midi-qol");
  if (!midi?.active) return true;
  const [a, b, c] = String(midi.version ?? "").replace(/^[^\d]*/, "").split(".").map(n => parseInt(n, 10));
  if (!Number.isFinite(a)) return true;
  if (a !== 13) return a > 13;
  if ((b || 0) !== 0) return (b || 0) > 0;
  return (c || 0) >= 18;
}

export function midiDenyBonusChanges() {
  return [midiChange(midiUsesActionCounters()
    ? "flags.midi-qol.actions.bonusActionsUsed"
    : "flags.midi-qol.actions.bonus")];
}

export function midiDenyReactionChanges() {
  return [midiChange(midiUsesActionCounters()
    ? "flags.midi-qol.actions.reactionsUsed"
    : "flags.midi-qol.actions.reaction")];
}

// midi 13.0.38 renamed the key so write both
export function midiDisadvCheckChanges() {
  return [
    midiChange("flags.midi-qol.disadvantage.ability.check.all"),
    midiChange("flags.midi-qol.disadvantage.check.all")
  ];
}

export function everyWindow(selector) {
  return foundry.applications?.detached?.querySelectorAll?.(selector) ?? [...document.querySelectorAll(selector)];
}

export function chatRenderHook() {
  return foundry.applications?.sidebar?.tabs?.ChatLog ? "renderChatMessageHTML" : "renderChatMessage";
}

// v12 FilePicker isn't on globalThis so handle that
export function resolveFilePicker() {
  return foundry.applications?.apps?.FilePicker?.implementation
    ?? foundry.applications?.apps?.FilePicker
    ?? (typeof FilePicker !== "undefined" ? FilePicker : null);
}
