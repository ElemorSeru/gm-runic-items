# GM Tools: Upgradable Runic Items

[![Patreon](https://img.shields.io/badge/Patreon-F96854?style=for-the-badge&logo=patreon&logoColor=white)](https://patreon.com/Elemor)
[![Foundry Version](https://img.shields.io/badge/Foundry-v12--v14-informational?style=for-the-badge)](https://foundryvtt.com)
[![Module Version](https://img.shields.io/badge/Version-1.4.0-success?style=for-the-badge)](https://github.com/ElemorSeru/gm-runic-items/releases/latest)
<img alt="GitHub Downloads (latest release)" src="https://img.shields.io/github/downloads/ElemorSeru/gm-runic-items/latest/module.zip">


A Foundry VTT module for D&D 5e that lets GMs inscribe named runes onto weapons and armor, granting combat effects, stat boosts, feats, and spells. Designed for fast, thematic item upgrades without the overhead of crafting systems.

---

## What It Does

Each weapon or armor item sheet gains a **Solvarian Runecraft** panel in the Details tab with three upgrade tracks:

- **Runic Power** - up to 3 active combat runes that trigger automatically in combat
- **Runic Empowerment** - up to 5 ability score boosts, each adding +1 to the chosen stat
- **Runic Legacy** - one feat and one spell granted directly from any loaded compendium

Runes activate when the item is equipped (and attuned if required). A weapon with runes on it is marked Magical so its own attacks count as magical too. Effects fire through Foundry's hooks, so no macros or manual triggering needed. A few effects that give attack-roll disadvantage or take away a bonus action or reaction need midi-qol to be enforced automatically. See Compatibility Notes.

If your table would rather roll and apply rune effects by hand, set **Rune Automation** to **Chat cards**. Each rune then posts its rule to chat with buttons for its rolls and for what it would do, and nothing changes until someone presses one.

GMs and Assistant GMs can also build their own power runes and combos in the **Runeforge** window. Custom runes appear in the same pickers and run on the same automation engine as the built-in ones. See the Runeforge section below.

<p align="center">
  <img src="assets/screenshots/ArmorDetailsFull.png" alt="Solvarian Runecraft panel on an armor item sheet" width="420">
</p>

---

## Features

- **18 power runes** across melee weapons, ranged weapons, and armor; each with distinct combat effects that fire automatically on hits, crits, and turn events
- **Chat cards** - an optional mode where a rune posts its rule to chat with buttons to roll its dice and apply the results. The player who owns a creature rolls and applies for it, and a GM can press anything
- **6 combo runes** that appear when all 3 power slots form a matched trio. The combo slot animates into existence with a forge effect and its own unique glyph & tooltip 
- **Runeforge** - build custom power runes from 15 triggers, an optional saving throw gate, use limits, and an ordered action list; custom runes run on the same engine as the built-in ones, and duplicating a core rune yields a fully editable copy
- **Custom combos** - define your own three rune trios and remove the saving throw from member runes while the trio is socketed
- **Import and export** - share custom runes and combos as JSON files; imports are validated entry by entry
- **Cursed runes** - optionally conceal a custom rune's name and effect from players until the item is identified
- **Rarity system** that upgrades automatically as slots are filled, from Common through Legendary, adjusting the effect die used by power runes
- **Rune presets** - save any item's rune configuration as a named preset and load it onto compatible items in one click
- **Visual crack indicator** - if an actor's stats would be pushed over 30 by empowerment, or if a legacy feat/spell conflicts with another runic item, a color-coded crack appears on the relevant section with an explanation
- **Compendium legacy picker** - loads feats and spells from all loaded compendiums on first use and includes search filtering
- **Role-based access** - configurable minimum role required to edit runes; players below the threshold see slots in read-only mode
- **Fully localized** - all user-visible strings in `lang/en.json` and more to come as I have time

<p align="center">
  <img src="assets/screenshots/SlotsCombo.png" alt="Combo rune slot materialized when all three power slots form a matched trio" width="460">
  <br>
  <em>The Combo slot animates into existence when all three power runes form a matched trio.</em>
</p>

<p align="center">
  <img src="assets/screenshots/RunesOverloaded.png" alt="Color-coded crack warnings for an over-cap stat and a conflicting legacy grant" width="460">
  <br>
  <em>Crack indicators flag an over-cap ability score and a legacy feat/spell already granted by another item.</em>
</p>

---

## Rune Categories

### Melee Weapons
Stonecleft, Mirageward, Emberbrand, Sandgrasp, Ruinmark, Forgebell

### Ranged Weapons
Burntrace, Sandhold, Ashcloud, Undertow, Scorcheye, Wasteblight

### Armor
Emberveil, Stonewarden, Vanguard, Wardpulse, Forgeshield, Ashen Mantle

### Combos (2 per category, requires all 3 power slots)
Ember Surge, Rift Break, Crystal Anchor, Blight Field, Ironwall, Morrain's Resolve

---

## Requirements

| Requirement | Version |
|-------------|---------|
| Foundry VTT | 12+ |
| D&D 5e System | 4.1.0 - 6.1 |

---

## Installation

**Via Foundry module browser:** search for `GM Tools: Upgradable Runic Items`

**Manual:**
1. Open Foundry's Add-on Modules tab
2. Click **Install Module**
3. Paste the manifest URL and install
4. Enable the module in your world's module settings

---

## Quick Start

1. Open any weapon or armor item sheet
2. Navigate to the **Details** tab
3. Click any empty socket in the Solvarian Runecraft panel to open the rune picker
4. Select a rune and effects activate automatically when the item is equipped and attuned (if required)
5. The rarity badge updates as you fill slots

---

## Runeforge

<p align="center">
  <img src="assets/screenshots/RC_RunesAndBuilder.png" alt="The builder for custom runes allows for a GM to build their own custom mechanics" width="660">
  <br>
  <em>The builder allows for custom runes to be built and managed by a GM so that they can build their own in-world custom mechanics and lore.</em>
</p>
The Runeforge is the custom rune builder, available to GMs and Assistant GMs. It opens from any of these:

- The hammer icon in the Solvarian Runecraft panel header
- The keybinding (Ctrl+Alt+R by default, remappable)

A custom rune is assembled from five parts: identity (name, category, color, glyph; picked from a palette or imported from an SVG file), a trigger (when it fires), an optional saving throw gate, a use limit, and an ordered list of actions (what it does, and to whom). The live preview shows the generated rune description as you build. Core runes appear in the Runeforge library as locked entries that can never be edited, but Duplicate produces a copy with the same trigger, save, use limit, and actions, ready to tweak. The specialized core mechanics (Brand, Contagion, Ally Dash, Guardian Rush, Passive AC) are also available as building blocks for runes made from scratch.

Custom combos work the same way: pick any three runes of one category, name the combo, and optionally remove the saving throw from member runes while the trio is socketed.

Everything is stored in the world and can be exported to JSON and imported into another world. See the wiki for the full trigger and action reference.

---

## Settings

| Setting | Description |
|---------|-------------|
| Minimum Role to Edit Runes | Lowest user role that can assign runes. Defaults to Game Master. |
| Rune Automation | Automatic resolves runes as they trigger. Chat cards posts each rune's rule to chat with buttons to roll and apply. Defaults to Automatic. |
| Describe untargeted rune attacks | A runed weapon attack with no target still posts a chat card. In Automatic it says what the runes would have done, with the dice rolled. In Chat cards it waits for you to target the creature. Defaults to on. |
| Compendium Cache | Manage the feat/spell index used by the legacy picker. |
| Rune Presets | Open the preset manager to view and delete saved configurations. |

<p align="center">
  <img src="assets/screenshots/Settings.png" alt="The module settings page" width="600">
</p>

<p align="center">
  <img src="assets/screenshots/PresetManagementWindow.png" alt="The Rune Presets management window grouped by category" width="380">
</p>

---

## Compatibility Notes

- Vanguard's Guardian's Rush moves tokens and requires an active combat encounter.
- Legacy grants add items directly to the actor's item list tagged with the source item's name.
- Attack-roll disadvantage (Burntrace, Vanguard's Guardian's Rush, and the Crystal Anchor combo) uses a midi-qol flag. Without midi-qol those effects still show on the target as a reminder but the disadvantage isn't enforced. Crystal Anchor's ability-check disadvantage doesn't need midi-qol.
- Wardpulse/Ironwall's bonus-action denial and a custom rune's Deny Reaction write midi-qol's action-economy flag (marking the bonus action or reaction as spent) and need midi-qol's action-economy enforcement turned on. Without midi-qol both still show on the target as a reminder for the table to apply. Mirageward's opportunity-attack denial is a reminder either way, so the target keeps its other reactions.
- Ashcloud and the Blight Field cloud go after the enemies of whoever made them: a player's cloud hits hostile tokens, a monster's hits the party. Everyone caught when it appears saves separately against a single damage roll.
- Custom rune attack-roll disadvantage uses the same midi-qol flag as the built-in runes. The check disadvantage option doesn't need midi-qol and writes its flag too.
- Rune and combo damage goes through dnd5e with its type, so resistance, vulnerability and immunity count, and chat shows the damage dnd5e applied. On a critical hit, rune damage on the struck creature follows your dnd5e critical settings.
- Speed effects slow every movement type a creature has, even one a grapple or another effect has at 0 for now. A Forge speed action can be set to walking only.
- The On Kill trigger goes to the weapon whose damage dropped the target. When that can't be told, it goes to the last runed weapon that hit the target that turn, or within the last minute outside a fight.
- The Enemy Approach trigger fires once when an enemy enters 10 ft of the wearer and re-arms after they leave that radius. It only fires during a combat the wearer is in.
- The Ally Struck trigger and the Guardian Rush action (custom-rune equivalents of Vanguard's mechanic) require an active combat encounter, same as Vanguard itself.
- The Ally Dash and Guardian Rush actions pathfind around blocked squares and other tokens, moving as close as possible if the ideal destination isn't reachable.
- The in-sheet panel is titled **Solvarian Runecraft**.
- The Solvarian Runecraft panel works with both the core dnd5e item sheet and [Tidy 5e Sheets](https://foundryvtt.com/packages/tidy5e-sheet); no configuration needed.
- Distances in rune descriptions and effects (pushes, radii, teleports, light) respect your scene's grid distance and dnd5e's metric setting, converting automatically. A push described as "up to 15 ft" reads as its converted meter equivalent on a metric world, and movement math scales to the scene's actual grid distance.

---

## Screenshots

### Assigning runes

Click any empty socket to open its picker. Power runes show a tooltip describing their combat effect; empowerment runes each add +1 to the chosen ability.

<p align="center">
  <img src="assets/screenshots/RunicPowerMenu.png" alt="Power rune picker with a rune tooltip" width="400">
  <img src="assets/screenshots/RunicEmpowermentMenu.png" alt="Empowerment picker with per-ability options" width="400">
</p>

### Legacy feats and spells

The legacy sockets load feats and spells from every loaded compendium, with live search filtering.

<p align="center">
  <img src="assets/screenshots/RuneFeatMenu.png" alt="Legacy feat picker with search filtering" width="400">
  <img src="assets/screenshots/RuneSpellMenu.png" alt="Legacy spell picker with search filtering" width="400">
</p>

### Presets

Save an item's full rune configuration as a named preset, then load it onto any compatible item.

<p align="center">
  <img src="assets/screenshots/SaveRunePreset.png" alt="Save Rune Preset dialog" width="400">
  <img src="assets/screenshots/LoadRunePreset.png" alt="Loading a saved preset onto a compatible item" width="400">
</p>

---

## Languages

The module is in English for now.

The `lang` folder also has Español, Français, Português (Brasil), Русский, 日本語, 简体中文 and Հայերեն files. They're machine translated, so they stay switched off until a native speaker has checked them. If you can help with one, fix the file and send it through an issue or pull request.

---

## About

Built and maintained by [Elemor](https://patreon.com/Elemor).

If you find this useful and want to support continued development, the Patreon link above is the best way to do that.

Bug reports and feature requests are welcome via the Issues tab.
