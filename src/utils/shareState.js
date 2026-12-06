const { DEFAULT_LAYOUT_ID, getKeyboardRows, KEY_LAYOUTS } = require('../data/keyboard');
const { getRemapValue, getXkbCodeForWaywallKey, hasExplicitLevel } = require('./layout');
const { createRemapsLua } = require('./remapsLua');
const { createXkbSnippet } = require('./xkbSymbols');

const isPlainObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));

const getEffectiveKeyMode = (code, keyModes, remaps) =>
  (keyModes && keyModes[code]) || (getRemapValue(remaps || {}, { code }) ? 'full' : 'split');

const deriveActiveState = state => {
  const layout = isPlainObject(state.layout) ? state.layout : {};
  const remaps = isPlainObject(state.remaps) ? state.remaps : {};
  const triggers = isPlainObject(state.triggers) ? state.triggers : {};
  const keyModes = isPlainObject(state.keyModes) ? state.keyModes : {};
  const keyboardLayout = KEY_LAYOUTS.some(item => item.id === state.keyboardLayout)
    ? state.keyboardLayout
    : DEFAULT_LAYOUT_ID;
  const removeUsedDefaults = typeof state.removeUsedDefaults === 'boolean' ? state.removeUsedDefaults : true;
  const remapsTakePriority = typeof state.remapsTakePriority === 'boolean' ? state.remapsTakePriority : true;
  const legacyRemapsFormat = typeof state.legacyRemapsFormat === 'boolean' ? state.legacyRemapsFormat : false;

  const activeRemaps = {};
  Object.entries(remaps).forEach(([fromKey, toKey]) => {
    const sourceCode = getXkbCodeForWaywallKey(fromKey);
    if (sourceCode && getEffectiveKeyMode(sourceCode, keyModes, remaps) === 'split') return;
    activeRemaps[fromKey] = toKey;
  });

  const activeTriggers = {};
  Object.entries(triggers).forEach(([targetCode, triggerKey]) => {
    if (getEffectiveKeyMode(targetCode, keyModes, remaps) === 'full') return;
    activeTriggers[targetCode] = triggerKey;
  });

  const activeLayout = {};
  Object.entries(layout).forEach(([code, levels]) => {
    if (getEffectiveKeyMode(code, keyModes, remaps) === 'full') return;
    activeLayout[code] = levels;
  });

  const keyRows = getKeyboardRows(keyboardLayout);

  return {
    activeLayout,
    activeRemaps,
    activeTriggers,
    keyRows,
    keyboardLayout,
    removeUsedDefaults,
    remapsTakePriority,
    legacyRemapsFormat
  };
};

const generateOutputsFromState = state => {
  const {
    activeLayout,
    activeRemaps,
    activeTriggers,
    keyRows,
    removeUsedDefaults,
    remapsTakePriority,
    legacyRemapsFormat
  } = deriveActiveState(state);

  const xkbSnippet = createXkbSnippet(activeLayout, {
    keyRows,
    removeUsedDefaults,
    remapsTakePriority,
    triggers: activeTriggers
  });

  const remapsLua = createRemapsLua(activeRemaps, activeTriggers, {
    legacyFormat: legacyRemapsFormat
  });

  return { xkbSnippet, remapsLua };
};

const serializeShareState = state => {
  const payload = {};

  if (isPlainObject(state.layout)) {
    const compactLayout = {};
    Object.entries(state.layout).forEach(([code, levels]) => {
      if (!Array.isArray(levels)) return;
      const trimmed = levels.slice(0, 4).map(value => (hasExplicitLevel(value) ? String(value) : null));
      while (trimmed.length > 0 && trimmed[trimmed.length - 1] === null) {
        trimmed.pop();
      }
      if (trimmed.length > 0) {
        compactLayout[code] = trimmed;
      }
    });
    if (Object.keys(compactLayout).length > 0) {
      payload.l = compactLayout;
    }
  }

  if (isPlainObject(state.remaps) && Object.keys(state.remaps).length > 0) {
    payload.r = state.remaps;
  }

  if (isPlainObject(state.triggers) && Object.keys(state.triggers).length > 0) {
    payload.t = state.triggers;
  }

  if (isPlainObject(state.keyModes)) {
    const compactModes = {};
    Object.entries(state.keyModes).forEach(([code, mode]) => {
      if (mode !== 'full' && mode !== 'split') return;
      const implicitMode = getRemapValue(state.remaps || {}, { code }) ? 'full' : 'split';
      if (mode !== implicitMode) {
        compactModes[code] = mode === 'full' ? 'f' : 's';
      }
    });
    if (Object.keys(compactModes).length > 0) {
      payload.m = compactModes;
    }
  }

  if (state.keyboardLayout && state.keyboardLayout !== DEFAULT_LAYOUT_ID) {
    payload.k = state.keyboardLayout;
  }

  if (state.removeUsedDefaults === false) {
    payload.d = 0;
  }

  if (state.remapsTakePriority === false) {
    payload.p = 0;
  }

  if (state.legacyRemapsFormat === true) {
    payload.g = 1;
  }

  return JSON.stringify(payload);
};

const deserializeShareState = jsonText => {
  const parsed = JSON.parse(jsonText);
  if (!isPlainObject(parsed)) {
    throw new Error('Invalid layout payload');
  }

  const layout = {};
  if (isPlainObject(parsed.l)) {
    Object.entries(parsed.l).forEach(([code, levels]) => {
      if (!Array.isArray(levels)) return;
      const expanded = [undefined, undefined, undefined, undefined];
      for (let i = 0; i < Math.min(4, levels.length); i += 1) {
        if (levels[i] !== null && levels[i] !== undefined) {
          expanded[i] = String(levels[i]);
        }
      }
      layout[code] = expanded;
    });
  }

  const remaps = {};
  if (isPlainObject(parsed.r)) {
    Object.entries(parsed.r).forEach(([fromKey, toKey]) => {
      if (typeof toKey === 'string' && toKey) {
        remaps[fromKey] = toKey;
      }
    });
  }

  const triggers = {};
  if (isPlainObject(parsed.t)) {
    Object.entries(parsed.t).forEach(([targetCode, triggerKey]) => {
      if (typeof triggerKey === 'string' && triggerKey) {
        triggers[targetCode] = triggerKey;
      }
    });
  }

  const keyModes = {};
  if (isPlainObject(parsed.m)) {
    Object.entries(parsed.m).forEach(([code, mode]) => {
      if (mode === 'f' || mode === 'full') keyModes[code] = 'full';
      else if (mode === 's' || mode === 'split') keyModes[code] = 'split';
    });
  }

  const keyboardLayout = KEY_LAYOUTS.some(item => item.id === parsed.k)
    ? parsed.k
    : DEFAULT_LAYOUT_ID;

  return {
    layout,
    remaps,
    triggers,
    keyModes,
    keyboardLayout,
    removeUsedDefaults: parsed.d !== 0,
    remapsTakePriority: parsed.p !== 0,
    legacyRemapsFormat: parsed.g === 1
  };
};

const toBase64Url = bytes => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = typeof Buffer !== 'undefined'
    ? Buffer.from(bytes).toString('base64')
    : btoa(binary);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const fromBase64Url = encoded => {
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error('Invalid base64url token');
  }
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4);
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(padded, 'base64'));
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const parseRoutePathname = pathname => {
  const trimmed = (pathname || '/').replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed === 'index.html' || trimmed === '404.html') {
    return { type: 'ui', token: null };
  }

  // Ignore static assets or multi-segment paths
  if (trimmed.includes('/')) {
    return { type: 'unknown', token: null };
  }

  if (trimmed.endsWith('.xkb')) {
    const token = trimmed.slice(0, -4);
    return token ? { type: 'xkb', token } : { type: 'unknown', token: null };
  }

  if (trimmed.endsWith('.lua')) {
    const token = trimmed.slice(0, -4);
    return token ? { type: 'lua', token } : { type: 'unknown', token: null };
  }

  // Ignore other file extensions (e.g., .js, .css, .wasm, .ico)
  if (trimmed.includes('.')) {
    return { type: 'unknown', token: null };
  }

  return { type: 'ui', token: trimmed };
};

module.exports = {
  deriveActiveState,
  deserializeShareState,
  fromBase64Url,
  generateOutputsFromState,
  getEffectiveKeyMode,
  parseRoutePathname,
  serializeShareState,
  toBase64Url
};
