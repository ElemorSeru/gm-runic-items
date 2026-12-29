import { ACTION_TYPES, STAT_TEXT, SPEED_STATS, contagionNeeds, resolveDie, resolveRoundsDie, teleportDir, teleportFeet } from "./rune-defs.js";


export const heldLine = (done, who) => (typeof done.held === "string"
  ? ["cards.receipt.heldBy", { name: who.name, rune: done.held }]
  : ["cards.receipt.held", { name: who.name }]);

const saysHeld = (table, done, who) => {
  if (done?.held) table.line(...heldLine(done, who));
  return !!done?.held;
};

const fixedEffect = (occ, key, img, extra = {}) => ({
  name: [`effectNames.${extra.name ?? key}`],
  img,
  origin: extra.origin ?? occ.item.uuid,
  rounds: extra.rounds ?? 1,
  ...(extra.until ? { until: extra.until } : {}),
  ...(extra.changes ? { changes: extra.changes } : {}),
  description: [`effects.${extra.text ?? key}`, extra.description],
  flags: extra.flags ?? { sourceItem: occ.item.id, effectKey: key }
});

async function stonecleft(table, occ) {
  const target = occ.target;
  if (!target?.actor || !target.token) return;

  const distance = await table.die("distance", occ.die, { label: "distance" });

  let failed = occ.isCritical || occ.skipSave;
  if (occ.isCritical) table.tell("critFails");
  else if (occ.skipSave) table.tell("alwaysLands");
  if (!failed) {
    failed = await table.save("save", target, "str", 13, { flavor: ["saves.stonecleft", { dc: 13 }] }) === "failed";
  }
  if (!failed) {
    table.tell("noEffect");
    table.report("combat.stonecleft.resisted", { target: target.actorName });
    return;
  }

  const feet = await distance.total() * 5;
  const push = await table.apply("push", { op: "push", who: target, from: occ.owner, feet }, {
    label: "applyPush",
    tell: ["push", { distance: feet, from: occ.owner.name }]
  });
  await table.apply("slow", {
    op: "effect",
    who: target,
    replace: { effectKey: "stonecleft" },
    effect: fixedEffect(occ, "stonecleft", "icons/magic/movement/chevrons-down-yellow.webp", {
      changes: [{ speed: "all", type: "multiply", value: "0.5", priority: 20 }]
    })
  }, { label: "applyEffect", tell: ["speedHalved"] });
  table.report(`combat.stonecleft.${occ.isCritical ? "autofail" : "pushed"}`, { target: target.actorName, distance: push?.distance });
  saysHeld(table, push, target);

  if (occ.combo === "rift-break") {
    await sandgraspGrip(table, occ, true);
    await miragewardParty(table, occ);
  }
}

async function sandgraspGrip(table, occ, autoFail) {
  const target = occ.target;
  let failed = autoFail;
  if (!failed) {
    failed = await table.save("sandgrasp.save", target, "str", 15, { flavor: ["saves.sandgrasp", { dc: 15 }] }) === "failed";
  }
  if (!failed) {
    table.tell("noEffect");
    table.report("combat.sandgrasp.resisted", { target: target.actorName });
    return;
  }

  const feet = await table.roll("sandgrasp.penalty", occ.die, { label: "speedLoss" }) * 5;
  const slow = await table.apply("sandgrasp.slow", {
    op: "slow",
    who: target,
    feet,
    replace: { effectKey: "sandgrasp" },
    effect: fixedEffect(occ, "sandgrasp", "icons/magic/earth/strike-fist-stone.webp", { until: { at: "turnEnd", of: target } })
  }, { label: "applyEffect", tell: ["speedReduced", { distance: feet }] });
  if (slow?.kept) table.report("cards.kept", { name: target.actorName, effect: { text: "effectNames.sandgrasp" } });
  else table.report("combat.sandgrasp.seized", { target: target.actorName, penalty: slow?.penalty });
}

async function sandgrasp(table, occ) {
  if (!occ.target?.actor || occ.combo === "rift-break") return;
  await sandgraspGrip(table, occ, occ.skipSave);
}

// MidiQol can't deny opportunity attacks without denying every reaction
const miragewardEffect = (occ, name) => fixedEffect(occ, "mirageward", "icons/magic/defensive/illusion-evasion-echo-purple.webp", {
  name,
  text: name,
  until: { at: "turnStart", of: occ.owner },
  description: { attacker: occ.owner.actorName }
});

async function mirageward(table, occ) {
  const target = occ.target;
  if (!target?.actor || occ.combo === "rift-break") return;
  await table.apply("mirageward", {
    op: "effect",
    who: target,
    replace: { effectKey: "mirageward" },
    effect: miragewardEffect(occ, "mirageward")
  }, { label: "addReminder", tell: ["noOpportunity", { from: occ.owner.name }] });
  table.report("combat.mirageward.active", { target: target.actorName, attacker: occ.owner.actorName });
}

async function miragewardParty(table, occ) {
  for (const ally of await table.who("party")) {
    await table.apply(`mirageward.${ally.key}`, {
      op: "effect",
      who: ally,
      replace: { effectKey: "mirageward", origin: occ.item.uuid },
      effect: miragewardEffect(occ, "miragewardParty")
    }, { label: "addReminder", tell: ["shielded", { from: occ.owner.name }] });
  }
}

const vanguardCost = occ => ({ op: "flag", who: occ.owner, key: "guardianRushUsed", ...(occ.free ? { value: occ.round, per: "round" } : { value: true }) });

async function vanguard(table, occ) {
  const { owner, target: ally, attacker } = occ;
  const names = { actor: owner.actorName, ally: ally.actorName };
  const accepted = await table.confirm("react", {
    by: owner,
    label: occ.free ? "rush" : "useReaction",
    until: "turn",
    dialog: {
      title: ["combat.vanguard.dialogTitle"],
      content: [`combat.vanguard.${occ.free ? "dialogFreeAction" : "dialogContent"}`, names]
    }
  });
  if (!accepted || !attacker?.token) return;

  const rush = await table.apply("rush", { op: "rush", who: owner, to: ally, facing: attacker }, {
    label: "move",
    labelData: { name: owner.name },
    tell: ["rush", { ally: ally.name }]
  });
  if (rush?.stuck) table.warn("combat.vanguard.noPosition", { actor: owner.actorName });
  else await table.spend("use", vanguardCost(occ));

  const guarded = await table.apply("disadvantage", {
    op: "effect",
    who: attacker,
    replace: { effectKey: "vanguardDisadvantage", all: true },
    effect: {
      name: ["effectNames.vanguardDisadvantage"],
      img: "icons/magic/air/air-pressure-shield-blue.webp",
      origin: owner.actor,
      rounds: 1,
      until: { at: "roundEnd" },
      // core dnd5e can't automate attack disadvantage and midi-qol honors this flag
      changes: [{ key: "flags.midi-qol.disadvantage.attack.all", type: "override", value: "1", priority: 20 }],
      description: ["effects.vanguardDisadvantage"],
      flags: { effectKey: "vanguardDisadvantage", sourceItem: occ.item.id }
    }
  }, {
    label: "applyDisadvantage",
    needs: { adjacent: [owner, ally], after: "rush", why: ["mustReach", { name: owner.name, ally: ally.name }] },
    tell: ["disadvantage"]
  });
  if (!rush?.stuck) {
    table.report(`combat.vanguard.${guarded ? "rushed" : "partial"}`, { ...names, attacker: attacker.actorName });
  }
}

const placed = ref => (ref?.token ? ref : null);

const acChange = value => [{ ac: true, type: "add", value, priority: 20 }];
const attackDisadvantage = { key: "flags.midi-qol.disadvantage.attack.all", type: "override", value: "1", priority: 20 };

async function ruinmark(table, occ) {
  const target = occ.target;
  if (!target?.actor) return;
  const surged = await table.fact("active", target, "emberbranded") && occ.combo === "ember-surge";
  const rounds = surged ? 2 : await table.roll("rounds", occ.die, { label: "duration" });
  await table.apply("mark", {
    op: "effect",
    who: target,
    replace: { effectKey: "ruinmark" },
    effect: fixedEffect(occ, "ruinmark", "icons/magic/symbols/rune-sigil-red-orange.webp", { rounds, changes: acChange("-2"), description: { rounds } })
  }, { label: "applyEffect", tell: ["stat.statAcPenalty"], rounds });
  table.report("combat.ruinmark.cracked", { target: target.actorName, rounds });
}

async function burntrace(table, occ) {
  const target = occ.target;
  if (!target?.actor || occ.combo === "crystal-anchor") return;
  if (await table.fact("anchored", target, "burntrace")) {
    table.tell("kept", { name: target.name, effect: { text: "effectNames.burntraceAnchored" } });
    table.report("cards.kept", { name: target.actorName, effect: { text: "effectNames.burntraceAnchored" } });
    return;
  }
  await table.apply("mark", {
    op: "effect",
    who: target,
    replace: { effectKey: "burntrace" },
    effect: fixedEffect(occ, "burntrace", "icons/magic/sonic/scream-wail-shout-teal.webp", { changes: [attackDisadvantage] })
  }, { label: "applyEffect", tell: ["stat.statDisadvAttack"], rounds: 1 });
  table.report("combat.burntrace.marked", { target: target.actorName });
}

async function sandhold(table, occ) {
  const target = occ.target;
  if (!target?.actor || occ.combo === "crystal-anchor") return;
  const feet = await table.roll("penalty", occ.die, { label: "speedLoss" }) * 5;
  const slow = await table.apply("slow", {
    op: "slow",
    who: target,
    feet,
    replace: { effectKey: "sandhold" },
    effect: fixedEffect(occ, "sandhold", "icons/magic/control/hypnosis-mesmerism-watch.webp")
  }, { label: "applyEffect", tell: ["slowed", { distance: feet }], rounds: 1 });
  if (slow?.kept) table.report("cards.kept", { name: target.actorName, effect: { text: "effectNames.sandhold" } });
  else table.report("combat.sandhold.held", { target: target.actorName, penalty: slow?.penalty });
}

async function crystalAnchor(table, occ, target) {
  const anchor = await table.apply("anchor", {
    op: "anchor",
    who: target,
    replace: { effectKey: "sandhold" },
    effect: fixedEffect(occ, "sandhold", "icons/magic/control/hypnosis-mesmerism-watch.webp", {
      name: "sandholdAnchored",
      text: "sandholdAnchored",
      changes: [{ speed: "all", type: "override", value: "0", priority: 30 }]
    })
  }, { label: "applyEffect", tell: ["stat.statSpeedZero"], rounds: 1 });
  table.report("combat.sandhold.held", { target: target.actorName, penalty: anchor?.speed });
  if (!occ.runes.includes("burntrace")) return;
  await table.apply("burntrace", {
    op: "effect",
    who: target,
    replace: { effectKey: "burntrace" },
    effect: fixedEffect(occ, "burntrace", "icons/magic/sonic/scream-wail-shout-teal.webp", {
      name: "burntraceAnchored",
      text: "burntraceAnchored",
      flags: { sourceItem: occ.item.id, effectKey: "burntrace", anchored: true },
      changes: [
        attackDisadvantage,
        { midi: "disadvCheck" },
        // handle per ability in core
        ...["str", "dex", "con", "int", "wis", "cha"].map(a => ({ key: `system.abilities.${a}.check.roll.mode`, type: "add", value: "-1", priority: 20 }))
      ]
    })
  }, { label: "applyEffect", tell: ["disadvAttackCheck"], rounds: 1 });
  table.report("combat.burntrace.marked", { target: target.actorName });
}

async function undertow(table, occ) {
  const target = occ.target;
  if (!target?.actor || !target.token) return;
  const feet = await table.roll("distance", occ.die, { label: "distance" }) * 5;
  const origin = placed(occ.owner);
  const pull = origin
    ? await table.apply("pull", { op: "push", who: target, from: origin, feet, toward: true }, { label: "applyPull", tell: ["pull", { distance: feet, from: origin.name }] })
    : null;
  table.report("combat.undertow.pulled", { target: target.actorName, distance: origin ? pull?.distance : 0, actor: occ.owner.actorName });
  saysHeld(table, pull, target);
  if (occ.combo === "crystal-anchor") await crystalAnchor(table, occ, target);
}

async function scorcheye(table, occ) {
  const target = occ.target;
  if (!target?.actor) return;
  await table.apply("mark", {
    op: "effect",
    who: target,
    replace: { effectKey: "scorcheye" },
    effect: fixedEffect(occ, "scorcheye", "icons/magic/perception/eye-ringed-glow-angry-red.webp", {
      until: { at: "turnStart", of: occ.owner },
      description: { attacker: occ.owner.actorName }
    })
  }, { label: "addReminder", tell: ["noConcealment"], until: { at: "turnStart", name: occ.owner.name } });
  table.report("combat.scorcheye.stripped", { target: target.actorName });
}

const bonusActionBlocked = occ => fixedEffect(occ, "wardpulseBlock", "icons/magic/control/debuff-energy-hold-teal-blue.webp", {
  name: "bonusActionBlocked",
  until: { at: "turnEnd", of: occ.attacker },
  // mark the bonus action as spent
  changes: [{ midi: "denyBonus" }]
});

async function emberveil(table, occ) {
  const { owner, attacker } = occ;
  if (placed(attacker) && placed(owner)) {
    const feet = await table.roll("distance", occ.die, { label: "distance" }) * 5;
    const push = await table.apply("push", { op: "push", who: attacker, from: owner, feet }, { label: "applyPush", tell: ["push", { distance: feet, from: owner.name }] });
    await table.apply("block", {
      op: "effect",
      who: attacker,
      replace: { effectKey: "emberveilBlocked" },
      effect: fixedEffect(occ, "emberveilBlocked", "icons/magic/fire/barrier-shield-explosion-yellow.webp", { until: { at: "turnStart", of: attacker }, description: { target: owner.actorName } })
    }, { label: "addReminder", tell: ["noReentry", { name: owner.name }] });
    table.report("combat.emberveil.pushed", { attacker: attacker.actorName, target: owner.actorName, distance: push?.distance });
    saysHeld(table, push, attacker);
  }
  if (occ.combo !== "ironwall") return;
  await table.apply("deny", { op: "effect", who: attacker, replace: { effectKey: "wardpulseBlock" }, effect: bonusActionBlocked(occ) }, { label: "applyEffect", tell: ["stat.statDenyBonus"], until: { at: "turnEnd", name: attacker.name } });
  table.report("combat.wardpulse.blocked", { attacker: attacker.actorName });
}

const forgeshieldRadius = occ => (occ.combo === "ironwall" ? 20 : 10);

async function forgeshield(table, occ) {
  if (!placed(occ.owner)) return;
  const radius = forgeshieldRadius(occ);
  for (const ally of await table.who("allies", radius)) {
    await table.apply(`shield.${ally.key}`, {
      op: "effect",
      who: ally,
      replace: { effectKey: "forgeshieldAura" },
      effect: fixedEffect(occ, "forgeshieldAura", "icons/magic/defensive/shield-barrier-glowing-blue.webp", { name: "forgeshield", text: "forgeshield", rounds: 2, changes: acChange("2") })
    }, { label: "applyEffect", tell: ["stat.statAcBonus"], rounds: 2 });
  }
  table.report("combat.forgeshield.allies", { target: occ.owner.actorName, radius });
}

const wardpulseCost = occ => ({ op: "flag", who: occ.owner, key: "wardpulseRound", value: occ.round, per: "round", when: "reached" });

async function wardpulse(table, occ) {
  const { owner, attacker } = occ;
  if (occ.combo === "ironwall" || await table.fact("flag", owner, "wardpulseRound") === occ.round) return;
  const failed = occ.skipSave || await table.save("save", attacker, "con", 14, { flavor: ["saves.wardpulse", { dc: 14 }] }) === "failed";
  if (!failed) {
    table.tell("noEffect");
    table.report("combat.wardpulse.resisted", { attacker: attacker.actorName });
    return;
  }
  await table.spend("use", wardpulseCost(occ));
  await table.apply("deny", { op: "effect", who: attacker, replace: { effectKey: "wardpulseBlock" }, effect: bonusActionBlocked(occ) }, { label: "applyEffect", tell: ["stat.statDenyBonus"], until: { at: "turnEnd", name: attacker.name } });
  table.report("combat.wardpulse.blocked", { attacker: attacker.actorName });
}

const stonewardenCost = occ => ({ op: "flag", who: occ.owner, key: "stonewardenUsed", value: true });
const hpAfter = half => half.hpAfter ?? half.predictedHP;
const becameBloodied = half => {
  const line = half.bloodied ?? half.maxHP / 2;
  return half.hp > line && hpAfter(half) <= line;
};
const healing = (owner, total) => [{ op: "heal", who: owner, amount: total }, { label: "applyHealing", tell: ["heal", { total }] }];
const shown = (got, rolled) => {
  const done = got?.taken ?? got?.healed;
  return Number.isFinite(done) ? done : rolled;
};
const rollNote = (got, dealt, rolled = dealt) => {
  if (shown(got, dealt) === dealt) return null;
  return rolled === dealt ? ["cards.receipt.rolled", { rolled }] : ["cards.receipt.rolledSaved", { rolled, saved: dealt }];
};

async function stonewarden(table, occ) {
  const { owner, half } = occ;
  if (await table.fact("flag", owner, "stonewardenUsed") || !half || !becameBloodied(half)) return;
  const total = await table.roll("heal", occ.die, { label: "healing" });
  await table.spend("use", stonewardenCost(occ));
  const got = placed(owner) ? await table.apply("heal", ...healing(owner, total)) : null;
  table.report("combat.stonewarden.flared", { name: owner.actorName, total: shown(got, total) }, null, rollNote(got, total));
}

async function stonewardenProne(table, occ) {
  const { owner } = occ;
  const total = await table.roll("heal", occ.die, { label: "healing" });
  await table.spend("use", stonewardenCost(occ));
  const got = placed(owner) ? await table.apply("heal", ...healing(owner, total)) : null;
  table.report("combat.stonewarden.prone", { name: owner.actorName, total: shown(got, total) }, null, rollNote(got, total));
}

const ashenmantleCost = occ => ({ op: "flag", who: occ.owner, key: "ashenmantleUsed", value: true, per: "rest" });

async function ashenmantle(table, occ) {
  const { owner, half } = occ;
  if (await table.fact("flag", owner, "ashenmantleUsed") || !half || !becameBloodied(half)) return;
  await table.spend("use", ashenmantleCost(occ));
  const img = "icons/magic/symbols/elements-air-earth-fire-water.webp";
  const flags = effectKey => ({ effectKey, sourceItem: occ.item.id });
  await table.apply("resist", {
    op: "effect",
    who: owner,
    effect: fixedEffect(occ, "ashenmantleResistance", img, { name: "ashenmantle", changes: [{ resist: "all" }], flags: flags("ashenmantleResistance") })
  }, { label: "applyEffect", tell: ["stat.statResistAll"], rounds: 1 });
  await table.apply("hold", {
    op: "effect",
    who: owner,
    effect: fixedEffect(occ, "ashenmantleImmovable", img, { flags: flags("ashenmantleImmovable") })
  }, { label: "addReminder", tell: ["immovable"], rounds: 1 });
  table.report("combat.ashenmantle.erupted", { name: owner.actorName });
}

async function forgebell(table, occ) {
  const { owner, target } = occ;
  if (occ.combo === "ember-surge" || !placed(owner) || !placed(target)) return;
  const allies = await table.who("allies", 30);
  if (!allies.length) {
    const feet = await table.idleRoll("distance", occ.die) * 5;
    table.report("combat.forgebell.rang", { ally: { text: "combat.forgebell.noAllies" }, distance: feet });
    return;
  }
  const feet = await table.roll("distance", occ.die, { label: "distance" }) * 5;
  const called = await table.choose("ally", allies, {
    title: ["combat.forgebell.dialogTitle"],
    text: ["combat.forgebell.rang", { ally: { text: "combat.forgebell.anAlly" }, distance: feet }]
  });
  for (const ally of called) {
    const dash = await table.apply(`dash.${ally.key}`, { op: "dash", who: ally, to: target, feet }, {
      label: "move",
      labelData: { name: ally.name },
      tell: ["dash", { distance: feet, to: target.name }],
      only: "dash"
    });
    if (!dash) continue;
    const went = dash.distance > 0;
    table.report(`combat.forgebell.${went ? "moved" : "blocked"}`, { ally: ally.name, target: target.name, distance: went ? dash.distance : feet, remaining: dash.remaining });
  }
}

const dealt = (total, type) => (type ? { tell: ["damage", { total, type: { damageType: type } }] } : { tell: ["damagePlain", { total }] });
const brands = (die, type, by) => (type ? { tell: ["branded", { die, by, type: { damageType: type } }] } : { tell: ["brandedPlain", { die, by }] });

async function emberbrand(table, occ) {
  const { owner, target } = occ;
  if (!target?.actor) return;
  const type = await table.flip("element", ["fire", "radiant"]);
  const dtype = { damageType: type };
  await table.apply("brand", {
    op: "effect",
    who: target,
    brandBy: owner,
    replace: { effectKey: "emberbranded" },
    effect: fixedEffect(occ, "emberbranded", "icons/magic/fire/flame-burning-campfire-yellow-blue.webp", {
      until: { at: "turnStart", of: owner },
      description: { die: occ.die, dtype },
      flags: { sourceItem: occ.item.id, effectKey: "emberbranded", damageDie: occ.die, damageType: type }
    })
  }, { label: "applyEffect", ...brands(occ.die, type, owner.name), until: { at: "turnStart", name: owner.name } });
  table.report("combat.emberbrand.ignited", { target: target.actorName, die: occ.die, actor: owner.actorName, dtype });

  if (occ.combo !== "ember-surge" || !placed(owner)) return;
  const feet = await table.roll("surge", occ.die, { label: "distance" }) * 5;
  const allies = await table.who("allies", 30);
  const ally = allies.length ? allies.map(a => a.name).join(", ") : { text: "combat.forgebell.nearbyAllies" };
  table.note("combat.forgebell.rang", { ally, distance: feet });
  table.report("combat.forgebell.rang", { ally, distance: feet });
}

const ASH = { core: true, dc: 14, ability: "con", status: "poisoned", type: "poison", rounds: 3, color: "#8B8000" };

async function cloudSave(table, victim, cloud, key) {
  const flavor = cloud.core ? ["saves.ashcloud", { dc: cloud.dc }] : ["engine.saveFlavor", { rune: cloud.name, dc: cloud.dc }];
  return await table.save(`${key}.save`, victim, cloud.ability, cloud.dc, { flavor }) === "failed";
}

async function cloudBurn(table, victim, cloud, key, sourceItem) {
  if (!await cloudSave(table, victim, cloud, key)) return;
  const total = await table.roll(`${key}.roll`, cloud.die, { label: "runeDamage", dtype: cloud.type });
  await cloudHarm(table, victim, cloud, key, total, sourceItem);
}

async function cloudHarm(table, victim, cloud, key, total, sourceItem) {
  const got = await table.apply(`${key}.damage`, { op: "damage", who: victim, amount: total, type: cloud.type ?? null, sourceItem }, { label: "applyDamage", ...dealt(total, cloud.type) });
  if (cloud.status) {
    const condition = { statusId: cloud.status };
    await table.apply(`${key}.status`, { op: "status", who: victim, status: cloud.status }, { label: "applyCondition", tell: ["condition", { status: condition }] });
  }
  if (cloud.core) table.report("combat.ashcloud.failed", { name: victim.name, total: shown(got, total) }, victim, rollNote(got, total));
  else if (cloud.type) table.report("engine.cloudTickTyped", { name: victim.name, total: shown(got, total), rune: cloud.name, dtype: { damageType: cloud.type } }, victim, rollNote(got, total));
  else table.report("engine.cloudTick", { name: victim.name, total: shown(got, total), rune: cloud.name }, victim, rollNote(got, total));
}

async function placeCloud(table, occ, at, cloud, key, immediate = true) {
  const center = await table.posted("spot", at);
  const down = await table.apply(key, { op: "cloud", at, center, by: occ.owner, ...cloud }, {
    label: "placeCloud",
    tell: [center ? "cloud" : "cloudHere", { radius: 7.5, name: at.name }],
    rounds: cloud.rounds
  });
  if (!down || !immediate) return;
  const inside = await table.who(cloud.affects === "enemies" ? "cloudEnemies" : "cloudAll");
  const failed = [];
  let waiting = null;
  await table.each(inside, async victim => {
    try {
      if (await cloudSave(table, victim, cloud, `${key}.${victim.key}`)) failed.push(victim);
    } catch (err) {
      waiting ??= err;
    }
  });
  if (failed.length) {
    const total = await table.roll(`${key}.roll`, cloud.die, { label: "runeDamage", dtype: cloud.type });
    await table.each(failed, victim => cloudHarm(table, victim, cloud, `${key}.${victim.key}`, total, occ.item.uuid));
  }
  if (waiting) throw waiting;
}

async function ashcloud(table, occ) {
  const at = placed(occ.target);
  if (!at) return;
  const blight = occ.combo === "blight-field" ? occ.target : null;
  await placeCloud(table, occ, at, { ...ASH, affects: "enemies", die: occ.die, name: occ.item.name, blight }, "cloud");
  table.report("combat.ashcloud.erupted");
}

async function wasteblight(table, occ) {
  const target = occ.target;
  if (!target?.actor) return;
  const blight = occ.combo === "blight-field";
  await table.apply("poison", { op: "status", who: target, status: "poisoned" }, { label: "applyCondition", tell: ["condition", { status: { statusId: "poisoned" } }] });
  await table.apply("blight", {
    op: "effect",
    who: target,
    replace: { effectKey: "wasteblight" },
    effect: fixedEffect(occ, "wasteblight", "icons/magic/nature/plant-poison-spit-green.webp", {
      rounds: 10,
      flags: { sourceItem: occ.item.id, effectKey: "wasteblight", damageDie: occ.die, blightField: blight }
    })
  }, { label: "applyEffect", tell: ["contagionWhile", { status: { statusId: "poisoned" } }], rounds: 10 });
  table.report("combat.wasteblight.poisoned", { target: target.actorName });
}

const SCRIPTED = { emberbrand, ashcloud, wasteblight, stonecleft, sandgrasp, mirageward, ruinmark, burntrace, sandhold, undertow, scorcheye, emberveil, forgeshield, wardpulse, stonewarden, ashenmantle, forgebell };
export const hasScripted = key => Object.hasOwn(SCRIPTED, key);

const SCRIPTED_COST = { wardpulse: wardpulseCost, stonewarden: stonewardenCost, ashenmantle: ashenmantleCost };

async function damage(table, occ, action, target, { halved, index }) {
  const heals = action.kind === "heal";
  const key = `${index}.${target.key}`;
  const critical = !!occ.isCritical && !heals && !occ.def?.save && action.target === "target";
  let total = await table.roll(`${key}.roll`, resolveDie(action, occ), { label: heals ? "healing" : "runeDamage", ...(critical ? { critical } : {}), ...(heals ? {} : { dtype: action.dtype }) });
  if (heals) {
    const got = await table.apply(`${key}.apply`, { op: "heal", who: target, amount: total }, {
      label: "applyHealing",
      tell: ["heal", { total }]
    });
    table.line("engine.healed", { name: target.name, total: shown(got, total) });
    const note = rollNote(got, total);
    if (note) table.line(...note);
    return;
  }
  const rolled = total;
  if (halved) total = Math.floor(total / 2);
  if (total <= 0) {
    table.tell("noDamage", { name: target.name });
    return;
  }
  const type = { damageType: action.dtype };
  const got = await table.apply(`${key}.apply`, { op: "damage", who: target, amount: total, type: action.dtype ?? null, sourceItem: occ.item.uuid, ...(halved ? { rolled } : {}) }, {
    label: "applyDamage",
    tell: [halved ? "damageHalf" : "damage", { total, type }]
  });
  table.line(halved ? "engine.damagedHalf" : "engine.damaged", { name: target.name, total: shown(got, total), type });
  const note = rollNote(got, total, rolled);
  if (note) table.line(...note);
}

const runeLabel = occ => occ.label ?? occ.def.name;

const source = occ => ({ rune: { id: occ.def.id, name: runeLabel(occ) }, item: occ.item });

async function duration(table, occ, action, key) {
  if (action.rounds === "die") return Math.max(1, await table.roll(`${key}.rounds`, resolveRoundsDie(action, occ), { label: "duration" }));
  const n = Number(action.rounds);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function lasts(table, rounds, always = false) {
  if (!always && rounds === 1) return;
  table.line(rounds === 1 ? "engine.lastsRound" : "engine.lastsRounds", { rounds });
}

async function stat(table, occ, action, target, { index }) {
  const key = `${index}.${target.key}`;
  const rounds = await duration(table, occ, action, key);
  if (action.stat === "temp-hp") {
    const amount = await table.roll(`${key}.roll`, resolveDie(action, occ), { label: "tempHp" });
    const got = await table.apply(`${key}.apply`, { op: "tempHp", who: target, amount }, { label: "applyTempHp", tell: ["tempHp", { total: amount }] });
    table.line("engine.tempHp", { name: target.name, total: got?.total });
    return;
  }
  if (!STAT_TEXT[action.stat]) return;
  const walking = SPEED_STATS.has(action.stat) && action.speeds === "walk";
  const text = STAT_TEXT[action.stat] + (walking ? "Walk" : "");
  const op = { op: "stat", who: target, stat: action.stat, text, rounds, ...(SPEED_STATS.has(action.stat) ? { speeds: walking ? "walk" : "all" } : {}), ...source(occ) };
  if (action.stat === "speed-penalty") {
    const feet = await table.roll(`${key}.roll`, resolveDie(action, occ), { label: "speedLoss" }) * 5;
    const slowed = await table.apply(`${key}.apply`, { ...op, feet }, { label: "applyEffect", tell: [walking ? "slowedWalk" : "slowed", { distance: feet }], rounds });
    if (slowed?.kept) table.line("cards.kept", { name: target.name, effect: runeLabel(occ) });
    else table.line(`engine.${text}`, { name: target.name, penalty: slowed?.penalty });
  } else {
    await table.apply(`${key}.apply`, op, { label: "applyEffect", tell: [`stat.${text}`], rounds });
    table.line(`engine.${text}`, { name: target.name });
  }
  lasts(table, rounds, true);
}

async function status(table, occ, action, target, { index }) {
  const condition = { statusId: action.status };
  const done = await table.apply(`${index}.${target.key}.apply`, { op: "status", who: target, status: action.status }, { label: "applyCondition", tell: ["condition", { status: condition }] });
  if (!saysHeld(table, done, target)) table.line("engine.status", { name: target.name, status: condition });
}

async function reminder(table, occ, action, target, { index }) {
  const key = `${index}.${target.key}`;
  const rounds = await duration(table, occ, action, key);
  await table.apply(`${key}.apply`, { op: "mark", who: target, key: `reminder.${index}`, description: action.text, rounds, ...source(occ) }, { label: "addReminder", tell: action.text, rounds });
  table.line("engine.reminder", { name: target.name, text: action.text });
  lasts(table, rounds);
}

async function move(table, occ, action, target, { index }) {
  const attacker = placed(occ.attacker);
  const anchor = attacker && target.key !== attacker.key ? attacker : placed(occ.owner);
  const from = target.key === anchor?.key ? placed(occ.target) ?? attacker : anchor;
  if (!from || from.key === target.key) return;
  const key = `${index}.${target.key}`;
  const feet = await table.roll(`${key}.roll`, resolveDie(action, occ), { label: "distance" }) * 5;
  const toward = action.dir === "toward";
  const moved = await table.apply(`${key}.apply`, { op: "shove", who: target, from, feet, toward }, {
    label: toward ? "applyPull" : "applyPush",
    tell: [toward ? "pull" : "push", { distance: feet, from: from.name }]
  });
  if (moved?.distance > 0) table.line(toward ? "engine.pulled" : "engine.pushed", { name: target.name, distance: moved.distance });
  else if (!saysHeld(table, moved, target)) table.line("engine.moveBlocked", { name: target.name });
}

async function teleport(table, occ, action, target, { index }) {
  const from = placed(occ.target)?.key === target.key ? placed(occ.owner) : placed(occ.target) ?? placed(occ.attacker);
  if (!from || from.key === target.key) return;
  const toward = teleportDir(action.dir, action.target) === "toward";
  const feet = teleportFeet(action.distance);
  const moved = await table.apply(`${index}.${target.key}.apply`, { op: "blink", who: target, from, feet, toward }, {
    label: "applyBlink",
    tell: [toward ? "blinkToward" : "blinkAway", { distance: feet, from: from.name }]
  });
  if (moved?.distance > 0) table.line(toward ? "engine.teleportToward" : "engine.teleportAway", { name: target.name, distance: moved.distance });
  else if (!saysHeld(table, moved, target)) table.line("engine.teleportBlocked", { name: target.name });
}

async function light(table, occ, action, target, { index }) {
  await table.apply(`${index}.${target.key}.apply`, { op: "light", who: target, index, ...source(occ) }, { label: "applyLight", tell: ["light", { radius: 20 }], rounds: 1 });
  table.line("engine.light", { name: target.name, radius: 20 });
}

async function brand(table, occ, action, target, { index }) {
  const die = resolveDie(action, occ);
  const type = action.dtype ?? null;
  const dtype = type ? { damageType: type } : undefined;
  await table.apply(`${index}.${target.key}.apply`, {
    op: "mark", who: target, key: `brand.${index}`, text: [type ? "engine.brandDescTyped" : "engine.brandDesc", { die, rune: runeLabel(occ), by: occ.owner.name, dtype }],
    rounds: 1, flags: { brandDie: die, ...(type ? { brandType: type } : {}) }, brandBy: occ.owner, ...source(occ)
  }, { label: "applyEffect", ...brands(die, type, occ.owner.name), rounds: 1 });
  table.line(type ? "engine.brandTyped" : "engine.brand", { name: target.name, die, by: occ.owner.name, dtype });
}

async function contagion(table, occ, action, target, { index }) {
  const key = `${index}.${target.key}`;
  const rounds = await duration(table, occ, action, key);
  const die = resolveDie(action, occ);
  const affects = ["enemies", "allies"].includes(action.target) ? action.target : action.affects ?? "all";
  const needs = contagionNeeds(occ.def.actions ?? [], action);
  await table.apply(`${key}.apply`, {
    op: "mark", who: target, key: `contagion.${index}`, rounds,
    text: needs ? ["engine.contagionWhileDesc", { rune: runeLabel(occ), die, status: { statusId: needs } }] : ["engine.contagionDesc", { rune: runeLabel(occ), die }],
    flags: { contagionDie: die, contagionDc: action.dc ?? 13, contagionAbility: action.ability ?? "con", contagionStatus: action.status ?? "poisoned", contagionAffects: affects,
      ...(needs ? { contagionWhile: needs } : {}), ...(action.dtype ? { contagionType: action.dtype } : {}) },
    contagionBy: occ.owner, ...source(occ)
  }, { label: "applyEffect", tell: [needs ? "contagionWhile" : "contagion", needs ? { status: { statusId: needs } } : undefined], rounds });
  table.line("engine.contagion", { name: target.name });
  lasts(table, rounds);
}

const cloudAt = occ => placed(occ.target) ?? placed(occ.owner);

async function cloud(table, occ, action, target, { index }) {
  const def = occ.def;
  const at = cloudAt(occ);
  if (!at) return;
  await placeCloud(table, occ, at, {
    rune: def.id,
    name: runeLabel(occ),
    die: resolveDie(action, occ),
    dc: action.dc ?? def.save?.dc ?? 13,
    ability: action.ability ?? def.save?.ability ?? "con",
    status: action.status ?? null,
    affects: action.affects ?? "all",
    rounds: action.rounds ?? 3,
    type: action.dtype ?? null,
    color: def.color ?? "#8B8000"
  }, `${index}.cloud`, !!action.immediate);
  table.line("engine.cloud", { rune: runeLabel(occ) });
}

const dashRadius = action => Number(action.radius) || 30;

async function allyDash(table, occ, action, target, { index }) {
  const struck = placed(occ.target);
  if (!placed(occ.owner) || !struck) return false;
  const allies = await table.who("allies", dashRadius(action));
  if (!allies.length) {
    const feet = await table.idleRoll(`${index}.roll`, resolveDie(action, occ)) * 5;
    table.line("engine.allyDashNone", { distance: feet });
    return;
  }
  const feet = await table.roll(`${index}.roll`, resolveDie(action, occ), { label: "distance" }) * 5;
  const called = await table.choose(`${index}.ally`, allies, { title: runeLabel(occ), text: ["engine.allyDashPick", { distance: feet }] });
  if (!called.length) return false;
  for (const ally of called) {
    const dash = await table.apply(`${index}.dash.${ally.key}`, { op: "dash", who: ally, to: struck, feet }, {
      label: "move",
      labelData: { name: ally.name },
      tell: ["dash", { distance: feet, to: struck.name }],
      only: `${index}.dash`
    });
    if (!dash) continue;
    const went = dash.distance > 0;
    table.line(went ? "engine.allyDashMoved" : "engine.allyDashBlocked", { ally: ally.name, target: struck.name, distance: went ? dash.distance : feet });
  }
}

async function guardianRush(table, occ, action, target, { index }) {
  const { owner, attacker } = occ;
  const ally = occ.target;
  if (!placed(owner) || !placed(ally) || !placed(attacker)?.actor || !occ.combat) return false;
  if (!await table.fact("reach", owner, ally)) return false;
  const accepted = await table.confirm(`${index}.react`, {
    by: owner,
    label: "useReaction",
    until: "turn",
    dialog: { title: runeLabel(occ), content: ["engine.guardianRushConfirm", { actor: owner.name, ally: ally.name }], paragraph: true }
  });
  if (!accepted) return false;
  const rush = await table.apply(`${index}.rush`, { op: "rush", who: owner, to: ally, facing: attacker }, {
    label: "move",
    labelData: { name: owner.name },
    tell: ["rush", { ally: ally.name }]
  });
  if (rush?.stuck) {
    table.warn("engine.guardianRushNoPath", { name: owner.name });
    return false;
  }
  const guarded = await table.apply(`${index}.disadvantage`, {
    op: "stat", who: attacker, stat: "disadv-attack", text: "statDisadvAttack", rounds: 1, until: { at: "roundEnd" }, key: `guardianRush.${index}`, ...source(occ)
  }, {
    label: "applyDisadvantage",
    needs: { adjacent: [owner, ally], after: `${index}.rush`, why: ["mustReach", { name: owner.name, ally: ally.name }] },
    tell: ["stat.statDisadvAttack"],
    rounds: 1
  });
  if (guarded) table.line("engine.guardianRush", { name: owner.name, ally: ally.name, attacker: attacker.name });
  else if (rush) table.line("engine.guardianRushPartial", { name: owner.name, ally: ally.name });
}

const ACTIONS = { damage, stat, status, reminder, move, teleport, light, allyDash, guardianRush, brand, contagion, cloud };

export const ACTION_ROLES = {
  allyDash: action => [["allies", dashRadius(action)]],
  cloud: action => (action.immediate ? [[action.affects === "enemies" ? "cloudEnemies" : "cloudAll"]] : [])
};

const runeCost = occ => (occ.def.uses?.per
  ? { op: "use", who: occ.holder, rune: occ.def.id, per: occ.def.uses.per, ...(occ.attack ? { attack: occ.attack, combatId: occ.combat, round: occ.round } : {}),
    ...(occ.def.uses.lands ? { when: "reached" } : {}) }
  : null);

async function rune(table, occ) {
  const def = occ.def;
  if (def.actions?.some(action => action.type === "cloud") && cloudAt(occ)) await table.posted("spot", cloudAt(occ));
  let saved = false;
  let saveRolled = false;
  let saverName = null;
  if (def.save && !occ.skipSave) {
    if (def.save.critAutoFails && occ.isCritical) {
      saveRolled = true;
      table.tell("critFails");
    } else {
      const saver = (await table.who(def.save.who))[0];
      if (saver?.actor) {
        const flavor = ["engine.saveFlavor", { rune: runeLabel(occ), dc: def.save.dc }];
        saved = await table.save("save", saver, def.save.ability, def.save.dc, { flavor }) === "passed";
        saveRolled = true;
        saverName = saver.name;
      } else if (!saver) {
        const ability = { ability: def.save.ability };
        table.tell("saveAtTable", { ability, dc: def.save.dc }, ["saveAtTableNoDc", { ability }]);
      }
    }
  } else if (def.save) {
    table.tell("alwaysLands");
  }
  const lands = !!def.uses?.lands && saveRolled;
  const stopped = saved && (def.actions ?? []).every(action => action.type !== "scripted" && (action.onSave ?? "negate") === "negate");
  if (lands && !stopped) await table.spend("use", runeCost(occ));

  let fired = false;
  let skipped = 0;
  const actions = (def.actions ?? []).map((action, index) => ({ action, index }));
  await table.each(actions, async ({ action, index }) => {
    if (action.type === "scripted") {
      if (!SCRIPTED[action.key]) return;
      await SCRIPTED[action.key](table, occ);
      fired = true;
      return;
    }
    const gate = saveRolled ? (action.onSave ?? "negate") : "full";
    if (saved && gate === "negate") {
      skipped++;
      return;
    }
    const meta = ACTION_TYPES[action.type];
    if (!meta) return;
    const env = { halved: saved && gate === "half", index };
    const targets = meta.point ? [null] : await table.who(action.target, action.radius);
    await table.each(targets, async target => {
      if (!meta.point && !target?.actor) return;
      const result = await ACTIONS[action.type](table, occ, action, target, env);
      if (result !== false) fired = true;
    });
  });

  if (actions.length && skipped === actions.length) table.tell("noEffect");
  if (saveRolled && saved && table.lineCount() === 0 && saverName) {
    table.line("engine.resisted", { name: saverName, rune: runeLabel(occ) });
  }
  table.post(def.name, runeLabel(occ));
  if (!lands && (fired || table.lineCount())) await table.spend("use", runeCost(occ));
}

async function brandTick(table, occ) {
  const { target, brand: mark } = occ;
  const total = await table.roll("damage", occ.die, { label: "runeDamage", dtype: mark.type, ...(occ.isCritical ? { critical: true } : {}) });
  const got = await table.apply("damage", { op: "damage", who: target, amount: total, type: mark.type, sourceItem: occ.item.uuid }, { label: "applyDamage", ...dealt(total, mark.type) });
  table.report(mark.core ? "combat.emberbrand.tick" : mark.type ? "engine.brandTickTyped" : "engine.brandTick", { name: target.actorName, total: shown(got, total), rune: mark.name, dtype: mark.type ? { damageType: mark.type } : "" }, null, rollNote(got, total));
}

async function cloudTick(table, occ) {
  const { target, cloud: fog } = occ;
  if (fog.burns) await cloudBurn(table, target, fog, "tick", occ.item.uuid);
  if (!fog.blight || await table.fact("held", target, "scorcheye")) return;
  await table.apply("scorcheye", {
    op: "effect",
    who: target,
    replace: { effectKey: "scorcheye" },
    effect: fixedEffect(occ, "scorcheyeBlightField", "icons/magic/perception/eye-ringed-glow-angry-red.webp", { origin: fog.template, until: { at: "turnStart", of: target }, flags: { effectKey: "scorcheye" } })
  }, { label: "addReminder", tell: ["noConcealment"], until: { at: "turnStart", name: target.name } });
}

async function contagionSpread(table, occ) {
  const { target, plague } = occ;
  const type = plague.core ? "poison" : plague.type ?? null;
  if (await table.save("save", target, plague.ability, plague.dc, { flavor: ["saves.wasteblight", { dc: plague.dc }] }) !== "failed") {
    table.report(plague.core ? "combat.wasteblight.resisted" : "engine.contagionResisted", { name: target.actorName, rune: plague.name }, target);
    return;
  }
  await table.apply("status", { op: "status", who: target, status: plague.status }, { label: "applyCondition", tell: ["condition", { status: { statusId: plague.status } }] });
  const total = await table.roll("damage", occ.die, { label: "runeDamage", dtype: type });
  const got = placed(target) ? await table.apply("damage", { op: "damage", who: target, amount: total, type, sourceItem: occ.item.uuid }, { label: "applyDamage", ...dealt(total, type) }) : null;
  table.report(plague.core ? "combat.wasteblight.spread" : type ? "engine.contagionSpreadTyped" : "engine.contagionSpread",
    { name: target.actorName, total: shown(got, total), rune: plague.name, ...(type && !plague.core ? { dtype: { damageType: type } } : {}) }, target, rollNote(got, total));
}

async function swing(table, occ) {
  for (const name of occ.swing.sheetless) table.tell("noSheet", { name });
  await table.aim("aim", { by: occ.owner, hits: occ.swing.hits ?? null });
}

async function byHand(table, occ) {
  const { op, label, labelData, tell } = occ.move;
  await table.apply("move", op, { label, labelData, tell });
}

export const RULES = { rune, vanguard, stonewardenProne, brandTick, cloudTick, contagionSpread, swing, byHand };

const AROUND = new Set(["self", "allies", "enemies", "area", "party", "attacker"]);
const NO_STRUCK_CREATURE = new Set(["damage", "stat", "status", "reminder", "light", "brand", "contagion"]);

export function needsTarget(def) {
  if (def.save && !AROUND.has(def.save.who)) return true;
  const actions = Array.isArray(def.actions) ? def.actions : [];
  return actions.some(action => !NO_STRUCK_CREATURE.has(action.type) || !AROUND.has(action.target));
}

const scriptedCost = occ => SCRIPTED_COST[occ.def.actions?.find(action => action.type === "scripted")?.key]?.(occ);

export const RULE_COST = { rune: occ => scriptedCost(occ) ?? runeCost(occ), vanguard: vanguardCost, stonewardenProne: stonewardenCost };

export const RULE_ROLES = {
  stonecleft: occ => (occ.combo === "rift-break" ? ["party"] : []),
  forgeshield: occ => [["allies", forgeshieldRadius(occ)]],
  forgebell: () => [["allies", 30]],
  emberbrand: occ => (occ.combo === "ember-surge" ? [["allies", 30]] : []),
  ashcloud: () => ["cloudEnemies"]
};
