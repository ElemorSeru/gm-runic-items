import { templatesAreRegions, viewedCombat } from "./compat.js";

const MODULE_ID = "gm-runic-items";
let fromDocuments = false;

export const __testFromDocuments = on => { fromDocuments = on === true; };

export function onScreen(scene) {
  return !scene || scene.id === canvas?.scene?.id;
}

function offstage(scene) {
  if (onScreen(scene) && !fromDocuments) return null;
  return scene ?? canvas?.scene ?? null;
}

export function sceneOf(thing) {
  return thing?.document?.parent ?? thing?.scene ?? null;
}

export function sceneBetween(a, b) {
  return sceneOf(a) ?? sceneOf(a?.center) ?? sceneOf(b) ?? sceneOf(b?.center);
}

export function sceneOfContext(ctx) {
  return sceneOf(ctx.ownerToken) ?? sceneOf(ctx.targetToken) ?? sceneOf(ctx.attackerToken) ?? null;
}

export const levelOf = thing => (thing?.document ? thing.document._source?.level : thing?.level) ?? null;

export function sameLevel(a, b) {
  const one = levelOf(a), other = levelOf(b);
  return !one || !other || one === other;
}

export function onOtherLevel(doc) {
  const level = doc?._source?.level;
  return !!level && !!canvas?.level && level !== canvas.level.id && onScreen(doc.parent);
}

export function spotOf(token) {
  const { x, y, width, height, shape } = token.document._source;
  return { x, y, width, height, shape };
}

export function centerOf(token) {
  const doc = token.document;
  const spot = spotOf(token);
  const from = typeof doc.getCenterPoint === "function" ? doc : doc.object === token ? token : null;
  const level = levelOf(token);
  const on = level ? { scene: doc.parent, level } : { scene: doc.parent };
  if (from) {
    const { x, y } = from.getCenterPoint(spot);
    return { x, y, ...on };
  }
  const size = doc.parent.grid.size;
  return { x: spot.x + ((spot.width ?? 1) * size) / 2, y: spot.y + ((spot.height ?? 1) * size) / 2, ...on };
}

class OffstageToken {
  constructor(document) {
    this.document = document;
  }

  get id() { return this.document.id; }
  get name() { return this.document.name; }
  get actor() { return this.document.actor; }
  get x() { return spotOf(this).x; }
  get y() { return spotOf(this).y; }
  get center() { return centerOf(this); }

  getCenterPoint() {
    return centerOf(this);
  }
}

class TemplateCloud {
  constructor(document) {
    this.document = document;
  }

  get id() { return this.document.id; }
  get center() { return { x: this.document.x, y: this.document.y, scene: this.document.parent }; }
  get distance() { return this.document.distance; }
}

class RegionCloud {
  constructor(document) {
    this.document = document;
  }

  get id() { return this.document.id; }
  get center() {
    // a region with no Levels is on all of them
    const [level, more] = [...(this.document.levels ?? [])];
    const on = level && !more ? { scene: this.document.parent, level } : { scene: this.document.parent };
    return { x: this.document.shapes[0].x, y: this.document.shapes[0].y, ...on };
  }
  get distance() { return this.document.shapes[0].radius / (this.document.parent.grid.size / this.document.parent.grid.distance); }
}

const standIns = new WeakMap();

function standIn(doc, Kind) {
  if (!standIns.has(doc)) standIns.set(doc, new Kind(doc));
  return standIns.get(doc);
}

// offscreen v14 Levels have no token placeables
function undrawn(doc) {
  return doc && doc.parent?.tokens.get(doc.id) === doc ? standIn(doc, OffstageToken) : undefined;
}

export function tokenOfDocument(doc) {
  if (!doc) return null;
  return offstage(doc.parent) ? standIn(doc, OffstageToken) : doc.object ?? undrawn(doc) ?? null;
}

export function tokensOn(scene) {
  const stage = offstage(scene);
  if (stage) return stage.tokens.map(doc => standIn(doc, OffstageToken));
  const drawn = canvas?.tokens?.placeables ?? [];
  const rest = canvas?.scene?.tokens.filter(doc => !doc.object) ?? [];
  return rest.length ? [...drawn, ...rest.map(doc => standIn(doc, OffstageToken))] : drawn;
}

export function tokenOn(scene, id) {
  const stage = offstage(scene);
  if (!stage) return canvas.tokens.get(id) ?? undrawn(canvas.scene?.tokens.get(id));
  const doc = stage.tokens.get(id);
  return doc ? standIn(doc, OffstageToken) : undefined;
}

export function tokenFor(actor, scene) {
  if (!actor) return undefined;
  const stage = offstage(scene);
  const drawn = stage ? null : actor.getActiveTokens?.()[0];
  if (drawn) return drawn;
  const where = stage ?? canvas?.scene;
  if (!where) return undefined;
  // deleted tokens are listed until garbage collected
  const doc = actor.getDependentTokens?.({ scenes: where }).find(token => where.tokens.get(token.id) === token);
  return doc ? standIn(doc, OffstageToken) : undefined;
}

// unlinked tokens of one actor share its id
export const creatureKey = actor => actor.token?.uuid ?? actor.uuid;

export function cloudCreature(scene, tokenUuid, actorId) {
  const stage = scene ?? canvas?.scene ?? null;
  if (!stage) return null;
  if (tokenUuid) {
    const doc = fromUuidSync(tokenUuid);
    return doc?.parent === stage && stage.tokens.get(doc.id) === doc ? tokenOfDocument(doc) : null;
  }
  const copies = actorId ? stage.tokens.filter(doc => doc.actorId === actorId) : [];
  return copies.length === 1 ? tokenOfDocument(copies[0]) : null;
}

export function cloudsOn(scene) {
  if (templatesAreRegions()) {
    const regions = (scene ?? canvas?.scene)?.regions;
    return (regions?.filter(r => r.flags?.[MODULE_ID]?.clusterEffect && r.shapes[0]?.type === "circle") ?? []).map(doc => standIn(doc, RegionCloud));
  }
  const stage = offstage(scene);
  if (!stage) return (canvas?.templates?.placeables ?? []).map(template => standIn(template.document, TemplateCloud));
  return stage.templates.map(doc => standIn(doc, TemplateCloud));
}

export function gridOf(scene) {
  return onScreen(scene) ? canvas.grid : scene.grid;
}

export function combatOn(scene) {
  if (onScreen(scene)) return viewedCombat();
  return game.combats.find(c => c.started && (c.scene?.id === scene.id || c.combatants.some(m => m.sceneId === scene.id))) ?? null;
}

// clients only receive scene changes made after connecting
const sceneOfUser = user => user.viewedScene ?? game.scenes.active?.id ?? null;

export function sceneOfActor(actor) {
  if (!actor) return null;
  if (actor.isToken) return actor.token?.parent ?? null;
  const here = canvas?.scene?.id ?? null;
  const players = game.users.filter(user => user.active && !user.isGM && actor.testUserPermission(user, "OWNER")).map(sceneOfUser);
  const fights = [];
  for (const combat of game.combats ?? []) {
    if (!combat.started) continue;
    for (const member of combat.combatants) if (member.actorId === actor.id && member.sceneId) fights.push(member.sceneId);
  }
  const stands = id => {
    const scene = id ? game.scenes.get(id) : null;
    return !!scene && actor.getDependentTokens({ scenes: scene }).some(token => scene.tokens.get(token.id) === token);
  };
  const id = fights.length
    ? fights.find(fight => players.includes(fight)) ?? (fights.includes(here) ? here : fights[0])
    : players.find(stands) ?? here;
  return id && id !== here ? game.scenes.get(id) ?? null : null;
}
