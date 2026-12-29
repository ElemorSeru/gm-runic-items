import { rollSave, runeText, runeHtml, escapeHtml, saveLine } from "./utils.js";
import { runeDamageRoll, privateMode } from "./compat.js";
import { runOp, opReady, readFact, creatureRef, actorOf, moveOffScreen, moveByHand } from "./rune-ops.js";
import { sceneOfContext, tokenFor, tokensOn, combatOn } from "./scene-stage.js";
import { resolveRole } from "./rune-roles.js";
import { ACTION_TYPES } from "./rune-defs.js";
import { RULE_ROLES, ACTION_ROLES } from "./rune-rules.js";

export function occurrence(rule, def, item, ctx, extra = {}) {
  const holder = item?.actor ?? ctx.actor ?? null;
  const scene = sceneOfContext(ctx);
  const ownerToken = ctx.ownerToken ?? tokenFor(ctx.actor, scene) ?? null;
  const fight = combatOn(scene);
  const at = ctx.picked ?? { combat: fight?.id ?? null, round: fight?.round ?? 0, turn: fight?.turn ?? null };
  return {
    v: 1,
    rule,
    def,
    label: def?.cursed && !item?.system?.identified ? runeText("runeforge.cursedName") : def?.name,
    item: { uuid: item?.uuid ?? null, id: item?.id ?? null, name: item?.name ?? "", img: item?.img ?? null },
    owner: creatureRef(ownerToken, ctx.actor ?? holder),
    holder: creatureRef(holder && holder === ctx.actor ? ownerToken : null, holder),
    target: ctx.targetToken || ctx.targetActor ? creatureRef(ctx.targetToken ?? null, ctx.targetActor ?? null) : null,
    attacker: ctx.attackerToken || ctx.attackerActor
      ? creatureRef(ctx.attackerToken ?? null, ctx.attackerActor ?? ctx.attackerToken?.actor ?? null) : null,
    trigger: ctx.trigger ?? null,
    isCritical: !!ctx.isCritical,
    skipSave: !!ctx.skipSave,
    die: ctx.die,
    rarity: ctx.rarity ?? null,
    combo: ctx.combo?.id ?? null,
    runes: ctx.runes ?? [],
    round: at.round,
    turn: at.turn,
    combat: at.combat,
    scene: (scene ?? canvas?.scene)?.id ?? null,
    ...(ctx.picked ? { attack: ctx.picked.attack } : {}),
    ...(ctx.struck ? { struck: ctx.struck } : {}),
    ...(ctx.seen ? { seen: ctx.seen } : {}),
    ...(ctx.maxHP == null ? {} : { half: { hp: ctx.hp, maxHP: ctx.maxHP, hpAfter: ctx.hpAfter, ...(ctx.bloodied == null ? {} : { bloodied: ctx.bloodied }) } }),
    ...extra
  };
}

const roleKey = (role, radius) => `${role}:${radius ?? ""}`;

export function captureRoles(occ, live) {
  const roles = {};
  const want = (role, radius) => {
    roles[roleKey(role, radius)] ??= resolveRole(role, live, radius).map(token => creatureRef(token, token.actor));
  };
  if (occ.def?.save?.who) want(occ.def.save.who);
  for (const action of occ.def?.actions ?? []) {
    if (action.type === "scripted") for (const role of RULE_ROLES[action.key]?.(occ) ?? []) want(...[].concat(role));
    else if (ACTION_ROLES[action.type]) for (const role of ACTION_ROLES[action.type](action)) want(...role);
    else if (!ACTION_TYPES[action.type]?.point) want(action.target, action.radius);
  }
  return roles;
}

async function rollTotal(formula, options) {
  const roll = await runeDamageRoll(formula, options).evaluate();
  return roll.total;
}

function hiddenNames(scene) {
  const names = new Set();
  for (const token of tokensOn(scene)) {
    if (!token.document?.hidden) continue;
    names.add(token.name);
    if (token.actor?.name) names.add(token.actor.name);
  }
  return names;
}

function maskNames(data, names) {
  let masked = null;
  for (const [key, value] of Object.entries(data ?? {})) {
    if (typeof value !== "string" || !names.has(value)) continue;
    masked ??= { ...data };
    masked[key] = runeText("cards.hiddenCreature");
  }
  return masked;
}

const sentence = text => text.charAt(0).toLocaleUpperCase() + text.slice(1);
const gmIds = () => game.users.filter(user => user.isGM).map(user => user.id);

export function audienceOf(seen, actor) {
  if (!seen) return null;
  return game.users.filter(user => user.isGM || (!seen.blind && (seen.users.includes(user.id) || !!actor?.testUserPermission?.(user, "OWNER")))).map(user => user.id);
}

function automaticTable(live) {
  const lines = live.lines ?? [];
  const veiled = live.veiled ??= new Map();
  const receipts = {};
  return {
    async die(key, formula) {
      const total = await rollTotal(formula);
      return { total: async () => total };
    },
    roll: (key, formula, { critical = false } = {}) => rollTotal(formula, { critical }),
    idleRoll: (key, formula) => rollTotal(formula),
    async save(key, who, ability, dc, { flavor }) {
      const seen = live.ctx.seen;
      const wearer = "wearer" in live.ctx ? live.ctx.wearer : live.ctx.actor;
      const total = await rollSave(actorOf(who), ability, dc, saveLine(flavor[0], flavor[1], wearer), seen ? privateMode({ blind: seen.blind, whisper: seen.blind ? [] : [who] }) : null);
      return total >= dc ? "passed" : "failed";
    },
    confirm(key, { dialog }) {
      const content = runeHtml(...dialog.content);
      return foundry.applications.api.DialogV2.confirm({
        classes: ["runic-dialog"],
        position: { width: 400 },
        window: { title: typeof dialog.title === "string" ? dialog.title : runeText(...dialog.title) },
        content: dialog.paragraph ? `<p>${content}</p>` : content,
        rejectClose: false
      });
    },
    async choose(key, list, { title, text }) {
      if (list.length < 2) return list;
      const options = list.map(ref => `<option value="${escapeHtml(ref.key)}">${escapeHtml(ref.name)}</option>`).join("");
      const picked = await foundry.applications.api.DialogV2.wait({
        classes: ["runic-dialog"],
        window: { title: typeof title === "string" ? title : runeText(...title) },
        content: `<p>${runeHtml(...text)}</p><select name="ally" style="width:100%;margin-top:4px">${options}</select>`,
        buttons: [
          { action: "confirm", label: game.i18n.localize("gm-runic-items.common.confirm"), default: true, callback: (event, button) => button.form.elements.ally.value },
          { action: "cancel", label: game.i18n.localize("gm-runic-items.common.cancel"), callback: () => null }
        ],
        rejectClose: false
      });
      return list.filter(ref => ref.key === picked);
    },
    async apply(key, op, { needs, tell, label, labelData } = {}) {
      if (!opReady(needs, receipts)) return null;
      if (moveOffScreen(op)) {
        receipts[key] = moveByHand(op);
        await live.byHand({ op, label, labelData, tell });
      } else receipts[key] = await runOp(op);
      return receipts[key];
    },
    spend: async (key, op) => (op ? runOp(op) : null),
    async each(list, fn) {
      for (const entry of list) await fn(entry);
    },
    who: async (role, radius) => resolveRole(role, live.ctx, radius).map(token => creatureRef(token, token.actor)),
    fact: async (kind, who, key) => readFact(kind, who, key),
    posted: async (kind, who, key) => readFact(kind, who, key),
    flip: async (key, sides) => sides[Math.random() < 0.5 ? 0 : 1],
    report(key, data, by, more = null) {
      const speaker = { actor: by ? actorOf(by) : live.ctx.actor };
      const say = shown => (more ? `${runeHtml(key, shown)} ${runeHtml(...more)}` : runeHtml(key, shown));
      const names = hiddenNames(sceneOfContext(live.ctx));
      const masked = maskNames(data, names);
      const unseen = names.has(speaker.actor?.name);
      const to = audienceOf(live.ctx.seen, speaker.actor);
      if (!masked && !unseen) {
        ChatMessage.create({ speaker, content: say(data), ...(to ? { whisper: to } : {}) });
        return;
      }
      ChatMessage.create({ speaker, content: say(data), whisper: gmIds() });
      const players = to?.filter(id => !gmIds().includes(id));
      if (to && !players.length) return;
      ChatMessage.create({ speaker: unseen ? { alias: sentence(runeText("cards.hiddenCreature")) } : speaker, content: sentence(say(masked ?? data)), ...(to ? { whisper: players } : {}) });
    },
    line(key, data) {
      lines.push(runeHtml(key, data));
      const masked = maskNames(data, hiddenNames(sceneOfContext(live.ctx)));
      if (masked) veiled.set(lines.length - 1, sentence(runeHtml(key, masked)));
    },
    lineCount: () => lines.length,
    post(title, shown = title) {
      if (!lines.length) return;
      const speaker = { actor: live.holder };
      const say = (heading, list) => `<strong>${escapeHtml(heading)}</strong>: ${list.join(" ")}`;
      const unseen = hiddenNames(sceneOfContext(live.ctx)).has(live.holder?.name);
      const to = audienceOf(live.ctx.seen, live.holder);
      if (!veiled.size && !unseen && shown === title) {
        ChatMessage.create({ speaker, content: say(title, lines), ...(to ? { whisper: to } : {}) });
        return;
      }
      ChatMessage.create({ speaker, content: say(title, lines), whisper: gmIds() });
      const players = to?.filter(id => !gmIds().includes(id));
      if (to && !players.length) return;
      ChatMessage.create({ speaker: unseen ? { alias: sentence(runeText("cards.hiddenCreature")) } : speaker, content: say(shown, lines.map((line, i) => veiled.get(i) ?? line)), ...(to ? { whisper: players } : {}) });
    },
    warn(key, data) {
      ui.notifications.warn(runeHtml(key, data));
    },
    tell() {},
    note() {}
  };
}

export function runAutomatic(rule, occ, live) {
  return rule(automaticTable(live), occ);
}

const PENDING = Symbol("runic-step-pending");
const ANY = { step: () => true, formula: () => true, apply: () => true };

export async function replay(rule, occ, records, accepts = ANY, branch = null) {
  const blocks = [];
  let anchor = null;
  let at = null;
  const add = block => blocks.push({ ...block, anchor, parent: at });
  const follows = entry => entry.parent === undefined || entry.parent === at;
  const pick = (kind, key, counts) => {
    const all = [].concat(records[kind]?.[key] ?? []).filter(counts);
    return (branch ? all.find(entry => branch.has(entry.id)) : null) ?? all.filter(follows).at(-1) ?? null;
  };
  const answered = done => {
    anchor = done.message;
    at = done.id;
  };
  const table = {
    die: (key, formula, options) => ({ total: () => table.roll(key, formula, options) }),
    async roll(key, formula, { label, by = occ.owner, critical = false, dtype = null }) {
      const done = pick("roll", key, entry => accepts.step(entry, by) && accepts.formula(entry, formula));
      const ask = { kind: "ask", ask: "roll", key, formula, label, by, ...(critical ? { critical } : {}), ...(dtype ? { dtype } : {}) };
      if (!done) {
        add(ask);
        throw PENDING;
      }
      const again = { ...ask, anchor, parent: at, redo: true };
      answered(done);
      add({ kind: "rolled", key, formula, label, total: done.total, again });
      return done.total;
    },
    async save(key, who, ability, dc) {
      const done = pick("save", key, entry => accepts.step(entry, who));
      const ask = { kind: "ask", ask: "save", key, ability, dc, by: who };
      if (!done) {
        add(ask);
        throw PENDING;
      }
      const again = { ...ask, anchor, parent: at, redo: true };
      answered(done);
      const passed = done.passed ?? done.total >= dc;
      add({ kind: "saved", key, ability, dc, who, total: done.total ?? null, passed, again });
      return passed ? "passed" : "failed";
    },
    async confirm(key, { by, label, until = null }) {
      const done = pick("choice", key, entry => accepts.step(entry, by));
      if (!done) {
        add({ kind: "ask", ask: "choice", key, label, until, by });
        throw PENDING;
      }
      answered(done);
      add({ kind: "chose", key, label, by });
      return true;
    },
    async aim(key, { by, hits = null }) {
      const picks = [];
      for (const entry of [].concat(records.target?.[key] ?? [])) {
        if (accepts.step(entry, by) && entry.times === picks.length) picks.push(entry);
      }
      if (!hits) add({ kind: "ask", ask: "target", key, by, times: picks.length });
      if (hits || picks.length) add({ kind: "aimed", key, by, hits, times: picks.length, picks: picks.map(({ tokens, rider, message }) => ({ tokens, rider, message })) });
      if (!picks.length) throw PENDING;
      return picks.at(-1).tokens;
    },
    async apply(key, op, { label, labelData = null, tell = null, rounds = null, until = null, needs = null, only = null } = {}) {
      const entries = [].concat(records.apply?.[key] ?? []).filter(entry => accepts.apply(entry, op) && follows(entry));
      const finished = entries.filter(entry => !entry.started);
      const done = finished.at(-1) ?? null;
      const claim = entries.slice(entries.indexOf(done) + 1).find(entry => entry.started) ?? null;
      add({ kind: "offer", key, op, label, labelData, tell, rounds, until, needs, only, done: done ? done.receipt ?? {} : null, times: finished.length, claim: claim ? { by: claim.by, stale: claim.stale } : null });
      return done?.receipt;
    },
    async each(list, fn) {
      const start = anchor;
      const from = at;
      let waiting = false;
      for (const entry of list) {
        anchor = start;
        at = from;
        if (list.length > 1 && entry?.name) add({ kind: "heading", name: entry.name });
        try {
          await fn(entry);
        } catch (err) {
          if (err !== PENDING) throw err;
          waiting = true;
        }
      }
      anchor = start;
      at = from;
      if (list.length > 1) add({ kind: "heading", name: null });
      if (waiting) throw PENDING;
    },
    who: async (role, radius) => occ.roles?.[roleKey(role, radius)] ?? [],
    choose: async (key, list) => list,
    idleRoll: async () => 0,
    async fact(kind, who, key) {
      const id = `${kind}:${who?.key}:${key?.key ?? key}`;
      if (occ.facts && id in occ.facts) return occ.facts[id];
      const answer = readFact(kind, who, key);
      if (occ.facts && !Object.isFrozen(occ.facts)) occ.facts[id] = answer;
      return answer;
    },
    async posted(kind, who, key) {
      const id = `${kind}:${who?.key}:${key?.key ?? key}`;
      if (occ.facts && id in occ.facts) return occ.facts[id];
      if (occ.facts && Object.isFrozen(occ.facts)) return null;
      const answer = readFact(kind, who, key);
      if (occ.facts) occ.facts[id] = answer;
      return answer;
    },
    async flip(key, sides) {
      const id = `flip:${key}`;
      if (occ.facts && id in occ.facts) return occ.facts[id];
      const side = sides[Math.random() < 0.5 ? 0 : 1];
      if (occ.facts && !Object.isFrozen(occ.facts)) occ.facts[id] = side;
      return side;
    },
    tell(key, data, secret) {
      add({ kind: "line", key: `cards.${key}`, data, secret: secret ? [`cards.${secret[0]}`, secret[1]] : null });
    },
    warn(key, data) {
      add({ kind: "line", key, data });
    },
    note(key, data) {
      add({ kind: "line", key, data });
    },
    async spend(key, op) {
      if (op) add({ kind: "cost" });
      return null;
    },
    report() {},
    line() {},
    lineCount: () => 0,
    post() {}
  };
  try {
    await rule(table, occ);
  } catch (err) {
    if (err !== PENDING) throw err;
  }
  const taken = new Set(blocks.filter(block => block.only && block.done).map(block => block.only));
  return blocks.filter(block => !block.only || block.done || !taken.has(block.only));
}
