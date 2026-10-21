import './style.css';
import {
  GetState, Apply, Reset, SelectDisplay, ApplyPreset,
  SaveProfile, DeleteProfile, ExportConfig, ImportConfig, SetAutostart,
  CheckUpdate,
} from '../wailsjs/go/main/App';
import { BrowserOpenURL } from '../wailsjs/runtime/runtime';

// Sliders of the "All" view, mirroring the AMD Adrenalin custom color
// panel. Saturation/hue act GPU-wide, hence the divider before them.
const ALL_SLIDERS = [
  { key: 'temperature', label: 'Color temperature', min: 1000, max: 10000, step: 100, unit: 'K' },
  { key: 'brightness',  label: 'Brightness',        min: 0,    max: 200,   step: 1,   unit: '%' },
  { key: 'contrast',    label: 'Contrast',          min: 0,    max: 200,   step: 1,   unit: '%' },
  { key: 'gamma',       label: 'Gamma',             min: 0.3,  max: 2.8,   step: 0.05, unit: '' },
  { key: 'saturation',  label: 'Saturation',        min: 0,    max: 100,   step: 1,   unit: '%', enabled: (s) => s.saturationAvailable, divider: true },
  // Hue bounds come from the driver: NvAPI allows ±180, AMD ADL typically ±30.
  { key: 'hue',         label: 'Hue',               min: (s) => s.hueMin, max: (s) => s.hueMax, step: 1, unit: '°', enabled: (s) => s.hueAvailable },
];

// Per-channel views (Red/Green/Blue): same gamma-ramp trio, applied on
// top of the global sliders — this is how panel looks like ASUS "Vivid"
// are reproduced (e.g. pulling the blue channel down).
const CHANNEL_SLIDERS = [
  { key: 'brightness', label: 'Brightness', min: 0,   max: 200, step: 1,    unit: '%' },
  { key: 'contrast',   label: 'Contrast',   min: 0,   max: 200, step: 1,    unit: '%' },
  { key: 'gamma',      label: 'Gamma',      min: 0.3, max: 2.8, step: 0.05, unit: '' },
];

const CHANNELS = ['all', 'red', 'green', 'blue'];

let settings = {};
let lastState = null;
let channel = 'all';
let applyTimer = null;
let updateInfo = null; // filled async by CheckUpdate after first paint

// Everything interpolated into innerHTML goes through esc(): profile
// names come from user input and imported files, errors from drivers.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function fmt(def, value) {
  const v = def.step < 1 ? Number(value).toFixed(2) : Math.round(value);
  return `${v}${def.unit}`;
}

const getVal = (def) => channel === 'all' ? settings[def.key] : settings[channel][def.key];
const setVal = (def, v) => {
  if (channel === 'all') settings[def.key] = v;
  else settings[channel][def.key] = v;
  settings.profile = 'Custom'; // manual edit leaves the preset
};

function render(state) {
  lastState = state;
  settings = state.settings;
  const defs = channel === 'all' ? ALL_SLIDERS : CHANNEL_SLIDERS;

  const rows = defs.map((def) => {
    const disabled = def.enabled ? !def.enabled(state) : false;
    const min = typeof def.min === 'function' ? def.min(state) : def.min;
    const max = typeof def.max === 'function' ? def.max(state) : def.max;
    const divider = def.divider ? '<div class="divider">GPU-wide · all displays</div>' : '';
    return `${divider}
      <div class="row ${disabled ? 'disabled' : ''}">
        <div class="row-head">
          <label for="${def.key}">${def.label}</label>
          <span class="value" id="${def.key}-value">${fmt(def, getVal(def))}</span>
        </div>
        <input type="range" id="${def.key}" min="${min}" max="${max}"
               step="${def.step}" value="${getVal(def)}" ${disabled ? 'disabled' : ''} />
      </div>`;
  }).join('');

  const presetBtns = (state.presets || []).map((name) =>
    `<button class="preset-btn ${settings.profile === name ? 'active' : ''}" data-preset="${esc(name)}">${esc(name)}</button>`
  ).join('');

  const userBtns = (state.userPresets || []).map((name) =>
    `<div class="preset-user ${settings.profile === name ? 'active' : ''}">
       <button class="preset-btn" data-preset="${esc(name)}">${esc(name)}</button>
       <button class="preset-del" data-del="${esc(name)}" title="Delete profile">✕</button>
     </div>`
  ).join('');

  const tabs = CHANNELS.map((c) =>
    `<button class="tab ${c} ${channel === c ? 'active' : ''}" data-channel="${c}">${c === 'all' ? 'All' : c[0].toUpperCase()}</button>`
  ).join('');

  // Custom dropdown — the native <select> popup is painted by the OS
  // theme (white on Windows light mode) and cannot be styled.
  const displays = state.displays || [];
  const current = displays.find((d) => d.id === state.selected);
  const items = displays.map((d) =>
    `<button class="select-item ${d.id === state.selected ? 'selected' : ''}" data-id="${esc(d.id)}">${esc(d.name)}</button>`
  ).join('');

  document.querySelector('#app').innerHTML = `
    <header>
      <h1>Teinte <span class="version">${esc(state.version)}</span></h1>
      <div class="head-controls">
        <div class="select" id="display-select">
          <button class="select-btn" id="display-btn" title="Gamma settings are per display">
            <span>${current ? esc(current.name) : 'No display'}</span><span class="chevron">▾</span>
          </button>
          <div class="select-panel hidden" id="display-panel">${items}</div>
        </div>
        <button id="reset">Reset</button>
      </div>
    </header>
    <div class="body">
      <aside>
        <div class="aside-title">Profiles</div>
        ${presetBtns}
        ${userBtns ? `<div class="aside-title user-title">Yours ${(state.userPresets || []).length}/3</div>${userBtns}` : ''}
        <button class="preset-btn ${settings.profile === 'Custom' ? 'active' : ''}" disabled>Custom</button>
        <div class="aside-bottom">
          <button id="export" title="Export all settings & profiles to a JSON file">Export</button>
          <button id="import" title="Import settings & profiles from a JSON file">Import</button>
        </div>
      </aside>
      <section class="panel">
        <div class="save-row">
          <input id="profile-name" type="text" maxlength="24" placeholder="Save current as profile…"
                 value="${state.userPresets?.includes(settings.profile) ? esc(settings.profile) : ''}" />
          <button id="save-profile" title="Save profile (overwrites same name)">💾</button>
        </div>
        <div class="tabs">${tabs}</div>
        <main>${rows}</main>
      </section>
    </div>
    <footer>
      <div class="footer-info">
        <div class="backend">gamma: ${esc(state.gammaBackend)}</div>
        <div class="backend ${state.saturationAvailable ? '' : 'off'}">vendor: ${esc(state.vendorBackend)}</div>
        <div class="errors" id="errors">${esc(state.errors)}</div>
      </div>
      <button class="site-link" id="site-link"></button>
      ${state.autostartAvailable ? `
      <label class="toggle" title="Start Teinte at login, hidden in the tray">
        <input type="checkbox" id="autostart" ${state.autostart ? 'checked' : ''} />
        <span class="track"><span class="knob"></span></span>
        Start at login
      </label>` : ''}
    </footer>`;

  for (const def of defs) {
    const input = document.getElementById(def.key);
    if (!input) continue;
    input.addEventListener('input', () => {
      const value = def.step < 1 ? parseFloat(input.value) : parseInt(input.value, 10);
      setVal(def, value);
      document.getElementById(`${def.key}-value`).textContent = fmt(def, value);
      document.querySelectorAll('.preset-btn').forEach((b) =>
        b.classList.toggle('active', b.textContent === 'Custom'));
      scheduleApply();
    });
  }

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      channel = tab.dataset.channel;
      render(lastState);
    });
  });

  document.querySelectorAll('.preset-btn[data-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      clearTimeout(applyTimer);
      render(await ApplyPreset(btn.dataset.preset));
    });
  });

  document.querySelectorAll('.preset-del').forEach((btn) => {
    btn.addEventListener('click', async () => {
      render(await DeleteProfile(btn.dataset.del));
    });
  });

  const nameInput = document.getElementById('profile-name');
  const saveBtn = document.getElementById('save-profile');
  // At the cap, only overwriting an existing name is allowed — the
  // button reflects that live as the user types.
  const updateSaveState = () => {
    const name = nameInput.value.trim();
    const users = state.userPresets || [];
    const blocked = users.length >= 3 && !users.includes(name);
    saveBtn.disabled = blocked;
    saveBtn.title = blocked
      ? 'Max 3 profiles — reuse an existing name to overwrite, or delete one'
      : 'Save profile (overwrites same name)';
  };
  updateSaveState();
  nameInput.addEventListener('input', updateSaveState);

  const saveProfile = async () => {
    const name = nameInput.value.trim();
    if (!name || saveBtn.disabled) return;
    clearTimeout(applyTimer);
    render(await SaveProfile(name));
  };
  saveBtn.addEventListener('click', saveProfile);
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveProfile();
  });

  document.getElementById('export').addEventListener('click', async () => {
    render(await ExportConfig());
  });
  document.getElementById('import').addEventListener('click', async () => {
    clearTimeout(applyTimer);
    render(await ImportConfig());
  });

  renderSiteLink();
  document.getElementById('site-link').addEventListener('click', () => {
    BrowserOpenURL(updateInfo?.url || 'https://github.com/creativeyann17/teinte');
  });

  document.getElementById('autostart')?.addEventListener('change', async (e) => {
    render(await SetAutostart(e.target.checked));
  });

  document.getElementById('reset').addEventListener('click', async () => {
    clearTimeout(applyTimer);
    render(await Reset());
  });

  const panel = document.getElementById('display-panel');
  document.getElementById('display-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    panel.classList.toggle('hidden');
  });
  panel.querySelectorAll('.select-item').forEach((item) => {
    item.addEventListener('click', async () => {
      clearTimeout(applyTimer); // pending apply belongs to the previous display
      render(await SelectDisplay(item.dataset.id));
    });
  });
  // Assignment (not addEventListener) so each render replaces the
  // previous handler instead of stacking them.
  document.onclick = () => panel.classList.add('hidden');
  document.onkeydown = (e) => {
    if (e.key === 'Escape') panel.classList.add('hidden');
  };
}

// Updates only the footer link: a full render() would destroy a slider
// the user may be dragging when CheckUpdate resolves.
function renderSiteLink() {
  const link = document.getElementById('site-link');
  const update = updateInfo?.updateAvailable;
  link.classList.toggle('update', !!update);
  link.textContent = update ? `New version ${updateInfo.latest || ''} available!` : 'Visit website';
}

// Debounce so dragging a slider does not spam the driver: last position
// wins, applied at most every 100ms.
function scheduleApply() {
  clearTimeout(applyTimer);
  applyTimer = setTimeout(async () => {
    const state = await Apply(settings);
    document.getElementById('errors').textContent = state.errors || '';
  }, 100);
}

GetState().then((state) => {
  render(state);
  // Update check after first paint — slow/offline network never blocks the UI.
  CheckUpdate().then((info) => {
    updateInfo = info;
    renderSiteLink();
  });
});
