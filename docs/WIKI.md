# GM Tools: Upgradable Runic Items

## Table of Contents

1. [The Solvarian Runecraft Panel](#the-solvarian-runecraft-panel)
2. [Runic Power](#runic-power)
3. [Runic Empowerment](#runic-empowerment)
4. [Runic Legacy](#runic-legacy)
5. [Combo Runes](#combo-runes)
6. [Chat Cards](#chat-cards)
7. [Rarity System](#rarity-system)
8. [Rune Presets](#rune-presets)
9. [Visual Indicators](#visual-indicators)
10. [Settings and Access Control](#settings-and-access-control)
11. [Runeforge - Custom Runes](#runeforge---custom-runes)
12. [Tips and Common Questions](#tips-and-common-questions)
13. [Requirements and Compatibility](#requirements-and-compatibility)

---

## The Solvarian Runecraft Panel

The Solvarian Runecraft panel appears in the **Details** tab of any weapon or armor item sheet. It has three sections:

- **Runic Power** - sockets for active combat runes (up to 3)
- **Runic Empowerment** - sockets for ability score boosts (up to 5)
- **Runic Legacy** - sockets for a feat and a spell

Click any empty socket to open the picker for that slot. Click a filled socket to change it. The panel is read-only when the sheet is not in edit mode, or when the user's role is below the configured minimum in settings.

The **rarity badge** in the panel header updates automatically and shows the item's current runic tier based on how many slots are filled.

Items must be **equipped** to activate rune effects. Items requiring attunement must also be attuned.

---

## Runic Power

Each item can hold up to **3 power runes**. The available runes depend on the item type: melee weapons, ranged weapons, and armor each have their own pool. No rune can appear twice on the same item.

Clothing, rods, trinkets and wondrous items count as armor when they have an AC value of their own. Version 1.1 let you inscribe the ones without, and wands too. Items you inscribed back then keep their rune panel and work as armor.

Runes go off through Foundry's hooks so there are no macros to set up. With **Rune Automation** on Automatic they resolve by themselves. On Chat cards each rune posts a card and waits for the table to roll and apply it (see [Chat Cards](#chat-cards)).

A few effects impose disadvantage on attack rolls (Burntrace, Vanguard's Guardian's Rush, and the Crystal Anchor combo). These are applied through a midi-qol flag. With midi-qol installed the disadvantage is enforced automatically. Without it, the effect still appears on the target as a reminder for you to apply by hand. Wardpulse/Ironwall use the same pattern for bonus-action denial. Mirageward is a reminder with or without midi-qol, since midi-qol can only mark a whole reaction as used. See [Requirements and Compatibility](#requirements-and-compatibility).

Built in rune and combo damage has its damage type, so the target's resistance, vulnerability and immunity apply normally. All rune damage counts as magical, so resistance or immunity to nonmagical attacks doesn't reduce it. The weapon's own damage does too, since a weapon with runes is marked Magical (see [Rarity System](#rarity-system)). A Forge rune's brand, cloud and contagion deal the damage type picked for them in the Runeforge, or no type if none was. When dnd5e applies a different amount than the roll, because of a resistance or because the creature was near full HP, the chat line gives what dnd5e applied and then the roll.

Rune damage that a hit deals to the creature it struck, with no saving throw, is part of that attack. On a critical hit it's rolled as dnd5e rolls critical damage, so dnd5e's **Maximize Dice** and **Multiply Modifiers** settings count for it too. Damage that comes with a save, or from a cloud or a contagion, isn't doubled.

Speed effects lower every speed the creature has: walking, flying, swimming, climbing and burrowing. A speed loss never takes a speed below 5 ft, and everything comes back when the effect ends. Foundry doesn't make a flying creature fall when its flying speed drops to 0, so decide that at the table.

A speed effect that lands while the creature is grappled, prone or stopped by another effect still covers its flying, swimming and other speeds, so they're stopped, halved or slowed once it's free. A speed loss is worked out from the speeds it has once free.

A rune's effect doesn't stack with itself. A second one replaces the first and starts its time again, except when the first is stronger: a bigger speed loss is kept, and so is Crystal Anchor's Burntrace mark when a plain Burntrace hits.

An effect whose text names a turn ends at that turn, like Mirageward's "until the start of your next turn" or Wardpulse's "until the end of their next turn". An effect that lasts a number of rounds ends that many rounds after its rune went off.

### Melee Runes

**Stonecleft** - On a hit, the target makes a DC 13 Strength save or is pushed `{die}`x5 ft away and has their movement halved for 1 round. On a critical hit, they automatically fail the save.

**Mirageward** - On a hit, the target loses the ability to make opportunity attacks until the start of your next turn.

**Emberbrand** - On a critical hit, the target is branded with ember fire. Until the start of your next turn, you and your allies deal an extra `{die}` fire or radiant damage each time you hit it, picked at random when the brand goes on. Hits from the target's own side don't set it off.

**Sandgrasp** - On a hit, the target makes a DC 15 Strength save or their speed is reduced by `{die}`x5 ft until the end of their next turn.

**Ruinmark** - On a hit, the target's AC is reduced by 2 for `{die}` rounds.

**Forgebell** - On a hit, one ally within 30 ft may use their reaction to move up to `{die}`x5 ft toward the target.

### Ranged Runes

**Burntrace** - On a hit, the target suffers disadvantage on attack rolls for 1 round. Another hit renews the mark, including one after the first mark has run out.

**Sandhold** - On a hit, the target's movement speed is reduced by `{die}`x5 ft for 1 round. A second hit that rolls a smaller reduction leaves the bigger one in place.

**Ashcloud** - On a hit, a cloud of ash erupts at the impact point. Your enemies in the cloud make a DC 14 Constitution save or are poisoned and take `{die}` poison damage. When the cloud appears everyone in it saves on their own, and the damage is rolled once for all who fail. The cloud lasts 3 rounds, and a creature that starts its turn inside it makes the save again. A monster's cloud catches the party in the same way.

**Undertow** - On a hit, the target is pulled `{die}`x5 ft toward you.

**Scorcheye** - On a hit, the target cannot benefit from cover or invisibility until the start of your next turn.

**Wasteblight** - On a hit, rift corruption spreads through the target. While the target is poisoned, your enemies ending their turn adjacent to it make a DC 13 Constitution save or become poisoned and take `{die}` poison damage. Curing the target's poison stops the spread straight away, and a target immune to poison doesn't spread it. The creatures it poisoned stay poisoned until they're cured, and they don't spread it themselves.

### Armor Runes

**Emberveil** - Grants a passive AC bonus based on runic rarity (see Rarity System). When struck by a melee attack, the attacker is pushed `{die}`x5 ft directly away and cannot re-enter your space until the start of their next turn.

**Stonewarden** - When the wearer becomes Bloodied, which is half HP or less unless your world changes it, the rune flares and restores `{die}` HP. It also flares if the wearer falls prone while Bloodied. Once per combat.

**Vanguard** - When an ally is struck by a melee attack, the wearer may use their reaction to move adjacent to that ally. If they reach the ally's side, the attacker suffers disadvantage on all attacks until the end of the round. If they can't get there, they move as close as they can and the attacker takes no penalty. Once per combat.

**Wardpulse** - When struck by a melee attack, the attacker makes a DC 14 Constitution save or loses their bonus action until the end of their next turn. Once per round.

**Forgeshield** - When struck by a melee attack, allies within 10 ft of the wearer gain +2 AC for 2 rounds.

**Ashen Mantle** - When the wearer becomes Bloodied for the first time, they gain resistance to all damage types for 1 round and cannot be moved or knocked prone while the resistance is active. Once per rest. The module's own runes respect that: a rune's push, pull, teleport or Prone does nothing to the wearer for that round and says so. Moves from other sources are yours to rule on.

### The Effect Die (`{die}`)

Many rune descriptions reference `{die}`. This die is determined by the item's runic rarity:

| Rarity | Die |
|--------|-----|
| Common | 1d4 |
| Uncommon | 1d4 |
| Rare | 1d6 |
| Very Rare | 1d8 |
| Legendary | 1d10 |

### Distance and Units

Rune descriptions and effects that involve distance (pushes, radii, teleports, light) read your scene's grid distance and dnd5e's "Use Metric Length Units" setting, and convert automatically. Descriptions display in whichever unit the world is set to, and movement math scales to the scene's actual grid distance.

---

## Runic Empowerment

Up to **5 empowerment slots** can be filled. Each slot boosts one ability score by +1. The same stat can be chosen multiple times:

| Inscriptions of same stat | Total Bonus |
|--------------------------|-------------|
| 1 | +1 |
| 2 | +2 |
| 3 | +3 |
| 4 | +4 |
| 5 | +5 |

**Stat cap:** No stat can be pushed above 30. The picker hides any option that would exceed this limit for the actor currently holding the item. This check runs at selection time. Items moved between actors or configured via presets may still produce situations that go over the cap, which the crack indicator flags for user with sufficient right to resolve manually.

Available stats: STR, DEX, CON, INT, WIS, CHA

The empowerment boost is applied as an ActiveEffect on the actor and updates automatically as slots change.

---

## Runic Legacy

Two legacy slots allow inscribing a **feat** and a **spell** from any compendium loaded in the world. On equip (and attunement if required), the feat or spell is granted as an item directly on the actor's sheet, labeled with the source item's name in parentheses for convenience.

When the item is unequipped the feat or spell leaves the sheet, and it comes back as you left it when the item is equipped again: spent uses stay spent and any changes you made to it are kept. A short or long rest still recovers its uses while the item is put away. Picking a different feat or spell, or moving the item to another character, grants a fresh copy.

### Using the Legacy Picker

The legacy picker searches across all loaded Item compendiums. On first use per session, you may see a brief "Loading compendium data..." message while it **lazy-loads** the list. After that it opens instantly.

Type to filter. Results show the item's icon, name, and level (for spells). Click to inscribe that option into the slot.

### Removing a Legacy Grant

Clearing the legacy slot from the picker removes the granted feat or spell from the actor.

### Conflicts

If another equipped runic item on the same actor has already granted the same feat or spell, a crack indicator appears on the legacy section of both items explaining which item already holds the grant. The grant still applies but the conflict is flagged for the user of sufficient rights to resolve.

---

## Combo Runes

When all three power slots are filled with a specific trio of runes, a **combo** activates. A fourth slot appears in the power section with a cool animation. The socket etches itself into existence, then the glyph draws in. The combo slot is non-clickable, display-only, and does not contribute to rarity but it does grant combo abilities/features.

Hover the combo slot to see its name and effect description.

With Foundry's Photosensitivity Mode or your computer's reduce motion setting on, the combo slot fades in without its bright flare or flames, and the glows, glints and crack embers on sockets hold still.

Removing any of the three paired runes dissolves the combo slot and you lose that boon.

### Melee Combos

**Ember Surge** - Emberbrand + Ruinmark + Forgebell
On an Emberbrand crit, Ruinmark's AC crack applies to all attacks while the target burns and Forgebell calls all nearby allies forward at once.

**Rift Break** - Stonecleft + Sandgrasp + Mirageward
When Stonecleft lands, Sandgrasp triggers with no save and Mirageward shields the entire party from opportunity attacks for the round.

### Ranged Combos

**Crystal Anchor** - Undertow + Sandhold + Burntrace
Undertow's pull triggers Sandhold automatically, dropping speed to zero. Burntrace's disorientation extends to all ability checks.

**Blight Field** - Wasteblight + Ashcloud + Scorcheye
The Ashcloud follows the blighted target as they move. Anyone in the cloud loses cover and invisibility.

### Armor Combos

**Ironwall** - Emberveil + Wardpulse + Forgeshield
Emberveil's push triggers Wardpulse with no save, and Forgeshield's AC bonus extends to all allies within 20 ft.

**Morrain's Resolve** - Vanguard + Stonewarden + Ashen Mantle
Guardian's Rush becomes a free action the wearer can take once per round, up from once per combat. They rush to protect allies without spending their reaction.

---

## Chat Cards

Out of the box a rune resolves by itself: the save is rolled with no roll dialog, the token is pushed, the effect goes on. If your table would rather do that by hand, open the module settings and switch **Rune Automation** over to **Chat cards**. It's a world setting, so it applies to everyone at the table.

In this mode a rune that triggers posts a card to chat with its rule, and nothing else happens yet. The card has a button for each roll the rule needs and a button for each thing the rune would do, with what it does in small print under the button and the creatures it's for under **Targets**. What depends on a roll shows up on that roll's message once it's made.

Nothing is rolled or changed until someone presses a button. You can leave an Apply button alone and handle that part at the table, the card doesn't need finishing.

### Who Presses What

| Button | Who can press it |
|--------|------------------|
| A saving throw | The player who owns the creature that saves |
| A rune's own roll (distance, damage, duration) | The player whose character has the rune |
| An Apply button, or a Move button | The player who owns the creature it changes or moves |
| Use reaction | The player whose character would react |
| Place cloud | The player whose rune made the cloud, if their role has Foundry's **Create Measured Templates** permission, or **Create Regions** on Foundry 14 |

A GM can press any of them. A button you can't press is grayed out and the line under it says who can.

### What a Card Leaves Automatic

- What you gain by wearing or wielding the item: empowerment, legacy grants and a rune's passive AC.
- A cloud counting down its rounds and leaving, and a Blight Field cloud following its target.
- Effects running out, and uses coming back at the start of a combat or after a rest.

### Good to Know

- A rune with limited uses is spent by the first roll, choice or Apply on its card. Every card from the same attack shares that use, so they all keep working once it's spent. Another attack finds the rune used until the use comes back. Vanguard is spent when **Use reaction** is pressed, and with Morrain's Resolve the round's rush is spent when **Use Guardian's Rush** is pressed. Wardpulse is only used for the round when its save fails, the same as in Automatic.
- A button can be pressed again, the way dnd5e's own card buttons can. Pressing an Apply again applies it again: damage is dealt again, a push moves the token again, and an effect replaces its earlier copy. Pressing a roll again posts a new roll with its own Apply buttons. The card then follows the newest roll, and the earlier roll's message keeps its own buttons. **Use reaction** is pressed once.
- An effect that lasts rounds counts them from the turn its rune went off, so pressing its Apply later doesn't make it last longer. One whose text names a turn ends at that turn, so a Mirageward applied a turn late is gone at the start of your next turn all the same. If that point has already passed when Apply is pressed, the effect lasts until the same turn comes around again.
- A card follows the attack roll that set it off. A public roll's card is public. A Private GM Roll's card goes to the GMs, to whoever rolled and to the player whose character the rune is on, since they're the one who has to press its buttons. A Blind GM Roll's card goes to the GMs alone. It's the roller's own chat setting that counts, for that roll, and everything the card's buttons post goes to the same people. In Automatic the rune's chat lines and saves follow the roll the same way.
- A card from an item with an active combo also has the combo's name and what it changes, under the rune's own text. It's the same line the combo slot on the sheet shows.
- Something a rune left behind posts a card of its own when it acts again: a hit on a branded creature (rolled by whoever hit it), a turn that starts inside a cloud, and a turn that ends next to a creature carrying Wasteblight.
- Rune damage is applied with the card's **Apply damage** button, which goes through dnd5e, so resistance, vulnerability and immunity count. Weapon damage is rolled and applied from dnd5e's own attack card. Once it's applied, the card says how much dnd5e took off, and the roll after it when that's different. Healing says how much HP came back.
- Right click a rune's damage roll and dnd5e's own options for applying it as damage or healing are there, as on any damage roll. They work on the tokens you have selected. They don't know about the rune's save and the card won't read Applied, so use **Apply damage** for the creatures the rune hit.
- A cloud's first burst asks everyone inside for a save, and its damage roll shows up once someone has failed. That one roll goes to everyone who fails.
- A rune damage roll on a critical hit comes out as a dnd5e critical roll, doubled or maximized the way your dnd5e settings say.
- A rune that calls on one ally (Forgebell, the Ally Dash action) gives each ally in range a **Move** button. The first one pressed takes the others away.
- A cloud is placed with **Place cloud**, where its target stood when the rune went off, even if they've moved since. For Ashcloud, and for a Lingering Cloud set to **Erupts immediately on placement**, the creatures inside are asked to save once it's on the scene.
- Two people can apply different cards to the same creature at the same moment, and both count. If the GM leaves while one is being applied you get a warning, so check the creature before pressing it again.
- An attack with nothing targeted posts one card that waits for its target, as long as **Describe untargeted rune attacks** is on. Target the creature that was attacked and press **Use targeted token**. The attack roll is checked against that creature's AC, then the weapon's runes post their cards as usual, or the card marks a miss. The wielder's player or a GM can press it, and a GM has to be connected. A rune that only affects the wielder or the creatures around them doesn't wait, it posts its own card right away.
- **Use targeted token** can be pressed again too. If the wrong creature was picked, target the right one and press it. The roll is checked against that creature too, and on a hit the weapon's runes post their cards for it. Nothing is taken off the first creature, so remove anything already applied to it by hand. Armor runes, brands and the weapon's On Miss runes only go off the first time a creature is picked.
- An attack that hits more than one targeted creature posts one card with those creatures under **Targets**, since a weapon's runes affect one creature per attack. Press **Pick** beside the creature they're for and the runes post their cards for it. Armor runes and brands on the creatures that were hit go off right away, without waiting for the pick. **Pick** beside another creature posts the weapon's runes for that one too, and nothing is taken off the first. The same list shows up when **Use targeted token** is pressed with several creatures targeted and the roll hits more than one. In Automatic a **Which target?** window asks instead.
- The card follows dnd5e's **Challenge Visibility** and **Conceal NPC Descriptions** settings. Players who aren't shown a DC read the rule and the save without it.
- If a save is rolled privately or blind, everyone still sees whether it passed, without the total.
- A cursed rune on an unidentified item shows players "Unidentified Rune" on its card.
- If two people press the same Apply or **Use targeted token** at the same moment, it counts once. Two people pressing **Pick** on the same card at the same moment count as one pick, the first.
- Switching back to **Automatic** leaves the cards already in chat working.
- A GM has to be connected for cards to appear, the same as for Automatic. It doesn't matter which scene they're viewing.

### Troubleshooting

**A button is grayed out.** The line under it says why: the creature belongs to another player, a GM has to do it, something else has to happen first or the rune is used up.

**"This opportunity has passed."** A reaction is offered for the turn it was triggered in. Once that turn is over the card shows this line in place of the button. A rune used once per round or once per combat shows it too, on a card nobody used before that round or fight ended.

**"... isn't on the scene you're viewing."** Moves, lights and clouds need the token's scene open on your screen. View that scene and the button comes back.

**"... started applying this and it never finished."** Someone pressed the button and their Foundry went quiet before it was done, because it was closed, reloaded or lost its connection, so it may or may not have happened. Check the creature, then press the button again if it didn't. While a button is still working, for example a push waiting on a Region, the card keeps saying who is applying it.

**"... is applying this." doesn't go away on a push.** A Region has paused the move, for example a Teleport Token on Foundry 14 waiting for its question to be answered, or a Region script that never lets go. Answer the question, or move the creature where it should end up. That ends the push, and the card says how far it got.

---

## Rarity System

Rarity is calculated from the total number of inscribed rune slots:

- Power rune slots count **3 points** each (max 9 from 3 slots)
- Empowerment and legacy slots count **1 point** each (max 7 from 7 slots)
- Total maximum score: 16

| Rarity | Score Range |
|--------|------------|
| Common | 0 |
| Uncommon | 1-3 |
| Rare | 4-7 |
| Very Rare | 8-11 |
| Legendary | 12+ |

Armor with **Emberveil** also gains a passive AC bonus based on rarity: +1 (Uncommon/Rare), +2 (Very Rare), +3 (Legendary).

A weapon that's Uncommon or above is a magic item, so the module sets dnd5e's **Magical** property on it when its first rune, empowerment or legacy goes on, and its attacks get past resistance and immunity to nonmagical damage. Taking the last one off clears Magical again, unless the weapon was Magical before or has a magic bonus of its own. If you set or clear Magical yourself on a runic weapon, it stays the way you set it. Armor isn't marked.

Weapons inscribed with an earlier version of the module are marked the first time a GM loads the world. One that arrives later, inside an imported actor or scene or through Import Data, is marked as it comes in. Import Data and imported scenes need a GM connected for that.

From dnd5e 5.0 a weapon only needs attunement while it's Magical. A runic weapon is, so one set to **Attunement Required** has to be attuned for its runes to work, as on dnd5e 4.

---

## Rune Presets

Presets save and restore complete rune configurations (all power, empowerment, and legacy slots as their respective entries).

### Saving a Preset

Click the **bookmark icon** in the Solvarian Runecraft panel header. A dialog asks for a name. After confirming, the bookmark icon briefly flashes with a checkmark to confirm the save.

### Loading a Preset

Click the **folder icon** in the Solvarian Runecraft panel header. The picker shows only presets compatible with the current item's type (melee, ranged, or armor). Each entry in the list displays miniature power sockets with the actual rune glyphs and a rarity badge. Click an entry to apply it to the item.

### Managing Presets

Open **Module Settings -> Rune Presets** and click the management button. The preset manager dialog lists all saved presets grouped by Melee, Ranged, and Armor, each with a delete button and a confirmation prompt. Once deleted and confirmed, it's gone.

---

## Visual Indicators

### Rarity Badge

Updates automatically in the panel header as slots are filled.

### Combo Slot

Appears with a cool animation when all three power runes form a recognized trio. Dissolves when any of the three runes is removed.

### Crack Indicator

A colored crack appears over the relevant section's slot row when something requires the user's attention:

- **Empowerment crack** - appears in the color(s) of the offending stat(s) when the current empowerment configuration would push any stat on the attached actor above 30. The message lists which stats are over cap.
- **Legacy crack** - appears in feat (gold) and/or spell (blue) when a legacy UUID can no longer be found in any loaded compendium, or when another equipped runic item has already granted the same feat or spell.

The crack disappears automatically when the issue is resolved. No page reload needed.

---

## Settings and Access Control

**Minimum Role to Edit Runes** - Controls which users can open rune pickers and change inscriptions. Setting it to Trusted grants access to Trusted Player, Assistant GM, and Game Master. Players below the threshold see the Solvarian Runecraft panel in read-only mode.

**Compendium Cache** - The legacy picker loads feat and spell compendiums on first use each session. Use Clear Cache to empty it or Refresh Cache to rebuild from currently loaded compendiums without reloading the world.

**Rune Automation** - Whether runes resolve by themselves (Automatic) or wait on a chat card for the table to roll and apply them (Chat cards). Defaults to Automatic. See [Chat Cards](#chat-cards).

**Runeforge Window** - Reset Window Size returns the Runeforge to its default size, centered on the screen. An open window moves straight away, and a closed one opens at that size next time. Only users who can use the Runeforge see it.

---

## Runeforge - Custom Runes

The Runeforge lets GMs and Assistant GMs build their own power runes and combos. Custom runes appear in the same pickers as built-in runes, count toward rarity the same way, and run on the same automation engine.

### Opening the Runeforge

- Click the **hammer icon** in the Solvarian Runecraft panel header
- Press the keybinding (**Ctrl+Alt+R** by default, remappable under Configure Controls)

Both entry points are visible to GMs and Assistant GMs only.

The window opens at a size that fits your screen, and a long page scrolls inside it. Drag the bottom right corner to resize it, down to a minimum that keeps the side tabs against the window. If it ends up too big or in an awkward spot, open the module settings and click **Reset Window Size** under **Runeforge Window**.

### The Rune Library

The library lists your custom runes first, then the core runes grouped by category. Core runes are locked. They ship with the module and cannot be edited or deleted. Opening a core rune shows its full configuration read-only (trigger, save, use limit, and action list) plus a banner with **Duplicate** and **Craft New Instead** buttons.

**Duplicate** opens an editable version of the rune, built from the Runeforge's actions with the same trigger, saving throw and use limit, ready to tweak. It isn't the same in every detail, and [Tips and Common Questions](#tips-and-common-questions) lists the differences. Custom runes can be opened for editing or deleted from their own card.

### Building a Rune

The editor walks through five steps. The live preview on the right shows the rune's socket, generated description, and rarity scaled effect die as you build.

**1. Identity** - name, category (melee, ranged, or armor), color, and glyph. Pick a glyph from the palette, or click **Browse SVG File** to import one from any SVG in your data folders. Imports offer two modes: *Path Extraction* (a recolorable stroke that keeps the draw-in inscription animation, best for line-art icons) and *Silhouette Tint* (the shape filled with the rune color, works for complex art). The **Cursed** checkbox conceals the rune's true name and description from players until the item is identified. Armor runes also offer **Passive AC**, which grants the item's rarity-based AC bonus while equipped, the way Emberveil does.

**2. Trigger** - when the rune fires. Triggers are filtered by category:

| Trigger | Category | Fires |
|---------|----------|-------|
| On Hit | Weapons | Whenever the weapon's attack hits (including crits) |
| On Critical Hit | Weapons | Only on a critical hit |
| On Miss | Weapons | When the weapon's attack misses (fumbles count as misses) |
| On Kill | Weapons | When the weapon reduces a target to 0 HP |
| On Spell Cast | Weapons | When the wielder casts a spell |
| When Struck | Armor | When the wearer is hit by a melee attack |
| When Missed | Armor | When a melee attack misses the wearer |
| Bloodied | Armor | When damage makes the wearer Bloodied |
| Concentration Ends | Armor | When the wearer's concentration ends |
| Enemy Approach | Armor | In combat, when an enemy first moves within 10 ft of the wearer |
| Ally Struck | Armor | When an ally in combat is struck by a melee attack |
| When Prone | Armor | When the wearer is knocked prone |
| Combat Start | All | Once for the owner when combat begins |
| Turn Start Aura | All | At the start of the owner's turn |
| Turn End Aura | All | At the end of the owner's turn |

**3. Saving Throw Gate** - optionally let a saving throw resist the rune. Choose who saves (the options depend on the trigger (the struck target, the attacker, or the wielder/wearer which is how cursed self-harming items are built), the ability, and the DC (5-30). "Critical hits automatically fail the save" mirrors how Stonecleft works.

**4. Use Limit** - unlimited, once per round, once per combat, or once per rest. Round and combat limits reset when the combat ends, and all limits reset on a rest. A rune with a saving throw gate and a limit also gets **A passed save doesn't use it up**. With it on, a save that stops everything the rune does leaves the use for the next trigger, the way Wardpulse only spends its round on a failed save.

**5. Actions** - what the rune does, executed top to bottom (reorder with the arrows). Each action picks its target from the roles the trigger provides. Allies, enemies, and area targets choose a radius around the owner (10, 15, or 30 ft). Stat and reminder effects choose a duration: a fixed number of rounds or the rarity die, the way Ruinmark's armor crack lasts {die} rounds.

| Action | Effect |
|--------|--------|
| Push / Pull Token | Moves the target up to die x5 ft away from or toward the reference point. The distance is a movement budget: the shove paths around walls and occupied squares, bending up to 45 degrees off the push line, and never doubles back |
| Modify Stat | Applies an ActiveEffect: AC +2 or -2, speed penalty/halved/zero, attack disadvantage, check disadvantage, temporary HP, resistance to all damage, initiative advantage, or **Can't be moved**. The speed options choose **All speeds** (the default) or **Walking only**. **Can't be moved** stops this module's pushes, pulls, blinks and Prone on that creature while it lasts, which is how Ashen Mantle holds its wearer. Anything else that would move them is for the table to rule |
| Damage / Heal | Rolls the rarity die and applies damage of a chosen type, or restores HP |
| Apply Status | Applies a condition (poisoned, blinded, deafened, frightened, prone, restrained) |
| Reminder Effect | A visible effect with custom text and no mechanical change |
| Brand | Marks the target. While the brand lasts, every later hit on it by the rune's owner or their allies deals an extra rarity die of damage, of the damage type picked for it or none (how Emberbrand works) |
| Contagion | Creatures that end their turn next to the target risk catching a chosen status, with a configurable save DC and ability. The spread follows the action's own target, enemies only or allies only. If the action targets the wielder, a separate allies, enemies or all choice sets who it can spread to. Enemies and allies are the wielder's, whoever is carrying it: set to enemies on the wielder it spreads to the foes around them, and on a struck foe to the foes around that one. When the same rune also gives the target that status, the target only spreads it while it still has it. A creature it spreads to also takes a rarity die of damage, of the damage type picked for it or none. Wasteblight works this way, restricted to enemies |
| Lingering Cloud | A 7.5 ft cloud at the impact point that lasts 3 rounds and repeats the save and damage for each creature that starts its turn inside it, with configurable DC, ability, status on a failed save, damage type, targets (all creatures or enemies only), and an option to erupt immediately on placement. An eruption rolls its damage once for everyone it catches |
| Ally Dash | One ally within the chosen radius may immediately move up to die x5 ft toward the target, with a picker dialog when several allies qualify (how Forgebell works) |
| Guardian Rush | On Ally Struck: the wearer may use their reaction to move adjacent to the struck ally. Reaching them imposes attack disadvantage on the attacker (how Vanguard works) |
| Token Light | The target sheds bright light in a 20 ft radius. The previous lighting is restored when the effect is removed |
| Teleport | Blinks the target up to 10, 15, or 30 ft away from or toward the reference point. Unlike Push / Pull it crosses walls and creatures, but only to a space the origin can see, so it cannot reach a sealed room. Direction defaults to away for the struck target and the attacker, toward for everyone else |

When the save gate is on, each action also chooses its save interaction: **Negated** (skipped on a successful save), **Halved** (damage only), or **Always applies**.

The **{die}** in descriptions and damage rolls is the item's rarity die, exactly like built-in runes: the same custom rune rolls 1d4 on an Uncommon item and 1d10 on a Legendary one.

### Custom Combos

The Combo Editor works like the trio system for core combos. Pick three runes of one category (core and custom runes can be mixed), name the combo, and describe it. A trio that already forms a core or custom combo is rejected. The one mechanical override in this version: checking a member rune under "always lands" removes its saving throw while the trio is socketed, the same way Rift Break makes Sandgrasp automatic.

On the item sheet, a complete custom trio forges its combo slot with the same animation and tooltip as core combos, and dissolves when a member rune is removed.

### Sharing Runes

**Export All** in the library downloads every custom rune and combo as one JSON file and **Export JSON** in the editor downloads just the current rune. **Import JSON** reads a file back in.

Every entry is validated before anything is saved. Invalid entries are skipped with a warning, valid ones import, and colliding ids are regenerated automatically. A combo in the file can carry up to four extra actions, which go off with the first of its runes to fire, and they're checked the way the Forge checks a rune's actions.

If an item references a custom rune whose definition is missing (deleted, or not yet imported into this world), the socket shows an **Unknown Rune** marker and the engine skips it. Re-import the rune or clear the slot.

### Automation Notes for Custom Runes

- Attack roll disadvantage uses the midi-qol flag like the built-in runes. It's enforced with midi-qol installed and shows as a reminder card without it. Check disadvantage doesn't need midi-qol on any supported dnd5e version, and writes the midi-qol flag as well.
- The Damage action tags its roll with the chosen damage type, and a Brand, Contagion or Lingering Cloud tags its damage with the one picked for it, so target resistance, vulnerability, and immunity apply the same as any other damage source. On a critical hit, a rune's damage to the struck creature is rolled as dnd5e rolls critical damage, unless the rune has a saving throw.
- On Kill fires on the weapon that dealt the killing damage. A rune's damage counts for the weapon it's on, except a Forge cloud's damage on later turns. From dnd5e 5.3, weapon damage applied from dnd5e's damage tray counts for its weapon too.
- When nothing says where the killing damage came from, like a number typed in, a macro or dnd5e before 5.3, On Kill goes to the last runed weapon to hit that creature. That holds until the end of that turn in a fight, or for a minute outside one.
- On Kill only fires when the damage leaves the creature at 0 HP, so if another module or an effect keeps it standing, nothing fires and the hit still counts if it drops later. Damage another module stops before dnd5e applies it doesn't count either, and a creature dropped by two damage calls at the same moment is one kill. Unlinked tokens of one actor count as separate creatures.
- On Spell Cast and Concentration Ends fire on the acting player's client and are relayed to the active GM for execution, so a GM must be connected.
- Enemy Approach fires once when an enemy enters the 10 ft radius and re-arms only after they leave it. It needs a running combat that the wearer is in, so an NPC walking up outside a fight doesn't set it off.
- Ally Struck fires only for melee attacks and requires an active combat encounter, the same as Guardian's Rush.
- Bloodied goes by the HP the wearer is left with, so damage another module reduces or refuses doesn't set it off. It uses dnd5e's own Bloodied point, which is half HP unless your world changes it. On dnd5e 6 an effect on the creature can change it too.
- When one damage roll hits several wearers, each gets their own armor's runes. A GM has to be connected for them, even when a player applies the damage.
- Unlinked tokens of one actor count as separate creatures. A Blight Field follows the token it hit, and a cloud spares the token whose rune made it and not the other tokens of its actor. One Goblin's Guardian's Rush or Ally Struck rune answers when another Goblin of the same actor is struck.
- A cloud remembers its maker's side from when it was placed, so it goes on catching the same creatures after its maker's token is deleted. A cloud from an earlier version of the module spares every token of its maker's actor.
- A Forge rune's effect from a second item replaces the one from the first, the same as a second hit from one item, so two weapons with the same Forge rune don't stack their speed loss or their brands.
- Every runic armor item a character wears reacts on its own, one after another in the order of their inventory. A runic shield and runic armor both trigger when the wearer is struck. Guardian's Rush still moves the wearer once, from the first item that has it.
- Going back with **Previous Turn** plays nothing again: no turn start or turn end runes, no cloud save and no contagion check, and it takes no rounds off a cloud. Stepping forward again plays the turn you arrive on.
- A cloud ends with the fight it was cast in. Ending the combat takes every rune cloud off that scene. A cloud placed while no combat is running stays until a fight on that scene ends or you delete it.
- Temporary effects are switched off once their rounds run out and kept on the actor, the same way Foundry v14 handles expiry. On v12 and v13 the module does this for its own effects, and for any still running when the combat ends. That covers every creature on the fight's scene, in the tracker or not, so a companion or a bystander a rune touched loses the effect on time too. dnd5e 6 deletes an effect that has run out once its creature is out of the fight. With Times Up active, the module leaves it to Times Up. A Forge rune's effects last the rounds it sets, counted from the turn the rune went off.
- The Guardian Rush action requires an active combat encounter and pathfinds around blocked squares and other tokens. If the wearer can't reach an adjacent cell it still moves them as close as possible and skips the attack disadvantage effect.
- The Ally Dash action pathfinds the same way. If no ally is within its radius it posts a chat line and does nothing further.
- The Brand action's payoff (the bonus damage on a later hit) checks for a matching effect on every hit, so it works whether the follow up hit comes from a runic weapon or a plain one. Only hits by whoever placed the brand and their side count.
- The Contagion action's spread check runs when a creature ends its turn, and only for that creature: if it's next to someone carrying a matching effect it makes the save, filtered by the action's allies/enemies/all setting. It's the same check Wasteblight uses (restricted to enemies).
- A lingering cloud counts down at the start of each round and is removed once its rounds are used up, before it can hit anyone that round.
- On Foundry 14 a cloud is a region named after its rune and whoever placed it, so the GM can find it in the scene's regions. Clouds placed as templates by an earlier version of the module keep working. On Foundry 12 and 13 a cloud is a template.
- Distance based actions (Move, Cloud, Teleport, Light, and radius fields) follow the same grid distance/metric conversion as the built-in runes. See [Distance and Units](#distance-and-units).

---

## Tips and Common Questions

**Do runes work on unequipped items?**
No. The item must be equipped. Attunement required items must also be attuned.

**Can players see the Solvarian Runecraft panel?**
Yes, but in read-only mode if their role is below the minimum set in settings. They can see what runes are inscribed but cannot change them.

**Can the same rune appear on multiple items?**
Yes. Each item has its own independent rune configuration. Two weapons can both have Stonecleft.

**What happens if I install a new compendium mid-session?**
Click Refresh Cache in module settings to rebuild the legacy picker index without reloading the world.

**Can empowerment boosts exceed 30?**
The picker blocks selections that would push a stat over 30. Each inscription adds +1, so the maximum boost to any single stat is +5 (all 5 slots). Items moved between actors or configured through presets may still produce situations that go over the cap. The crack indicator flags this for someone with sufficient rights to fix it.

**Do legacy grants stack if two items have the same feat?**
No. Only the first item's grant is actually applied to the actor. The second item's grant is held back to avoid creating a duplicate. The crack indicator still appears on both items to flag the conflict, and the GM or user with sufficient rights should resolve it by changing one of the legacy slots.

**Do combo slots count toward rarity?**
No. Combo slots are derived and display-only (in relation to rarity). Only the three power runes that form the combo count toward the score.

**What happens if I delete a custom rune that items are still using?**
The socket shows an Unknown Rune marker and the engine skips it in combat. Re-import the rune to restore it, or clear the slot.

**Can players see what a cursed rune does?**
Not until the item is identified. dnd5e hides an unidentified item's Details tab from players, so they don't see its rune panel at all. The GM always sees the real rune. The rune's effects still fire either way.

Chat lines, save prompts and the effects the rune leaves on a creature say "Unidentified Rune" as well. In Automatic mode the GM also gets each line with the rune's real name as a whisper. An effect made before the item was identified keeps that name.

**Can I share runes between worlds?**
Yes. Export to JSON from the Runeforge library and import in the other world. Combos travel with their runes and are re-linked automatically.

**Can custom runes use the built-in runes' effects?**
Yes. **Duplicate** on a core rune gives you an editable version built from the Runeforge's actions, and the next answer lists where it differs. Brand, Contagion, Ally Dash, Guardian Rush and Passive AC are there as actions for runes you make from scratch too.

**Is a duplicated core rune really identical?**
Close, but not quite. These are the differences:
- Core combos never fire for duplicates, since combo trios go by the original rune ids.
- Chat messages use the engine's generic wording instead of the core rune's own.
- Effects last whole rounds, where some core runes end at the turn their text names.
- Emberbrand picks fire or radiant each time it brands, and its duplicate always deals fire. Change the Brand's damage type if you want radiant.
- Stonewarden's extra heal when the wearer is knocked prone while Bloodied isn't part of the duplicate. Build it as a second rune with the When Prone trigger if you want it.
- A copy of Wardpulse or Ashen Mantle made in an earlier version keeps how it worked then: Wardpulse's copy is used up by a passed save, and Ashen Mantle's copy only reminds you the wearer can't be moved. Duplicate the rune again, or open the copy and turn on **A passed save doesn't use it up**, or swap its reminder for Modify Stat set to **Can't be moved**.

**Do runes work while the GM is looking at another scene?**
Yes. A GM has to be connected, and it doesn't matter which scene they're viewing, or which Level of a scene on Foundry 14. The exception is a rune that moves a token (a push, pull, dash, blink or Guardian's Rush), since walls and free squares can only be checked on the scene and Level on screen. That move gets a card with a button to press once you're viewing it.

On a Foundry 14 scene with several Levels, a creature's Level is its floor. An aura, a cloud, a spreading poison and Guardian's Rush only reach creatures on the same Level, and a cloud stays on the Level it was placed on.

In Automatic that move isn't made while the GM is on another scene. A card is posted for it with its button, for whoever is viewing that scene to press. On a chat card its button is switched off until whoever presses it is viewing that scene.

**What if no GM is connected?**
Nothing triggers. The first time it happens, the player who attacked or cast is told a GM has to be connected.

**Do AC runes work on a creature with Flat armor class?**
Yes. dnd5e adds no bonuses to Flat armor class, so an AC rune changes the number itself while its effect lasts, and Encounter Forge sets every creature it builds this way. Changing the creature's armor class settings while the effect is on keeps it.

**A warning says some runic weapons couldn't be marked as magical. What now?**
Reload, and the module tries again. If the warning keeps coming back, another module is probably refusing the change, so set **Magical** on those weapons yourself on dnd5e's item sheet. The module leaves a weapon alone once you've set it by hand.

---

## Requirements and Compatibility

| Requirement | Version |
|-------------|---------|
| Foundry VTT | 12 - 14 |
| D&D 5e System | 4.1.0 - 6.1 |

Tested on Foundry 12.343 with dnd5e 4.1.0 and 4.4.4, Foundry 13.351 with dnd5e 5.0.4, 5.1.10 and 5.2.5, Foundry 14.361 with dnd5e 5.3.3, and Foundry 14.369 with dnd5e 6.0.5 and 6.1.2. Also tested alongside midi-qol 12.4.64, 13.0.28 and 14.0.11, and Times Up 13.1.9 on Foundry 12 and 13. dnd5e 4.1 is the minimum since the rune engine needs `rollSavingThrow`.

**midi-qol (optional)** - Not required. Every effect still applies its mechanical result (the ActiveEffect, the HP change, the token move) without it, only the flag enforcement is skipped. Ability check disadvantage (Crystal Anchor and the custom rune option) applies without it, and midi-qol's check flag is written as well.

Attack-roll disadvantage from Burntrace, Vanguard's Guardian's Rush, the Crystal Anchor combo and the custom rune option uses a midi-qol flag. Wardpulse/Ironwall's bonus action denial and a custom rune's **Deny Reaction** use midi-qol's action economy flag. With midi-qol these are enforced automatically, and without it the effect shows on the target as a reminder to apply by hand. Mirageward's opportunity-attack denial is a reminder either way, so the target keeps its other reactions.

### Which midi-qol flag the module writes

midi-qol has renamed these flags between releases, so the module writes whichever one your version uses. Nothing to configure.

| Effect | midi-qol 12.4.31 - 13.0.17 | midi-qol 13.0.18 and later |
|--------|---------------------------|----------------------------|
| Attack disadvantage | `disadvantage.attack.all` | `disadvantage.attack.all` |
| Check disadvantage | `disadvantage.ability.check.all` | `disadvantage.check.all` |
| Bonus action denied | `actions.bonus` | `actions.bonusActionsUsed` |
| Reaction denied | `actions.reaction` | `actions.reactionsUsed` |

Denying a reaction or bonus action also needs midi-qol's own action-economy enforcement switched on in its settings. With it off, the effect is a reminder card.

**midi-qol's hit check** - With midi-qol set to check whether attacks hit, midi-qol decides a hit after cover, its own flags and reactions such as Shield. The module waits for that and takes midi-qol's hits, misses and critical hits, so a rune goes off a moment after the roll, once midi-qol has finished with it. With midi-qol's hit check off, or for an attack rolled outside midi-qol, the module compares the roll with the target's AC itself. With midi-qol showing hits to the GM only, a rune's card goes to the GMs and the player whose character the rune is on.

**Who clouds and Wasteblight catch** - Ashcloud and the Blight Field combo's cloud catch the enemies of whoever made them, and Wasteblight spreads to its wielder's enemies, going by token disposition. A player's cloud catches hostile creatures and a monster's catches the party. A Forge cloud or contagion goes by its own setting.

**Token movement** - Effects that push, pull, or reposition tokens (Stonecleft, Undertow, Emberveil, Forgebell, Guardian's Rush) act on the scene grid and need tokens placed on the canvas. Guardian's Rush also requires an active combat encounter. A moved token never ends on another creature's squares, Large and bigger creatures included. It follows the path the rune worked out, so dnd5e's Movement Automation doesn't stop it at a creature it went around or blinked past.

On a hex scene a creature is moved from hex to hex and ends where Foundry snaps a token. On a gridless scene it's moved from where it stands, straight along the line, and isn't pulled onto squares. The distance in chat and on the card is what the scene's ruler measures for that path, so with 5-10-5 diagonals a push across two diagonal squares says 15 ft.

On Foundry 13 and 14 a push or pull doesn't count against the creature's own movement for the turn, so a creature Emberveil pushes back on its turn keeps the rest of its speed. Forgebell's move and Guardian's Rush do count, since the creature moves itself.

If something else stops a move partway, like a Region that stops movement or another module, the creature ends on the last whole square it reached, and the card and chat say how far that is. On a gridless scene it's left where it stopped, and the distance includes the part of a square. A move that couldn't start says the creature can't move farther and can be tried again. A second push right after a first starts from where the first one ended, even while the token is still sliding there.

A Region that pauses a move, like Foundry's Toggle Behavior or a Teleport Token that asks first, is waited out however long it takes, and the push then carries on. A push into a Teleport Token Region ends where the teleport puts the creature, and says how many whole squares it was pushed before. On Foundry 12 and 13 a Teleport Token that asks first stops the push where the creature's middle entered, and a declined teleport leaves it there. Foundry does the same to a token dragged in.
