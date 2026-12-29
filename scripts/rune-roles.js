import { withinFeet } from "./utils.js";
import { AURA_RADIUS } from "./rune-defs.js";
import { sceneOf, sceneOfContext, tokensOn, tokenFor, centerOf, cloudCreature, creatureKey } from "./scene-stage.js";

export const CLOUD_RADIUS = 7.5;

export function ownerToken(ctx) {
  return ctx.ownerToken ?? tokenFor(ctx.actor, sceneOfContext(ctx)) ?? null;
}

function tokensNear(centerToken, filter, radius = AURA_RADIUS) {
  if (!centerToken) return [];
  return tokensOn(sceneOf(centerToken)).filter(t =>
    t.actor && t.id !== centerToken.id && withinFeet(centerToken, t, radius) && filter(t)
  );
}

export function tokenSide(token) {
  const disp = token?.document?.disposition;
  if (disp === CONST.TOKEN_DISPOSITIONS.FRIENDLY) return "party";
  if (disp === CONST.TOKEN_DISPOSITIONS.HOSTILE) return "hostile";
  return null;
}

// "ally" and "enemy" are both relative to the rune bearer
export function areAllies(a, b) {
  const side = tokenSide(a);
  return side !== null && side === tokenSide(b);
}

export function areEnemies(a, b) {
  const sa = tokenSide(a);
  const sb = tokenSide(b);
  return sa !== null && sb !== null && sa !== sb;
}

export function cloudOwner(scene, flags) {
  const actorId = flags.ownerActorId ?? null;
  const maker = flags.ownerToken ? cloudCreature(scene, flags.ownerToken) : null;
  if (maker?.actor) return { token: maker, side: tokenSide(maker), actorId, exact: true };
  const kin = actorId ? tokensOn(scene).find(t => t.actor?.id === actorId) ?? null : null;
  const linked = !!kin?.document?.actorLink;
  if ("ownerSide" in flags) return { token: linked ? kin : null, side: flags.ownerSide, actorId, exact: true };
  return { token: kin && (!flags.ownerToken || linked) ? kin : null, side: kin ? tokenSide(kin) : undefined, actorId, exact: false };
}

export function cloudBurns(token, owner, everyone) {
  if (!token.actor) return false;
  if (owner.exact ? !!owner.token && creatureKey(token.actor) === creatureKey(owner.token.actor) : token.actor.id === owner.actorId) return false;
  if (everyone) return true;
  if (owner.side === undefined) return tokenSide(token) === "hostile";
  const theirs = tokenSide(token);
  return owner.side !== null && theirs !== null && theirs !== owner.side;
}

function tokensInCloud(ctx, everyone) {
  const at = ctx.targetToken ?? ownerToken(ctx);
  if (!at) return [];
  const center = centerOf(at);
  const bearer = ownerToken(ctx);
  const owner = bearer?.actor ? { token: bearer, side: tokenSide(bearer), actorId: ctx.actor?.id ?? null, exact: true } : cloudOwner(sceneOf(at), { ownerActorId: ctx.actor?.id });
  return tokensOn(sceneOf(at)).filter(t => cloudBurns(t, owner, everyone) && withinFeet(center, t, CLOUD_RADIUS));
}

export function resolveRole(role, ctx, radius) {
  const self = ownerToken(ctx);
  switch (role) {
    case "cloudEnemies": return tokensInCloud(ctx, false);
    case "cloudAll": return tokensInCloud(ctx, true);
    case "target": return ctx.targetToken ? [ctx.targetToken] : [];
    case "attacker": return ctx.attackerToken ? [ctx.attackerToken] : [];
    case "self": return self ? [self] : [];
    case "allies": return tokensNear(self, t => areAllies(self, t), radius);
    case "enemies": return tokensNear(self, t => areEnemies(self, t), radius);
    case "area": return ctx.areaTokens ?? tokensNear(self, () => true, radius);
    case "party": {
      const bearer = tokenFor(ctx.actor, sceneOfContext(ctx));
      return bearer ? tokensOn(sceneOf(bearer)).filter(t => t.actor && areAllies(bearer, t)) : [];
    }
    default: return [];
  }
}
