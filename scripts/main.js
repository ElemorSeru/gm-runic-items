import { registerCombatHooks, resolveSwing } from "./combat-effects.js";
import { registerCardHooks } from "./rune-cards.js";
import { registerSheetHooks, refreshRunicSheets } from "./sheet-ui.js";
import { registerTidy5eIntegration } from "./tidy5e-compat.js";
import { clearLegacyCache, refreshLegacyCache } from "./legacy-cache.js";
import { getPresets, deletePreset, presetRarity } from "./preset-manager.js";
import { RUNE_REGISTRY } from "./rune-registry.js";
import { loadTemplatesCompat, MODULE_ICON, runeNotify, escapeHtml } from "./utils.js";
import { openRuneforge, resetRuneforgeSize } from "./runeforge-app.js";
import { canForge } from "./rune-store.js";
import { registerUpdateChecker } from "./update-checker.js";
import { runWorldDataCheck } from "./data-migration.js";
import { reconcileAllEffects } from "./effect-manager.js";
import { registerForcedMovement, registerCheckModes, registerAcModes } from "./compat.js";
import { registerMagicWeapons } from "./magic-weapons.js";

const ALL_RUNES = Object.values(RUNE_REGISTRY).flat();

const MODULE_ID = "gm-runic-items";

const calmQuery = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
Hooks.once("setup", () => {
  const apply = () => {
    const calm = game.settings.get("core", "photosensitiveMode") === true || calmQuery?.matches === true;
    document.body.classList.toggle("runic-calm", calm);
    for (const { window: win } of foundry.applications.detached?.windows?.values() ?? []) win.document.body.classList.toggle("runic-calm", calm);
  };
  apply();
  calmQuery?.addEventListener("change", apply);
});

Hooks.once("init", () => {
  if (game.release.generation < 13) document.body.classList.add("runic-legacy-theme");
  loadTemplatesCompat([`modules/${MODULE_ID}/templates/rune-panel.hbs`]);

  registerCombatHooks();
  registerCardHooks({ resolveSwing });
  registerSheetHooks();
  registerTidy5eIntegration();
  registerUpdateChecker();
  registerForcedMovement();
  registerCheckModes();
  registerAcModes();
  registerMagicWeapons();

  Handlebars.registerHelper("ifEquals", function(a, b, options) {
    return a === b ? options.fn(this) : options.inverse(this);
  });

  const roleChoices = {};
  for (const [key, value] of Object.entries(CONST.USER_ROLES)) {
    if (value <= 0) continue;
    const label = game.i18n.localize(`USER.Role${key.charAt(0) + key.slice(1).toLowerCase()}`);
    roleChoices[value] = label;
  }

  game.settings.register(MODULE_ID, "minRoleToEdit", {
    name: `${MODULE_ID}.settings.minRoleToEdit.name`,
    hint: `${MODULE_ID}.settings.minRoleToEdit.hint`,
    scope: "world",
    config: true,
    type: Number,
    choices: roleChoices,
    default: CONST.USER_ROLES.GAMEMASTER,
    onChange: () => {}
  });

  game.settings.register(MODULE_ID, "cacheInfo", {
    name: `${MODULE_ID}.settings.cacheInfo.name`,
    hint: `${MODULE_ID}.settings.cacheInfo.hint`,
    scope: "world",
    config: true,
    type: String,
    default: "",
    onChange: () => {}
  });

  game.settings.register(MODULE_ID, "narrateUntargeted", {
    name: `${MODULE_ID}.settings.narrateUntargeted.name`,
    hint: `${MODULE_ID}.settings.narrateUntargeted.hint`,
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => {}
  });

  game.settings.register(MODULE_ID, "presets", {
    scope: "world",
    config: false,
    type: Array,
    default: []
  });

  game.settings.register(MODULE_ID, "customRunes", {
    scope: "world",
    config: false,
    type: Array,
    default: [],
    onChange: () => refreshRunicSheets()
  });

  game.settings.register(MODULE_ID, "customCombos", {
    scope: "world",
    config: false,
    type: Array,
    default: [],
    onChange: () => refreshRunicSheets()
  });

  game.settings.register(MODULE_ID, "libraryFilter", {
    scope: "client",
    config: false,
    type: String,
    default: "all"
  });

  game.settings.register(MODULE_ID, "libraryCollapsed", {
    scope: "client",
    config: false,
    type: Array,
    default: []
  });

  game.settings.register(MODULE_ID, "worldDataVersion", {
    scope: "world",
    config: false,
    type: Number,
    default: 0
  });

  game.settings.register(MODULE_ID, "automationMode", {
    name: `${MODULE_ID}.settings.automationMode.name`,
    hint: `${MODULE_ID}.settings.automationMode.hint`,
    scope: "world",
    config: true,
    type: String,
    choices: {
      auto: `${MODULE_ID}.settings.automationMode.auto`,
      cards: `${MODULE_ID}.settings.automationMode.cards`
    },
    default: "auto",
    onChange: () => {}
  });

  game.keybindings.register(MODULE_ID, "openRuneforge", {
    name: `${MODULE_ID}.runeforge.keybind`,
    editable: [{ key: "KeyR", modifiers: ["Control", "Alt"] }],
    restricted: true,
    onDown: () => {
      openRuneforge();
      return true;
    }
  });
});

Hooks.once("ready", () => {
  runWorldDataCheck();
  reconcileAllEffects();
});

Hooks.on("renderSettingsConfig", (_app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  let section = root.querySelector(`[data-category="${MODULE_ID}"]`);
  if (!section) {
    // v13+ settings use a module row as the anchor
    const anySetting = root.querySelector(`[data-setting-id^="${MODULE_ID}."]`);
    section = anySetting?.closest(`section, .category, fieldset, .tab`) ?? anySetting?.parentElement ?? null;
  }
  if (!section) return;

  const existingRow =
    section.querySelector(`[data-setting-id="${MODULE_ID}.cacheInfo"]`)
    ?? root.querySelector(`[name="${MODULE_ID}.cacheInfo"]`)?.closest(".form-group");

  const i18n = game.i18n;
  const row = document.createElement("div");
  row.className = "form-group runic-cache-controls";
  row.innerHTML = `
    <label>${i18n.localize(`${MODULE_ID}.settings.cacheLabel`)}</label>
    <div class="runic-cache-buttons">
      <button type="button" class="runic-btn-clear-cache">
        <i class="fas fa-trash"></i> ${i18n.localize(`${MODULE_ID}.settings.clearCache`)}
      </button>
      <button type="button" class="runic-btn-refresh-cache">
        <i class="fas fa-sync-alt"></i> ${i18n.localize(`${MODULE_ID}.settings.refreshCache`)}
      </button>
    </div>
    <p class="notes hint">${i18n.localize(`${MODULE_ID}.settings.cacheNotes`)}</p>
  `;

  if (existingRow) {
    existingRow.replaceWith(row);
  } else {
    section.appendChild(row);
  }

  row.querySelector(".runic-btn-clear-cache").addEventListener("click", () => {
    clearLegacyCache();
  });

  row.querySelector(".runic-btn-refresh-cache").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> ${game.i18n.localize(`${MODULE_ID}.settings.refreshing`)}`;
    try {
      await refreshLegacyCache();
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<i class="fas fa-sync-alt"></i> ${game.i18n.localize(`${MODULE_ID}.settings.refreshCache`)}`;
    }
  });

  const presetSection = document.createElement("div");
  presetSection.className = "form-group runic-cache-controls";
  presetSection.innerHTML = `
    <label>${game.i18n.localize(`${MODULE_ID}.presets.settingsTitle`)}</label>
    <div class="runic-cache-buttons">
      <button type="button" class="runic-btn-manage-presets">
        <i class="fas fa-bookmark"></i> ${game.i18n.localize(`${MODULE_ID}.presets.settingsTitle`)}
      </button>
    </div>
    <p class="notes hint">${game.i18n.localize(`${MODULE_ID}.presets.settingsHint`)}</p>
  `;
  section.appendChild(presetSection);

  presetSection.querySelector(".runic-btn-manage-presets").addEventListener("click", () => {
    openPresetManager();
  });

  if (!canForge()) return;
  const forgeRow = document.createElement("div");
  forgeRow.className = "form-group runic-cache-controls";
  forgeRow.innerHTML = `
    <label>${game.i18n.localize(`${MODULE_ID}.settings.forgeWindowLabel`)}</label>
    <div class="runic-cache-buttons">
      <button type="button" class="runic-btn-reset-forge">
        <i class="fas fa-undo"></i> ${game.i18n.localize(`${MODULE_ID}.settings.forgeWindowReset`)}
      </button>
    </div>
    <p class="notes hint">${game.i18n.localize(`${MODULE_ID}.settings.forgeWindowNotes`)}</p>
  `;
  section.appendChild(forgeRow);
  forgeRow.querySelector(".runic-btn-reset-forge").addEventListener("click", async () => {
    await resetRuneforgeSize();
    ui.notifications.info(game.i18n.localize(`${MODULE_ID}.settings.forgeWindowDone`));
  });
});

const PRESET_SVG_NS = "http://www.w3.org/2000/svg";

function presetMiniSockets(preset) {
  let s = `<div class="preset-mini-sockets">`;
  for (const runeId of preset.power) {
    const rune = ALL_RUNES.find(r => r.id === runeId);
    s += rune
      ? `<div class="preset-mini-sock" data-rune-id="${rune.id}"></div>`
      : `<div class="preset-mini-sock"></div>`;
  }
  return s + `</div>`;
}

function presetMetaMarkup(preset) {
  const empCount = preset.empowerment.filter(Boolean).length;
  let s = `<div class="preset-manager-meta">`;
  if (empCount > 0) {
    s += `<span class="preset-meta preset-meta-emp" data-tooltip="${game.i18n.format(`${MODULE_ID}.presets.metaEmp`, { count: empCount })}">`
      + `<i class="fas fa-gem"></i>${empCount}</span>`;
  }
  if (preset.legacyFeat) {
    s += `<span class="preset-meta preset-meta-feat" data-tooltip="${game.i18n.localize(`${MODULE_ID}.presets.metaFeat`)}"><i class="fas fa-star"></i></span>`;
  }
  if (preset.legacySpell) {
    s += `<span class="preset-meta preset-meta-spell" data-tooltip="${game.i18n.localize(`${MODULE_ID}.presets.metaSpell`)}"><i class="fas fa-wand-sparkles"></i></span>`;
  }
  return s + `</div>`;
}

function buildRuneGlyphSvg(glyph, color, size) {
  const svg = document.createElementNS(PRESET_SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.classList.add("rune-glyph");

  const path = document.createElementNS(PRESET_SVG_NS, "path");
  path.setAttribute("d", glyph);
  path.setAttribute("stroke", color);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke-width", "1.6");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  path.classList.add("rune-path");

  svg.appendChild(path);
  return svg;
}

function injectPresetGlyphs(root) {
  root.querySelectorAll(".preset-mini-sock[data-rune-id]").forEach(sock => {
    if (sock.querySelector("svg")) return;
    const rune = ALL_RUNES.find(r => r.id === sock.dataset.runeId);
    if (!rune) return;
    sock.classList.add("mini-filled");
    sock.style.setProperty("--rune-color", rune.color);
    sock.appendChild(buildRuneGlyphSvg(rune.glyph, rune.color, 12));
  });
}

function buildPresetManagerContent() {
  const presets = getPresets();
  const categories = [
    { key: "melee", label: game.i18n.localize(`${MODULE_ID}.presets.melee`) },
    { key: "ranged", label: game.i18n.localize(`${MODULE_ID}.presets.ranged`) },
    { key: "armor", label: game.i18n.localize(`${MODULE_ID}.presets.armor`) }
  ];

  let html = `<div class="runic-preset-manager-content">`;

  for (const cat of categories) {
    const group = presets.filter(p => p.category === cat.key);
    html += `<div class="preset-manager-category preset-cat-${cat.key}"><h4>${cat.label}</h4>`;
    if (group.length === 0) {
      html += `<p class="preset-manager-empty">${game.i18n.format(`${MODULE_ID}.presets.noneForCategory`, { category: cat.label })}</p>`;
    } else {
      for (let i = 0; i < group.length; i++) {
        const preset = group[i];
        const shade = i % 2 === 0 ? "row-shade-a" : "row-shade-b";
        const rarity = presetRarity(preset);
        html += `
          <div class="preset-manager-row ${shade}" data-preset-id="${escapeHtml(preset.id)}">
            <div class="preset-manager-info">
              ${presetMiniSockets(preset)}
              <span class="preset-manager-name">${escapeHtml(preset.name)}</span>
              ${presetMetaMarkup(preset)}
              <span class="preset-entry-rarity" data-rarity="${rarity}">${rarity}</span>
            </div>
            <button type="button" class="preset-manager-delete" data-preset-id="${escapeHtml(preset.id)}">
              <i class="fas fa-trash"></i> ${game.i18n.localize(`${MODULE_ID}.presets.delete`)}
            </button>
          </div>`;
      }
    }
    html += `</div>`;
  }

  html += `</div>`;
  return html;
}

Hooks.on("renderDialogV2", app => {
  if (!app.options.classes?.includes("runic-dialog")) return;
  app.element?.classList.add("themed", "theme-dark");
  if (app.window?.icon) app.window.icon.className = `window-icon fa-fw ${MODULE_ICON}`;
});

function openPresetManager() {
  foundry.applications.api.DialogV2.wait({
    classes: ["runic-dialog"],
    window: { title: game.i18n.localize(`${MODULE_ID}.presets.settingsTitle`) },
    position: { width: 400 },
    content: buildPresetManagerContent(),
    buttons: [{ action: "close", label: game.i18n.localize(`${MODULE_ID}.common.close`), default: true }],
    render: (_event, dialog) => {
      // v12 passes the dialog element, v13+ the application
      const root = dialog instanceof HTMLElement ? dialog : dialog.element;
      wirePresetManagerButtons(root);
    },
    rejectClose: false
  });
}

function wirePresetManagerButtons(root) {
  injectPresetGlyphs(root);
  root.querySelectorAll(".preset-manager-delete").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.presetId;
      const name = btn.closest(".preset-manager-row")?.querySelector(".preset-manager-name")?.textContent ?? "";
      const ok = await foundry.applications.api.DialogV2.confirm({
        classes: ["runic-dialog", "runic-dialog-danger"],
        position: { width: 400 },
        window: { title: game.i18n.localize(`${MODULE_ID}.presets.settingsTitle`) },
        content: `<p>${game.i18n.format(`${MODULE_ID}.presets.confirmDelete`, { name: escapeHtml(name) })}</p>`,
        rejectClose: false
      });
      if (!ok) return;
      await deletePreset(id);
      runeNotify("info", game.i18n.format(`${MODULE_ID}.presets.deleted`, { name }));
      const content = root.querySelector(".runic-preset-manager-content");
      if (content) {
        const top = content.scrollTop;
        content.outerHTML = buildPresetManagerContent();
        wirePresetManagerButtons(root);
        root.querySelector(".runic-preset-manager-content").scrollTop = top;
      }
    });
  });
}
