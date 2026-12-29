import { RULES, RULE_COST, heldLine } from "./rune-rules.js";
import { replay, captureRoles, audienceOf } from "./rune-table.js";
import { COMBO_REGISTRY } from "./combo-registry.js";
import { getActiveComboMerged } from "./rune-store.js";
import { runOp, opReady, opSubject, opStage, actorOf, tokenOf, creatureRef, useClosed } from "./rune-ops.js";
import { getCoreDefById, applyDieTokens } from "./rune-defs.js";
import { RUNE_REGISTRY } from "./rune-registry.js";
import { runeText, runeNotify, abilityLabel, rollBeatsAC, escapeHtml as esc, seesDC, showSaveDCs } from "./utils.js";
import { chatRenderHook, canPlaceTemplates, everyWindow, privateMode, rollVisibility, runeDamageRoll, withoutDamageTray } from "./compat.js";
import { tokenOn, combatOn, onOtherLevel } from "./scene-stage.js";

const MODULE_ID = "gm-runic-items";

const text = (key, data) => runeText(`cards.${key}`, data);

const hiddenRef = ref => !!ref?.token && fromUuidSync(ref.token, { strict: false })?.hidden === true;
const publicName = ref => (hiddenRef(ref) ? text("hiddenCreature") : ref.name);
const lead = said => (said.startsWith(text("hiddenCreature")) ? said.charAt(0).toLocaleUpperCase() + said.slice(1) : said);

function veil(value) {
  if (Array.isArray(value)) return value.map(veil);
  if (!value || typeof value !== "object") return value;
  const copy = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, veil(inner)]));
  if (typeof value.token === "string" && "name" in value && hiddenRef(value)) {
    copy.name = copy.actorName = text("hiddenCreature");
    copy.veiled = true;
  }
  return copy;
}

export function cardsMode() {
  return game.settings.get(MODULE_ID, "automationMode") === "cards";
}

const systemSetting = key => (game.settings.settings.has(`dnd5e.${key}`) ? game.settings.get("dnd5e", key) : null);

const conceals = actor => !!actor && !actor.hasPlayerOwner && !!systemSetting("concealItemDescriptions");

const showsDC = card => seesDC(actorOf(card.owner));

const MASK = { name: "runeforge.cursedName", rule: "runeforge.cursedDesc" };

function masked(card) {
  if (!card.def.cursed || game.user.isGM) return false;
  const item = card.item.uuid ? fromUuidSync(card.item.uuid, { strict: false }) : null;
  return !item?.system?.identified;
}

const runeName = card => (masked(card) ? runeText(MASK.name) : card.def.name);
// stored card text reaches players even when a rune is hidden
const storedName = def => (def.cursed ? runeText(MASK.name) : def.name);

function namesDC(def) {
  const dcs = [def.save?.dc, ...(def.actions ?? []).map(action => action.dc)].map(Number).filter(dc => dc > 0);
  return dcs.some(dc => new RegExp(`(?<!\\d)${dc}(?!\\d)`).test(def.description ?? ""));
}

const isSwing = card => card.rule === "swing";

function ruleText(card, withDC) {
  const def = card.def;
  if (isSwing(card)) return text(card.swing.hits ? "swing.pickRule" : "swing.rule");
  if (card.rule === "byHand") return text(card.move.level ? "byHand.ruleLevel" : "byHand.rule", { gm: card.move.gm });
  if (masked(card)) return runeText(MASK.rule);
  let description = def.core ? getCoreDefById(def.id)?.description : def.description;
  if (!withDC && def.core) {
    const rune = Object.values(RUNE_REGISTRY).flat().find(r => r.id === def.id);
    description = rune?.descriptionNoDc ?? description;
  } else if (!withDC && namesDC(def)) return null;
  return applyDieTokens(description, def.actions, card.die);
}

// flavor is HTML so escape names
function triggerLine(card) {
  const name = ref => (ref ? esc(ref.name) : undefined);
  const names = { actor: name(card.owner), target: name(card.target), attacker: name(card.attacker) };
  if (card.trigger === "proximity") names.distance = 10;
  const noTarget = isSwing(card) || (!card.target && ["onHit", "onCrit"].includes(card.trigger));
  if (noTarget) return text(card.struck ? `trigger.${card.trigger}Several` : "trigger.untargeted", names);
  return text(`trigger.${card.trigger}`, names);
}

function cardShell(card) {
  return `<div class="dnd5e2 chat-card runic-card">
  <section class="card-header description collapsible"${card.concealed ? " data-concealed" : ""}>
    <header class="summary">
      <img class="gold-icon" src="${esc(card.item.img ?? "icons/svg/aura.svg")}" alt="${esc(card.item.name)}">
      <div class="name-stacked"><span class="title">${esc(storedName(card.def))}</span><span class="subtitle">${esc(isSwing(card) ? text("swing.subtitle") : card.item.name)}</span></div>
      <i class="fa-solid fa-chevron-down fa-fw"></i>
    </header>
    <section class="details collapsible-content card-content"><div class="wrapper"><p class="runic-card-rule">${esc(card.def.cursed ? runeText(MASK.rule) : ruleText(card, false) ?? "")}</p></div></section>
  </section>
  <div class="runic-card-body"></div>
</div>`;
}

function speakerOf(ref) {
  if (hiddenRef(ref)) return { alias: lead(text("hiddenCreature")) };
  const actor = actorOf(ref);
  const token = ref?.token ? fromUuidSync(ref.token) ?? undefined : undefined;
  return ChatMessage.getSpeaker({ actor, token, alias: token && actor && !actor.isToken ? actor.name : undefined });
}

function storedDef(def) {
  return {
    id: def.id,
    name: def.name,
    color: def.color ?? null,
    core: !!def.core,
    cursed: !!def.cursed,
    description: def.core ? "" : def.description ?? "",
    trigger: def.trigger,
    save: def.save ?? null,
    uses: def.uses ?? null,
    actions: def.actions ?? []
  };
}

export async function postCard(occ, live) {
  const card = { ...occ, id: foundry.utils.randomID(), def: storedDef(occ.def), roles: captureRoles(occ, live), facts: {} };
  card.concealed = conceals(actorOf(card.owner));
  if (!(await replay(RULES[card.rule], card, {})).length) return null;
  if (card.combo && !COMBO_REGISTRY.some(combo => combo.id === card.combo)) {
    const combo = getActiveComboMerged(card.runes ?? []);
    if (combo) card.comboSaid = { name: combo.name, description: combo.description ?? "" };
  }
  const to = audienceOf(card.seen, actorOf(card.owner));
  return ChatMessage.create({
    ...(to ? { whisper: to } : {}),
    speaker: speakerOf(card.owner),
    flavor: lead(triggerLine(veil(card))),
    content: cardShell(card),
    flags: { [MODULE_ID]: { card } }
  });
}

const answers = new Map();
const arrived = new Map();
let indexed = false;

function track(message, since = Date.now()) {
  const card = message.flags?.[MODULE_ID]?.step?.card;
  if (!card) return null;
  if (!answers.has(card)) answers.set(card, new Set());
  answers.get(card).add(message.id);
  if (!arrived.has(message.id)) arrived.set(message.id, since);
  return card;
}

const CLAIM_MS = 15000;
const BEAT_MS = 5000;
const unfinished = message => Date.now() - (arrived.get(message.id) ?? message.timestamp) > CLAIM_MS;
const claimed = message => message.flags?.[MODULE_ID]?.step?.kind === "apply" && message.flags[MODULE_ID].step.state === "started";

function stepsOf(rootId) {
  if (!indexed) {
    for (const message of game.messages) track(message, claimed(message) && message.author?.active ? Date.now() : message.timestamp);
    indexed = true;
  }
  return [...(answers.get(rootId) ?? [])].map(id => game.messages.get(id)).filter(Boolean);
}

function recordsOf(root) {
  const records = { roll: {}, save: {}, choice: {}, apply: {}, target: {} };
  for (const message of stepsOf(root.id).sort((a, b) => a.timestamp - b.timestamp)) {
    const step = message.flags[MODULE_ID].step;
    const bucket = records[step.kind];
    if (!bucket) continue;
    const entry = { message: message.id, id: step.of ?? message.id, author: message.author ?? null };
    if ("parent" in step) entry.parent = step.parent;
    if (step.outcome) {
      const rolled = step.of ? game.messages.get(step.of) : null;
      if (rolled?.rolls?.[0] && rolled.isContentVisible !== false) continue;
      entry.passed = step.outcome === "passed";
    } else if (step.kind === "roll" || step.kind === "save") {
      const roll = message.rolls?.[0];
      if (!roll || message.isContentVisible === false) continue;
      entry.total = roll.total;
      entry.formula = step.formula ?? roll.formula;
    }
    if (step.kind === "target") {
      entry.tokens = game.user.isGM ? step.tokens ?? [] : veil(step.tokens ?? []);
      entry.rider = step.rider ?? null;
      entry.times = step.times ?? 0;
    }
    if (step.kind === "apply") {
      entry.started = step.state === "started";
      entry.receipt = step.receipt ?? {};
      entry.by = message.author?.name ?? "";
      entry.stale = entry.started && unfinished(message);
    }
    (bucket[step.key] ??= []).push(entry);
  }
  return records;
}

const mayAct = (user, doc) => !!user && !!doc && (user.isGM || doc.testUserPermission(user, "OWNER"));

const accepts = {
  step: (entry, by) => mayAct(entry.author, actorOf(by)),
  formula: (entry, formula) => String(entry.formula).replace(/\s/g, "") === String(formula).replace(/\s/g, ""),
  apply: (entry, op) => {
    const subject = opSubject(op);
    return !subject || mayAct(entry.author, subject);
  }
};

const fightOf = card => combatOn(card.scene ? game.scenes.get(card.scene) ?? null : null);

function turnPassed(card) {
  const combat = fightOf(card);
  return !combat || combat.id !== card.combat || combat.round !== card.round || combat.turn !== card.turn;
}

function costClosed(card, cost) {
  const actor = actorOf(cost.who);
  if (!actor) return "used";
  if (cost.op === "flag") return (actor.getFlag(MODULE_ID, cost.key) ?? null) !== cost.value ? null : "used";
  return useClosed({ id: cost.rune, uses: { per: cost.per } }, actor, card, fightOf(card));
}

function swingClosed(root, card) {
  const actor = actorOf(card.holder);
  const limits = card.swing.limits ?? {};
  if (!actor || card.swing.waiting.some(id => !limits[id])) return null;
  const at = { attack: root.id, combat: card.combat, round: card.round };
  const whys = card.swing.waiting.map(id => useClosed({ id, uses: { per: limits[id] } }, actor, at, fightOf(card)));
  if (whys.includes(null)) return null;
  const used = whys.indexOf("used");
  return used < 0 ? "expired" : `used.${limits[card.swing.waiting[used]]}`;
}

function cardState(root, card) {
  if (isSwing(card)) return { per: null, spent: false, closed: swingClosed(root, card) };
  const cost = RULE_COST[card.rule]?.(card) ?? null;
  const per = cost ? cost.per ?? "combat" : null;
  const spent = !!root.flags[MODULE_ID].spent;
  const started = stepsOf(root.id).length > 0;
  const why = cost && !spent && !started ? costClosed(card, cost) : null;
  return { per, spent, closed: !why ? null : why === "expired" ? "expired" : `used.${per}` };
}

const node = (tag, cls, content) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (content != null) el.textContent = content;
  return el;
};
const line = (content, cls = "") => node("p", `runic-card-line ${cls}`.trim(), content);
const small = (content, cls = "") => node("p", `supplement ${cls}`.trim(), content);
const ICONS = { save: "fa-solid fa-shield-heart", roll: "fa-solid fa-dice-d20", choice: "fa-solid fa-bolt", apply: "fa-solid fa-reply-all fa-flip-horizontal", target: "fa-solid fa-bullseye" };

function result(label, total) {
  const row = node("div", "runic-card-result");
  row.append(node("span", "runic-card-result-label", label), node("span", "runic-card-result-total", String(total)));
  return row;
}

function button(label, icon, off, onClick, step) {
  const row = node("div", "card-buttons runic-card-buttons");
  const el = node("button");
  el.type = "button";
  el.disabled = off;
  el.dataset.step = step;
  el.append(node("i", icon), node("span", null, label));
  if (!off) el.addEventListener("click", onClick);
  row.append(el);
  return row;
}

const withReason = (el, reason) => (reason ? [el, small(reason)] : [el]);

const partClass = (element, cls) => (element.classList.contains("dnd5e2") ? cls : `dnd5e2 ${cls}`);

function rollHead(card, subtitle, cls) {
  const img = node("img", "gold-icon");
  img.src = card.item.img ?? "icons/svg/aura.svg";
  img.alt = card.item.name ?? "";
  const names = node("div", "name-stacked");
  names.append(node("span", "title", runeName(card)), node("span", "subtitle", subtitle));
  const summary = node("header", "summary");
  summary.append(img, names);
  const head = node("section", "card-header description");
  head.append(summary);
  const host = node("div", cls);
  host.append(head);
  return host;
}

function followToken(row, ref) {
  let lit = null;
  row.addEventListener("pointerover", event => {
    const token = tokenOf(ref);
    if (!token?.isVisible) return;
    if (!token.controlled) token._onHoverIn(event, { hoverOutOthers: true });
    lit = token;
  });
  row.addEventListener("pointerout", event => {
    lit?._onHoverOut(event);
    lit = null;
  });
  row.addEventListener("click", event => {
    const token = tokenOf(ref);
    if (!token?.actor?.testUserPermission(game.user, "OBSERVER")) return;
    if (token.controlled) return token.release();
    token.control({ releaseOthers: !event.shiftKey });
    canvas.animatePan(token.center);
  });
}

function targetRow(ref, subtitle) {
  const row = node("li", "effect runic-card-target");
  const img = node("img", "gold-icon");
  img.src = (ref.veiled ? null : actorOf(ref)?.img) ?? "icons/svg/mystery-man.svg";
  img.alt = ref.name ?? "";
  const names = node("div", "name-stacked");
  names.append(node("span", "title", lead(ref.name ?? "")));
  if (subtitle) names.append(node("span", "subtitle", subtitle));
  row.append(img, names);
  if (!ref.veiled) followToken(row, ref);
  return row;
}

function mark(row, icon, label, cls, total) {
  const el = node("span", `runic-card-mark ${cls}`, total);
  el.setAttribute("aria-label", label);
  // v12 reads a tooltip as HTML
  el.dataset.tooltip = esc(label);
  el.append(node("i", icon));
  row.append(el);
  row.classList.add("runic-card-done");
  return row;
}

function tray(rows, reasons) {
  const label = node("label", "roboto-upper");
  label.append(node("i", "fas fa-bullseye"), node("span", null, text("targets")), node("i", "fas fa-caret-down"));
  const list = node("menu", "effects unlist");
  list.append(...rows);
  const wrapper = node("div", "wrapper");
  wrapper.append(list, ...reasons.map(reason => small(reason)));
  const content = node("div", "collapsible-content");
  content.append(wrapper);
  // dnd5e's chat listener folds a tray on any click inside it
  content.addEventListener("click", event => event.stopPropagation());
  const el = node("div", "card-tray targets-tray collapsible");
  el.append(label, content);
  return el;
}

function withTrays(items) {
  const out = [];
  let rows = [];
  let reasons = [];
  const close = () => {
    if (rows.length) out.push(tray(rows, reasons));
    rows = [];
    reasons = [];
  };
  for (const item of items) {
    if (item instanceof Node) {
      close();
      out.push(item);
      continue;
    }
    rows.push(item.row);
    for (const why of item.whys ?? []) if (!reasons.includes(why)) reasons.push(why);
  }
  close();
  return out;
}

function foldsAtFirst(el, stamp) {
  if (el.querySelector(".runic-card-target:not(.runic-card-done)")) return false;
  const rule = systemSetting("autoCollapseChatTrays");
  return rule === "always" || (rule === "older" && stamp < Date.now() - 300000);
}

function redraw(host, items, stamp) {
  const trays = () => [...host.querySelectorAll(":scope > .card-tray")];
  const folded = trays().map(el => el.classList.contains("collapsed"));
  host.replaceChildren(...withTrays(items));
  trays().forEach((el, i) => el.classList.toggle("collapsed", folded[i] ?? foldsAtFirst(el, stamp)));
}

function whoCan(doc, name) {
  if (!doc) return text("gone", { name });
  if (doc.isOwner) return null;
  return text((doc.actor ?? doc).hasPlayerOwner ? "ownerOnly" : "gmOnly", { name });
}

function saveLabel(block, ctx) {
  const ability = abilityLabel(block.ability);
  return ctx.dc ? text("savingThrow", { ability, dc: block.dc }) : text("savingThrowNoDc", { ability });
}

function askNodes(block, ctx) {
  const actor = actorOf(block.by);
  const blocked = ctx.state.closed ? text(ctx.state.closed) : whoCan(actor, block.by?.name);
  const click = event => act(ctx.root, block, event, ctx.branch);
  if (block.ask === "save") {
    const label = text("rollSave", { ability: abilityLabel(block.ability) });
    return [button(label, ICONS.save, !!blocked, click, block.key), { row: targetRow(block.by, saveLabel(block, ctx)), whys: blocked ? [blocked] : [] }];
  }
  if (block.ask === "target") {
    const pick = [button(text("button.useTarget"), ICONS.target, !!blocked, click, block.key), small(text("swing.what"), "runic-card-what")];
    return blocked ? [...pick, small(blocked)] : pick;
  }
  if (block.ask === "choice") {
    if (block.until === "turn" && turnPassed(ctx.card)) return [line(text("expired"), "runic-card-notice")];
    return withReason(button(text(`button.${block.label}`), ICONS.choice, !!blocked, click, block.key), blocked);
  }
  return withReason(button(text(`roll.${block.label}`), ICONS.roll, !!blocked, click, block.key), blocked);
}

function told(block) {
  const what = typeof block.tell === "string" ? block.tell : text(...block.tell);
  if (block.until) return block.until.at === "turnEnd" ? text("untilTurnEnd", { what, name: block.until.name }) : text("untilTurnStart", { what, name: block.until.name });
  if (!block.rounds) return what;
  return text(block.rounds === 1 ? "forRound" : "forRounds", { what, rounds: block.rounds });
}

function offerWhy(block, state = null) {
  const op = block.op;
  if (block.claim && !block.claim.stale) return text("applying", { user: block.claim.by });
  if (state?.closed) return text(state.closed);
  const presser = (op.by ?? op.who).name;
  const why = whoCan(opSubject(op), presser);
  if (why) return why;
  const stage = opStage(op);
  const where = (op.who ?? op.at)?.name;
  if (stage === null) return text("gone", { name: where });
  if (stage && !stage.object) return text(onOtherLevel(stage) ? "notOnLevel" : "notHere", { name: where });
  if (op.op === "cloud" && !canPlaceTemplates()) return text("gmOnly", { name: presser });
  return block.needs && !opReady({ ...block.needs, after: null }) ? text(...block.needs.why) : null;
}

function groupItems(group, ctx) {
  const items = [];
  const rows = new Map();
  for (const { offers } of group.changes) {
    const [first] = offers;
    const waiting = offers.filter(block => !block.done);
    const mine = (waiting.length ? waiting : offers).filter(block => !offerWhy(block, ctx.state));
    const what = told(first);
    const label = text(`button.${first.label}`, first.labelData ?? undefined);
    const press = async () => {
      for (const block of mine) await act(ctx.root, block, null, ctx.branch);
    };
    if (waiting.length || mine.length) items.push(button(label, ICONS.apply, !mine.length, press, first.key), small(what, "runic-card-what"));
    const left = offers.find(block => block.claim?.stale);
    if (left) items.push(small(text("unfinished", { user: left.claim.by })));
    if (!waiting.length) {
      const moved = offers.length === 1 && typeof first.done.distance === "number";
      const counted = ["damage", "heal"].includes(first.op.op);
      const kept = offers.filter(block => block.done.kept);
      const receipt = small(null, "runic-card-receipt");
      if (kept.length === offers.length) receipt.append(kept.map(block => lead(receiptLine(block.op, block.done))).join(" "));
      else receipt.append(node("strong", null, text("applied")), ` ${moved ? text("moved", { distance: first.done.distance }) : counted ? offers.map(block => lead(receiptLine(block.op, block.done))).join(" ") : what}`);
      items.push(receipt);
      if (kept.length && kept.length < offers.length) for (const block of kept) items.push(small(lead(receiptLine(block.op, block.done))));
    }
    for (const block of offers) {
      const who = block.op.who;
      const why = block.done ? null : offerWhy(block, ctx.state);
      if (!who) {
        if (why) items.push(small(why));
        continue;
      }
      const row = rows.get(who.key) ?? { who, waiting: false, whys: [] };
      rows.set(who.key, row);
      if (block.done) continue;
      row.waiting = true;
      if (why) row.whys.push(why);
    }
  }
  for (const { who, waiting, whys } of rows.values()) {
    const row = targetRow(who);
    items.push({ row: waiting ? row : mark(row, "fas fa-check", text("applied"), "success"), whys });
  }
  return items;
}

function applyItems(offers, ctx) {
  const changes = [];
  for (const block of offers) {
    const said = JSON.stringify([block.label, block.labelData, block.tell, block.rounds]);
    let change = changes.find(c => c.said === said);
    if (!change) changes.push(change = { said, offers: [] });
    change.offers.push(block);
  }
  const groups = [];
  for (const change of changes) {
    const who = change.offers.map(block => block.op.who?.key ?? "").join();
    if (groups.at(-1)?.who === who) groups.at(-1).changes.push(change);
    else groups.push({ who, changes: [change] });
  }
  return groups.flatMap(group => groupItems(group, ctx));
}

function blockNodes(block, ctx) {
  switch (block.kind) {
    case "ask": return ctx.onCard ? askNodes(block, ctx) : [];
    case "heading": return ctx.onCard ? [node("h4", "runic-card-heading", block.name ? lead(block.name) : block.name)] : [];
    case "rolled": return ctx.onCard ? [...redo(block, ctx), result(text(`rolled.${block.label}`), block.total)] : [];
    case "saved": {
      const outcome = lead(text(block.passed ? "savePassed" : "saveFailed", { name: block.who.name }));
      if (!ctx.onCard) return ctx.said ? [] : [line(outcome)];
      const row = targetRow(block.who, saveLabel(block, ctx));
      return [...redo(block, ctx), { row: mark(row, block.passed ? "fas fa-check" : "fas fa-times", outcome, block.passed ? "success" : "failure", block.total == null ? null : String(block.total)) }];
    }
    case "chose": return ctx.onCard ? [small(text(`chose.${block.label}`))] : [];
    case "line": return [line(lead(runeText(...(block.secret && !ctx.dc ? block.secret : [block.key, block.data]))))];
    case "aimed": return ctx.onCard ? aimedRows(block, ctx) : [];
    default: return [];
  }
}

function redo(block, ctx) {
  const [again] = askNodes(block.again, ctx);
  return again.querySelector("button").disabled ? [] : [again];
}

const riderOf = (pick, hits) => (hits.length === 1 ? hits[0] : hits.includes(pick.rider) ? pick.rider : null);

function swingRows(block, done) {
  const listed = block.hits ? new Set(block.hits.map(ref => ref.key)) : null;
  const rows = new Map((block.hits ?? []).map(ref => [ref.key, { ref, state: "open" }]));
  for (const pick of block.picks) {
    const outcome = done[pick.message];
    const used = outcome ? riderOf(pick, outcome.hits) : null;
    for (const ref of pick.tokens) {
      if (listed && !listed.has(ref.key)) continue;
      const kept = rows.get(ref.key)?.state === "used";
      const state = !outcome ? "waiting" : outcome.misses.includes(ref.key) ? "miss" : !outcome.hits.includes(ref.key) ? "gone" : used === ref.key || kept ? "used" : "open";
      rows.set(ref.key, { ref, state });
    }
  }
  return [...rows.values()];
}

const swingPicked = (blocks, root) => blocks.some(block => block.kind === "aimed" && swingRows(block, picksDone(root.flags[MODULE_ID])).some(row => row.state !== "open"));

function pickRow(row, ref, block, ctx, off) {
  const el = node("button", "runic-card-pick");
  el.type = "button";
  el.disabled = off;
  el.dataset.step = block.key;
  el.setAttribute("aria-label", text("swing.pickFor", { name: ref.name }));
  el.append(node("i", ICONS.target), node("span", null, text("button.pick")));
  el.addEventListener("click", event => {
    event.stopPropagation();
    act(ctx.root, { ...block, ask: "pick", token: ref.key }, event, ctx.branch);
  });
  row.append(el);
  return row;
}

function aimedRows(block, ctx) {
  const rows = swingRows(block, picksDone(ctx.root.flags[MODULE_ID]));
  if (!rows.some(row => row.state === "open")) return rows.map(({ ref, state }) => aimedRow(ref, state));
  const blocked = ctx.state.closed ? text(ctx.state.closed) : whoCan(actorOf(block.by), block.by?.name);
  const items = rows.map(({ ref, state }) => (state === "open" ? { row: pickRow(targetRow(ref), ref, block, ctx, !!blocked), whys: blocked ? [blocked] : [] } : aimedRow(ref, state)));
  return [small(text("swing.pickWhat"), "runic-card-what"), ...items];
}

function aimedRow(ref, state) {
  const row = targetRow(ref);
  if (state === "waiting") return { row, whys: [text("swing.waiting")] };
  if (state === "used") return { row: mark(row, "fas fa-check", text("swing.hit"), "success") };
  if (state === "miss") return { row: mark(row, "fas fa-times", text("swing.miss"), "failure") };
  return { row, whys: [text("gone", { name: ref.name })] };
}

function itemsFor(blocks, ctx) {
  const items = [];
  let offers = [];
  const close = () => {
    if (offers.length) items.push(...applyItems(offers, ctx));
    offers = [];
  };
  let heading = null;
  for (const block of blocks) {
    if (block.kind === "heading") {
      heading = block.name ? block : null;
      continue;
    }
    if (block.kind === "offer") {
      if (block.anchor === ctx.here) offers.push(block);
      continue;
    }
    const nodes = blockNodes(block, ctx);
    if (!nodes.length) continue;
    close();
    if (heading) items.push(...blockNodes(heading, ctx));
    heading = null;
    items.push(...nodes);
  }
  close();
  return items;
}

function paintHead(element, card, withDC, aimed) {
  const head = element.querySelector(".runic-card .card-header");
  const rule = head?.querySelector(".runic-card-rule");
  if (!rule) return;
  const wording = aimed ? text(card.swing.hits ? "swing.pickRuleDone" : "swing.ruleDone") : ruleText(card, withDC);
  rule.textContent = wording ?? "";
  const core = COMBO_REGISTRY.find(combo => combo.id === card.combo);
  const said = isSwing(card) || masked(card) ? null : core ? { name: core.name, description: core.description } : card.comboSaid ?? null;
  let line = head.querySelector(".runic-card-combo");
  if (said && !line) rule.after(line = node("p", "runic-card-combo"));
  if (line) {
    line.hidden = !said;
    line.replaceChildren(...(said ? [node("strong", null, said.name), ` ${said.description}`] : []));
  }
  head.querySelector(".title").textContent = runeName(card);
  if (isSwing(card)) head.querySelector(".subtitle").textContent = text(aimed ? "swing.subtitleDone" : "swing.subtitle");
  head.toggleAttribute("data-concealed", !!card.concealed || wording === null);
}

function paintCard(element, ctx, blocks) {
  const body = element.querySelector(".runic-card .runic-card-body");
  if (!body) return;
  const flavor = element.querySelector(".message-header .flavor-text");
  if (flavor) flavor.innerHTML = lead(triggerLine(game.user.isGM ? ctx.card : veil(ctx.card)));
  paintHead(element, ctx.card, ctx.dc, swingPicked(blocks, ctx.root));
  const items = itemsFor(blocks, ctx);
  if (ctx.state.spent && ctx.state.per) items.push(small(text(`used.${ctx.state.per}`)));
  redraw(body, items, ctx.stamp);
}

function paintRollHead(element, message, ctx, blocks) {
  const drawn = element.querySelector(".runic-card-roll .title");
  if (drawn) {
    drawn.textContent = runeName(ctx.card);
    return;
  }
  const block = blocks.find(b => b.anchor === ctx.here && (b.kind === "rolled" || b.kind === "saved"));
  const content = element.querySelector(".message-content");
  if (!block || !content) return;
  const subtitle = block.kind === "saved" ? saveLabel(block, ctx) : text(`rolled.${block.label}`);
  element.querySelector(".message-header .flavor-text")?.remove();
  content.prepend(rollHead(ctx.card, subtitle, partClass(element, "chat-card runic-card-roll")));
}

function paintStep(element, ctx, blocks) {
  const items = itemsFor(blocks.filter(block => block.anchor === ctx.here), ctx);
  let host = element.querySelector(".runic-card-step");
  if (!items.length) {
    host?.remove();
    return;
  }
  if (!host) {
    host = node("div", partClass(element, "chat-card runic-card runic-card-step"));
    (element.querySelector(".message-content") ?? element).append(host);
  }
  redraw(host, items, ctx.stamp);
}

function scrollParent(element) {
  for (let el = element.parentElement; el; el = el.parentElement) {
    if (["auto", "scroll"].includes(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

function holdScroll(element, change) {
  const log = scrollParent(element);
  if (!log) return change();
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 8;
  const above = element.offsetTop < log.scrollTop;
  const before = element.offsetHeight;
  change();
  if (atBottom) log.scrollTop = log.scrollHeight;
  else if (above) log.scrollTop += element.offsetHeight - before;
}

async function read(root, branch = null) {
  const stored = root.flags[MODULE_ID].card;
  const card = game.user.isGM ? stored : veil(stored);
  return replay(RULES[card.rule], { ...card, facts: Object.freeze({ ...card.facts }) }, recordsOf(root), accepts, branch);
}

async function paint(message, element) {
  const flags = message?.flags?.[MODULE_ID];
  if (!element) return;
  if (!flags?.card && !flags?.step) return;
  const root = flags.card ? message : game.messages.get(flags.step.card);
  const card = root?.flags?.[MODULE_ID]?.card;
  if (!card || !RULES[card.rule]) return;
  if (["apply", "target"].includes(flags.step?.kind)) {
    element.classList.add("runic-card-record");
    return;
  }
  const turn = element.runicPaint = (element.runicPaint ?? 0) + 1;
  let blocks = await read(root);
  let branch = null;
  if (flags.step && "parent" in flags.step && !blocks.some(block => block.anchor === message.id)) {
    branch = branchOf(message.id);
    blocks = await read(root, branch);
  }
  if (element.runicPaint !== turn) return;
  if (blocks.some(block => block.claim && !block.claim.stale)) lookAgain(root.id);
  const ctx = { root, card, branch, state: cardState(root, card), onCard: !!flags.card, here: flags.card ? null : message.id, dc: showsDC(card), stamp: message.timestamp, said: !!flags.step?.outcome };
  holdScroll(element, () => {
    if (flags.card) return paintCard(element, ctx, blocks);
    paintRollHead(element, message, ctx, blocks);
    paintStep(element, ctx, blocks);
  });
}

function repaint(id) {
  const message = game.messages.get(id);
  if (!message) return;
  for (const element of everyWindow(`[data-message-id="${id}"]`)) paint(message, element);
}

function repaintCard(rootId) {
  repaint(rootId);
  for (const message of stepsOf(rootId)) repaint(message.id);
}

const waitingOn = new Map();

function stillApplying(id) {
  const message = game.messages.get(id);
  if (!message || !claimed(message)) return;
  const was = unfinished(message);
  arrived.set(id, Date.now());
  if (was) repaintCard(message.flags[MODULE_ID].step.card);
}

function leftClaims(user, connected) {
  if (connected) return;
  for (const waiting of asked.values()) if (waiting.gm === user) waiting.reject(Object.assign(new Error("the active GM left while applying the card"), { gmLeft: true }));
  for (const message of game.messages) {
    if (!claimed(message) || message.author !== user) continue;
    arrived.set(message.id, 0);
    repaintCard(message.flags[MODULE_ID].step.card);
  }
}

function lookAgain(rootId) {
  if (waitingOn.has(rootId)) return;
  waitingOn.set(rootId, setTimeout(() => {
    waitingOn.delete(rootId);
    repaintCard(rootId);
  }, CLAIM_MS + 500));
}

function repaintAll() {
  const ids = new Set();
  for (const el of everyWindow(".runic-card")) {
    const id = el.closest("[data-message-id]")?.dataset.messageId;
    if (id) ids.add(id);
  }
  for (const id of ids) repaint(id);
}

const stepFlags = (root, block, kind, extra = {}) => ({ [MODULE_ID]: { step: { card: root.id, key: block.key, kind, parent: block.parent ?? null, ...extra } } });

function branchOf(id) {
  const chain = new Set();
  for (let at = id; at; ) {
    const step = game.messages.get(at)?.flags?.[MODULE_ID]?.step;
    const roll = step?.of ?? at;
    if (chain.has(roll)) break;
    chain.add(roll);
    at = step?.parent;
  }
  return chain;
}

const rolledLine = (dealt, rolled = dealt) => (rolled === dealt ? text("receipt.rolled", { rolled }) : text("receipt.rolledSaved", { rolled, saved: dealt }));
const withRoll = (line, done, dealt, rolled) => (Number.isFinite(done) && done !== dealt ? `${line} ${rolledLine(dealt, rolled)}` : line);

function receiptLine(op, receipt) {
  const name = (op.who ?? op.at).name;
  if (receipt.kept) return text("kept", { name, effect: op.op === "stat" ? op.rune.name : runeText(...op.effect.name) });
  switch (op.op) {
    case "push":
    case "rush":
    case "shove":
    case "dash":
    case "blink": return text("receipt.moved", { name, distance: receipt.distance });
    case "tempHp": return runeText("engine.tempHp", { name, total: receipt.total });
    case "status": return runeText("engine.status", { name, status: { statusId: op.status } });
    case "light": return runeText("engine.light", { name, radius: 20 });
    case "stat":
    case "mark": return text("receipt.effect", { name, effect: op.rune.name });
    case "damage": return withRoll(op.type
      ? text("receipt.damage", { name, amount: receipt.taken ?? receipt.amount, type: { damageType: op.type } })
      : text("receipt.damagePlain", { name, amount: receipt.taken ?? receipt.amount }), receipt.taken, receipt.amount, Number.isFinite(op.rolled) ? op.rolled : undefined);
    case "cloud": return text(op.center ? "receipt.cloud" : "receipt.cloudHere", { name });
    case "heal": return withRoll(text("receipt.heal", { name, amount: receipt.healed ?? receipt.amount }), receipt.healed, receipt.amount);
    default: return text("receipt.effect", { name, effect: runeText(...op.effect.name) });
  }
}

function wins(root, block, claim) {
  const same = stepsOf(root.id).filter(message => {
    const step = message.flags[MODULE_ID].step;
    return step.kind === "apply" && step.key === block.key && (!("parent" in step) || step.parent === (block.parent ?? null)) && accepts.apply({ author: message.author ?? null }, block.op);
  });
  const finished = same.filter(message => message.flags[MODULE_ID].step.state !== "started");
  const pressed = same.filter(message => message.flags[MODULE_ID].step.state === "started" && !unfinished(message));
  return finished.length === block.times && pressed[0]?.id === claim.id;
}

function opOf(card, block) {
  const op = { ...block.op, since: { combat: card.combat, round: card.round, turn: card.turn } };
  return block.done?.made ? { ...op, redo: block.done.made } : op;
}

const asked = new Map();

function makeChange(claim, op) {
  const gm = game.users?.activeGM;
  if (!gm || gm === game.user || opStage(op) !== undefined) return runOp(op);
  return new Promise((resolve, reject) => {
    asked.set(claim.id, { gm, resolve, reject });
    game.socket.emit(`module.${MODULE_ID}`, { type: "apply", claim: claim.id });
  }).finally(() => asked.delete(claim.id));
}

// read the action from stored data
async function applyFor(claimId, senderId) {
  const reply = answer => game.socket.emit(`module.${MODULE_ID}`, { type: "applied", claim: claimId, ...answer });
  try {
    let claim = null;
    for (let i = 0; i < 20 && !(claim = game.messages.get(claimId)); i++) await new Promise(resolve => setTimeout(resolve, 100));
    const step = claim?.flags?.[MODULE_ID]?.step;
    const root = step ? game.messages.get(step.card) : null;
    const card = root?.flags?.[MODULE_ID]?.card;
    if (!claim || !claimed(claim) || claim.author?.id !== senderId || !card || !RULES[card.rule]) return reply({ refused: true });
    const blocks = await read(root, step.parent ? branchOf(step.parent) : null);
    const block = blocks.find(b => b.kind === "offer" && b.key === step.key && (b.parent ?? null) === (step.parent ?? null));
    if (!block || opStage(block.op) !== undefined || !wins(root, block, claim)) return reply({ refused: true });
    reply({ receipt: await runOp(opOf(card, block)) });
  } catch (err) {
    console.error(`[${MODULE_ID}] couldn't apply a card for another client`, err);
    reply({ failed: true });
  }
}

function heard(data, senderId) {
  if (data?.type === "apply") {
    if (game.users?.activeGM === game.user) return applyFor(data.claim, senderId);
  } else if (data?.type === "applied") {
    const waiting = asked.get(data.claim);
    if (!waiting || waiting.gm.id !== senderId) return;
    if (data.failed) waiting.reject(new Error("the active GM couldn't apply the card"));
    else waiting.resolve(data.refused ? null : data.receipt);
  } else if (data?.type === "applying") {
    if (game.messages.get(data.message)?.author?.id === senderId) stillApplying(data.message);
  }
}

const STEPS = {
  async roll(root, card, block) {
    const roll = withoutDamageTray(await runeDamageRoll(block.formula, { critical: block.critical, damage: block.label === "runeDamage" ? { type: block.dtype } : null }).evaluate());
    await roll.toMessage({
      speaker: speakerOf(block.by),
      flavor: esc(text("rollFlavor", { rune: storedName(card.def), label: text(`rolled.${block.label}`) })),
      // critical formulas already have doubled dice
      flags: stepFlags(root, block, "roll", block.critical ? { formula: block.formula } : {})
    }, rollVisibility(root));
  },

  async save(root, card, block, event) {
    // stored flavor reaches every client. include hidden DCs
    const label = text("savingThrowNoDc", { ability: abilityLabel(block.ability) });
    const message = { data: { flavor: esc(text("rollFlavor", { rune: storedName(card.def), label })), flags: stepFlags(root, block, "save") } };
    const mode = privateMode(root);
    if (mode) message.rollMode = mode;
    await actorOf(block.by).rollSavingThrow({ ability: block.ability, target: block.dc, event }, {}, message);
  },

  async choice(root, card, block) {
    await ChatMessage.create({
      speaker: speakerOf(block.by),
      content: `<p>${esc(lead(text(`chosen.${block.label}`, { name: publicName(block.by), rune: storedName(card.def) })))}</p>`,
      whisper: root.whisper ?? [],
      flags: stepFlags(root, block, "choice")
    });
  },

  async target(root, card, block) {
    if (card.scene !== canvas.scene?.id) {
      runeNotify("warn", text("swing.otherScene"));
      return;
    }
    const wielder = actorOf(card.owner);
    const tokens = [...game.user.targets].filter(token => token.actor && token.actor !== wielder);
    if (!tokens.length) {
      runeNotify("warn", text("swing.targetFirst"));
      return;
    }
    await ChatMessage.create({
      speaker: speakerOf(block.by),
      content: `<p>${esc(lead(text("swing.aimed", { actor: publicName(card.owner), targets: tokens.map(token => (token.document.hidden ? text("hiddenCreature") : token.name)).join(", ") })))}</p>`,
      whisper: root.whisper ?? [],
      flags: stepFlags(root, block, "target", { tokens: tokens.map(token => creatureRef(token, token.actor)), rider: null, times: block.times ?? 0 })
    });
  },

  async pick(root, card, block) {
    const named = [...(card.swing.hits ?? []), ...stepsOf(root.id).flatMap(message => message.flags[MODULE_ID].step.tokens ?? [])];
    const ref = named.find(one => one.key === block.token);
    if (!ref) return;
    await ChatMessage.create({
      speaker: speakerOf(block.by),
      content: `<p>${esc(lead(text("swing.picked", { actor: publicName(card.owner), target: publicName(ref) })))}</p>`,
      whisper: root.whisper ?? [],
      flags: stepFlags(root, block, "target", { tokens: [ref], rider: ref.key, times: block.times ?? 0 })
    });
  },

  async apply(root, card, block) {
    const why = offerWhy(block);
    if (why) {
      runeNotify("warn", why);
      return;
    }
    const claim = await ChatMessage.create({
      speaker: speakerOf(card.owner),
      content: "",
      whisper: root.whisper ?? [],
      flags: stepFlags(root, block, "apply", { state: "started" })
    });
    if (!wins(root, block, claim)) {
      await claim.delete();
      return;
    }
    const beat = setInterval(() => {
      arrived.set(claim.id, Date.now());
      game.socket.emit(`module.${MODULE_ID}`, { type: "applying", message: claim.id });
    }, BEAT_MS);
    // a failed response can follow a successful change
    let receipt;
    try {
      receipt = await makeChange(claim, opOf(card, block));
    } finally {
      clearInterval(beat);
    }
    if (!receipt) {
      await claim.delete();
      return;
    }
    if (receipt.stuck || receipt.distance === 0 || receipt.held) {
      await claim.delete();
      runeNotify("warn", receipt.held ? runeText(...heldLine(receipt, block.op.who)) : text("receipt.blocked", { name: block.op.who.name }));
      return;
    }
    await claim.update({ content: `<p>${esc(lead(receiptLine(veil(block.op), receipt)))}</p>`, [`flags.${MODULE_ID}.step`]: { ...claim.flags[MODULE_ID].step, state: "done", receipt } });
  }
};

const busy = new Set();

async function act(root, block, event, branch = null) {
  const lock = `${root.id}:${block.key}`;
  if (busy.has(lock)) return;
  busy.add(lock);
  try {
    const card = root.flags[MODULE_ID].card;
    const kind = block.kind === "offer" ? "apply" : block.ask;
    const now = (await read(root, branch)).find(b => b.key === block.key && (b.kind === block.kind || (block.redo && !!b.again)));
    if (!now || (now.claim && !now.claim.stale) || (["apply", "target", "pick"].includes(kind) && now.times !== block.times)) return;
    const closed = now.until === "turn" && turnPassed(card) ? "expired" : cardState(root, card).closed;
    if (closed) {
      runeNotify("warn", text(closed));
      return;
    }
    await STEPS[kind](root, card, block, event);
  } catch (err) {
    if (err?.gmLeft) runeNotify("warn", text("gmLeft"));
    else {
      console.error(`[${MODULE_ID}] a card step failed`, err);
      runeNotify("error", text("failed"));
    }
  } finally {
    busy.delete(lock);
  }
}

const settling = new Map();

async function settleCost(root) {
  if (game.users?.activeGM !== game.user) return;
  const flags = root?.flags?.[MODULE_ID];
  const card = flags?.card;
  if (!card || flags.spent || !RULES[card.rule]) return;
  const cost = RULE_COST[card.rule]?.(card);
  if (!cost) return;
  if (settling.has(root.id)) {
    settling.set(root.id, true);
    return;
  }
  settling.set(root.id, false);
  try {
    const blocks = await read(root);
    const begun = cost.when === "reached" ? b => b.kind === "cost" : b => ["rolled", "saved", "chose"].includes(b.kind) || b.done;
    if (!blocks.some(begun)) return;
    await runOp(cost.op === "use" ? { ...cost, combatId: card.combat, round: card.round } : cost);
    await root.setFlag(MODULE_ID, "spent", true);
  } catch (err) {
    console.warn(`[${MODULE_ID}] couldn't record a rune's use`, err);
  } finally {
    const again = settling.get(root.id);
    settling.delete(root.id);
    if (again) settleCost(game.messages.get(root.id));
  }
}

let resolveSwing = null;
const aiming = new Map();

function picksDone(flags) {
  const old = flags.aimed?.step ? { [flags.aimed.step]: { hits: flags.aimed.hits ?? [], misses: flags.aimed.misses ?? [] } } : {};
  return { ...old, ...(flags.picks ?? {}) };
}

function settleAim(root) {
  if (game.users?.activeGM !== game.user || !resolveSwing) return;
  const card = root?.flags?.[MODULE_ID]?.card;
  if (!card || !isSwing(card)) return;
  const next = (aiming.get(root.id) ?? Promise.resolve()).then(() => aimPass(root.id));
  aiming.set(root.id, next);
  next.then(() => {
    if (aiming.get(root.id) === next) aiming.delete(root.id);
  });
}

async function aimPass(rootId) {
  try {
    const root = game.messages.get(rootId);
    const card = root?.flags?.[MODULE_ID]?.card;
    if (!card) return;
    const scene = card.scene ? game.scenes.get(card.scene) ?? null : null;
    const done = picksDone(root.flags[MODULE_ID]);
    const listed = card.swing.hits ? card.swing.hits.map(ref => ref.key) : null;
    const reached = { hits: [...(listed ?? []), ...Object.values(done).flatMap(p => p.hits)], misses: Object.values(done).flatMap(p => p.misses) };
    const aim = (await read(root)).find(block => block.kind === "aimed");
    for (const pick of aim?.picks ?? []) {
      if (done[pick.message]) continue;
      const here = pick.tokens.map(ref => tokenOn(scene, ref.key)).filter(token => token?.actor && (!listed || listed.includes(token.id)));
      const stays = token => token.id === pick.rider && reached.hits.includes(token.id);
      const hits = here.filter(token => stays(token) || rollBeatsAC(token, card.swing.total, card.isCritical)).map(token => token.id);
      const misses = here.map(token => token.id).filter(id => !hits.includes(id));
      const rider = hits.includes(pick.rider) ? pick.rider : null;
      await root.update({ [`flags.${MODULE_ID}.picks.${pick.message}`]: { hits, misses } });
      if (here.length) {
        await resolveSwing({
          itemUuid: card.item.uuid,
          targetTokenIds: hits,
          missTokenIds: misses,
          isCritical: card.isCritical,
          riderTokenId: rider,
          ridersDeclined: hits.length > 1 && !rider,
          waiting: card.swing.waiting,
          thrown: card.swing.thrown === true,
          sceneId: card.scene,
          picked: { attack: rootId, combat: card.combat, round: card.round, turn: card.turn },
          ...(root.whisper?.length ? { seen: { users: [...root.whisper], blind: false } } : {}),
          reached: { hits: [...reached.hits], misses: [...reached.misses] }
        });
      }
      reached.hits.push(...hits);
      reached.misses.push(...misses);
    }
  } catch (err) {
    console.error(`[${MODULE_ID}] couldn't resolve a swing's target`, err);
  }
}

function settleAims() {
  for (const message of game.messages) settleAim(message);
}

async function announceSave(message) {
  if (game.users?.activeGM !== game.user) return;
  const step = message.flags?.[MODULE_ID]?.step;
  if (step?.kind !== "save" || step.outcome || !(message.blind || message.whisper?.length)) return;
  const root = game.messages.get(step.card);
  if (!root || root.blind || root.whisper?.length) return;
  const block = (await read(root)).find(b => b.kind === "saved" && b.anchor === message.id);
  if (!block) return;
  await ChatMessage.create({
    speaker: message.speaker,
    content: `<p>${esc(lead(text(block.passed ? "savePassed" : "saveFailed", { name: publicName(block.who) })))}</p>`,
    flags: stepFlags(root, { key: block.key, parent: step.parent }, "save", { outcome: block.passed ? "passed" : "failed", of: message.id })
  });
}

export function registerCardHooks(handlers = {}) {
  resolveSwing = handlers.resolveSwing ?? null;
  // dnd5e fills typed message content after Foundry's render hook
  const typed = message => typeof message?.system?.getHTML === "function";
  Hooks.on(chatRenderHook(), (message, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    showSaveDCs(root);
    if (!typed(message)) paint(message, root);
  });
  Hooks.on("dnd5e.renderChatMessage", (message, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    showSaveDCs(root);
    if (typed(message)) paint(message, root);
  });
  Hooks.on("createChatMessage", message => {
    const rootId = track(message);
    if (!rootId) return;
    repaintCard(rootId);
    settleCost(game.messages.get(rootId));
    settleAim(game.messages.get(rootId));
    announceSave(message);
  });
  Hooks.on("deleteChatMessage", message => {
    const rootId = message.flags?.[MODULE_ID]?.step?.card;
    if (!rootId) return;
    answers.get(rootId)?.delete(message.id);
    repaintCard(rootId);
  });
  Hooks.on("updateChatMessage", message => {
    const flags = message.flags?.[MODULE_ID];
    if (flags?.card) return repaintCard(message.id);
    if (!flags?.step) return;
    repaintCard(flags.step.card);
    settleCost(game.messages.get(flags.step.card));
  });
  const later = foundry.utils.debounce(repaintAll, 100);
  for (const hook of ["updateCombat", "deleteCombat", "updateToken", "updateActor", "updateItem", "canvasReady", "createToken", "deleteToken"]) Hooks.on(hook, later);
  for (const hook of ["createSetting", "updateSetting"]) {
    Hooks.on(hook, setting => {
      if (setting.key !== "dnd5e.challengeVisibility") return;
      later();
      showSaveDCs({ querySelectorAll: everyWindow });
    });
  }
  Hooks.on("canvasReady", settleAims);
  game.socket.on(`module.${MODULE_ID}`, heard);
  Hooks.on("userConnected", leftClaims);
  Hooks.once("ready", () => {
    if (game.users?.activeGM !== game.user) return;
    for (const message of game.messages) if (message.flags?.[MODULE_ID]?.card) settleCost(message);
  });
}
