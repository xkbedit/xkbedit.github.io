const React = require('react');
const Keyboard = require('./components/Keyboard');
const KeyEditor = require('./components/KeyEditor');
const LayerSwitcher = require('./components/LayerSwitcher');
const { DEFAULT_LAYOUT_ID, getKeyboardRows, KEY_LAYOUTS, LAYERS } = require('./data/keyboard');
const {
  buildInitialLayout,
  clearRemapForKey,
  getDefaultSymbol,
  getRemapValue,
  getWaywallKey,
  getXkbCodeForWaywallKey,
  hasExplicitLevel
} = require('./utils/layout');
const { createRemapsLua, parseRemapsLua } = require('./utils/remapsLua');
const { parseToolscreenLayout } = require('./utils/toolscreen');
const { decodeTokenToState, encodeStateToToken } = require('./utils/urlCodec');
const { createXkbSnippet, parseXkbSymbols } = require('./utils/xkbSymbols');

const e = React.createElement;
const STORAGE_KEY = 'xkbedit-state-v1';

const isObject = value => value && typeof value === 'object' && !Array.isArray(value);

const getStoredState = () => {
  if (typeof window === 'undefined') return {};

  try {
    const storage = window.localStorage;
    if (!storage) return {};

    const rawState = storage.getItem(STORAGE_KEY);
    if (!rawState) return {};

    const parsed = JSON.parse(rawState);
    if (!isObject(parsed)) return {};

    return {
      layout: isObject(parsed.layout) ? parsed.layout : undefined,
      remaps: isObject(parsed.remaps) ? parsed.remaps : undefined,
      triggers: isObject(parsed.triggers) ? parsed.triggers : undefined,
      keyModes: isObject(parsed.keyModes) ? parsed.keyModes : undefined,
      activeLayer: Number.isInteger(parsed.activeLayer) && parsed.activeLayer >= 0 && parsed.activeLayer < LAYERS.length
        ? parsed.activeLayer
        : undefined,
      keyboardLayout: KEY_LAYOUTS.some(item => item.id === parsed.keyboardLayout) ? parsed.keyboardLayout : undefined,
      removeUsedDefaults: typeof parsed.removeUsedDefaults === 'boolean' ? parsed.removeUsedDefaults : undefined,
      remapsTakePriority: typeof parsed.remapsTakePriority === 'boolean' ? parsed.remapsTakePriority : undefined,
      legacyRemapsFormat: typeof parsed.legacyRemapsFormat === 'boolean' ? parsed.legacyRemapsFormat : undefined
    };
  } catch (error) {
    return {};
  }
};

const saveStoredState = state => {
  if (typeof window === 'undefined') return;

  try {
    const storage = window.localStorage;
    if (!storage) return;

    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    // Ignore storage failures so private browsing/quota issues do not break editing.
  }
};

const App = ({ initialRouteToken = null }) => {
  const storedState = React.useMemo(getStoredState, []);
  const [layout, setLayout] = React.useState(() => storedState.layout || buildInitialLayout());
  const [remaps, setRemaps] = React.useState(() => storedState.remaps || {});
  const [triggers, setTriggers] = React.useState(() => storedState.triggers || {});
  const [keyModes, setKeyModes] = React.useState(() => storedState.keyModes || {});
  const [activeKey, setActiveKey] = React.useState(null);
  const [activeLayer, setActiveLayer] = React.useState(() => storedState.activeLayer ?? 0);
  const [keyboardLayout, setKeyboardLayout] = React.useState(() => storedState.keyboardLayout || DEFAULT_LAYOUT_ID);
  const [importStatus, setImportStatus] = React.useState('');
  const [keyEditor, setKeyEditor] = React.useState(null);
  const [removeUsedDefaults, setRemoveUsedDefaults] = React.useState(() => storedState.removeUsedDefaults ?? true);
  const [remapsTakePriority, setRemapsTakePriority] = React.useState(() => storedState.remapsTakePriority ?? true);
  const [legacyRemapsFormat, setLegacyRemapsFormat] = React.useState(() => storedState.legacyRemapsFormat ?? false);
  const [showToolscreenHelp, setShowToolscreenHelp] = React.useState(false);
  const [showDownloadHelp, setShowDownloadHelp] = React.useState(false);
  const [shareModal, setShareModal] = React.useState(null);
  const [copiedField, setCopiedField] = React.useState('');
  const [isHydratingUrl, setIsHydratingUrl] = React.useState(() => Boolean(initialRouteToken));
  const fileInputRef = React.useRef(null);
  const xkbFileInputRef = React.useRef(null);
  const remapsFileInputRef = React.useRef(null);
  const editorDragRef = React.useRef(null);

  const keyRows = React.useMemo(() => getKeyboardRows(keyboardLayout), [keyboardLayout]);
  const getKeyModeForCode = code => keyModes[code] || (getRemapValue(remaps, { code }) ? 'full' : 'split');
  const getKeyMode = key => getKeyModeForCode(key.code);

  const setKeyModeForCode = (code, mode) => {
    setKeyModes(prev => ({
      ...prev,
      [code]: mode
    }));
  };

  const activeRemaps = React.useMemo(() => {
    const filtered = {};

    Object.entries(remaps).forEach(([fromKey, toKey]) => {
      const sourceCode = getXkbCodeForWaywallKey(fromKey);
      if (sourceCode && getKeyModeForCode(sourceCode) === 'split') return;
      filtered[fromKey] = toKey;
    });

    return filtered;
  }, [keyModes, remaps]);

  const activeTriggers = React.useMemo(() => {
    const filtered = {};

    Object.entries(triggers).forEach(([targetCode, triggerKey]) => {
      if (getKeyModeForCode(targetCode) === 'full') return;
      filtered[targetCode] = triggerKey;
    });

    return filtered;
  }, [keyModes, remaps, triggers]);

  const activeLayout = React.useMemo(() => {
    const filtered = { ...layout };

    Object.keys(filtered).forEach(code => {
      if (getKeyModeForCode(code) === 'full') {
        delete filtered[code];
      }
    });

    return filtered;
  }, [keyModes, layout, remaps]);

  const xkbSnippet = React.useMemo(
    () => createXkbSnippet(activeLayout, {
      keyRows,
      removeUsedDefaults,
      remapsTakePriority,
      triggers: activeTriggers
    }),
    [activeLayout, activeTriggers, keyRows, remapsTakePriority, removeUsedDefaults]
  );

  const remapsLua = React.useMemo(
    () => createRemapsLua(activeRemaps, activeTriggers, { legacyFormat: legacyRemapsFormat }),
    [activeRemaps, activeTriggers, legacyRemapsFormat]
  );

  React.useEffect(() => {
    if (!initialRouteToken) return;
    let cancelled = false;

    decodeTokenToState(initialRouteToken)
      .then(decoded => {
        if (cancelled) return;
        setLayout(decoded.layout);
        setRemaps(decoded.remaps);
        setTriggers(decoded.triggers);
        setKeyModes(decoded.keyModes);
        setKeyboardLayout(decoded.keyboardLayout);
        setRemoveUsedDefaults(decoded.removeUsedDefaults);
        setRemapsTakePriority(decoded.remapsTakePriority);
        setLegacyRemapsFormat(decoded.legacyRemapsFormat);
        setActiveKey(null);
        setKeyEditor(null);
        setActiveLayer(0);
        setImportStatus('Loaded layout from shared URL.');
      })
      .catch(error => {
        if (cancelled) return;
        setImportStatus(`Could not load layout from URL: ${error.message}`);
      })
      .finally(() => {
        if (!cancelled) setIsHydratingUrl(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialRouteToken]);

  React.useEffect(() => {
    if (isHydratingUrl) return;
    saveStoredState({
      layout,
      remaps,
      triggers,
      keyModes,
      activeLayer,
      keyboardLayout,
      removeUsedDefaults,
      remapsTakePriority,
      legacyRemapsFormat
    });
  }, [activeLayer, isHydratingUrl, keyboardLayout, keyModes, layout, legacyRemapsFormat, remaps, remapsTakePriority, removeUsedDefaults, triggers]);

  React.useEffect(() => {
    const handleKeyDown = event => {
      if (event.key !== 'Escape') return;
      editorDragRef.current = null;
      setKeyEditor(null);
      setActiveKey(null);
      setShowToolscreenHelp(false);
      setShowDownloadHelp(false);
      setShareModal(null);
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  React.useEffect(() => {
    const handlePointerMove = event => {
      if (!editorDragRef.current) return;

      const nextX = Math.max(0, Math.round(event.clientX + window.scrollX - editorDragRef.current.offsetX));
      const nextY = Math.max(0, Math.round(event.clientY + window.scrollY - editorDragRef.current.offsetY));
      setKeyEditor(current => current ? { ...current, x: nextX, y: nextY } : current);
    };

    const stopDrag = () => {
      editorDragRef.current = null;
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', stopDrag);
    document.addEventListener('pointercancel', stopDrag);

    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', stopDrag);
      document.removeEventListener('pointercancel', stopDrag);
    };
  }, []);

  const getLayerValue = (key, layer) => {
    const storedLevels = layout[key.code];
    if (storedLevels && hasExplicitLevel(storedLevels[layer])) {
      return storedLevels[layer];
    }

    const defaultSymbol = getDefaultSymbol(key, layer);
    if (defaultSymbol !== undefined) return defaultSymbol;
    if (layer === 0) return key.label;
    return '';
  };

  const handleKeyClick = (key, event) => {
    const rect = event.currentTarget.getBoundingClientRect();

    if (keyEditor && keyEditor.pickTarget) {
      handlePickedKey(key);
      return;
    }

    setActiveKey(key.code);
    setKeyEditor({
      key,
      mode: getKeyMode(key),
      x: Math.round(rect.left + rect.width / 2 + window.scrollX),
      y: Math.round(rect.top + rect.height / 2 + window.scrollY)
    });
  };

  const handlePickedKey = key => {
    const pickedKey = getWaywallKey(key);

    if (keyEditor.pickTarget === 'trigger') {
      setKeyModeForCode(keyEditor.pickForCode, 'split');
      setTriggers(prev => ({
        ...prev,
        [keyEditor.pickForCode]: pickedKey
      }));
    }

    if (keyEditor.pickTarget === 'full') {
      const sourceKey = getWaywallKey(keyEditor.key);
      setKeyModeForCode(keyEditor.key.code, 'full');
      setRemaps(prev => ({
        ...clearRemapForKey(prev, keyEditor.key),
        [sourceKey]: pickedKey
      }));
    }

    setKeyEditor(current => current
      ? {
          ...current,
          pickTarget: null,
          pickForCode: null,
          mode: current.pickTarget === 'full' ? 'full' : 'split'
        }
      : current
    );
    setActiveKey(keyEditor.pickTarget === 'full' ? keyEditor.key.code : keyEditor.pickForCode);
  };

  const startEditorDrag = event => {
    if (!keyEditor || keyEditor.pickTarget || event.button !== 0) return;
    if (event.target.closest('button, input, textarea')) return;

    event.preventDefault();
    editorDragRef.current = {
      offsetX: event.clientX + window.scrollX - keyEditor.x,
      offsetY: event.clientY + window.scrollY - keyEditor.y
    };
  };

  const setKeyEditorMode = mode => {
    if (keyEditor) {
      if (mode === 'full' && !getRemapValue(remaps, keyEditor.key) && triggers[keyEditor.key.code]) {
        const sourceKey = getWaywallKey(keyEditor.key);
        setRemaps(prev => ({
          ...clearRemapForKey(prev, keyEditor.key),
          [sourceKey]: triggers[keyEditor.key.code]
        }));
      }

      if (mode === 'split' && !triggers[keyEditor.key.code]) {
        const fullRebindValue = getRemapValue(remaps, keyEditor.key);
        if (fullRebindValue) {
          setTriggers(prev => ({
            ...prev,
            [keyEditor.key.code]: fullRebindValue
          }));
        }
      }

      setKeyModeForCode(keyEditor.key.code, mode);
    }

    setKeyEditor(current => current ? { ...current, mode } : current);
  };

  const updateSplitTypes = (value, targetLayer = activeLayer) => {
    if (!keyEditor) return;

    setKeyModeForCode(keyEditor.key.code, 'split');

    setLayout(prev => {
      const copy = { ...prev };
      const currentLevels = copy[keyEditor.key.code]
        ? [...copy[keyEditor.key.code]]
        : [undefined, undefined, undefined, undefined];

      currentLevels[targetLayer] = value;
      copy[keyEditor.key.code] = currentLevels;
      return copy;
    });
  };

  const getTriggerValue = key => triggers[key.code] || getWaywallKey(key);

  const startTriggerPick = () => {
    if (!keyEditor) return;

    setKeyEditor(current => current
      ? {
          ...current,
          pickTarget: 'trigger',
          pickForCode: current.key.code,
          mode: 'split'
        }
      : current
    );
  };

  const startFullRebindPick = () => {
    if (!keyEditor) return;

    setKeyEditor(current => current
      ? {
          ...current,
          pickTarget: 'full',
          pickForCode: current.key.code,
          mode: 'full'
        }
      : current
    );
  };

  const clearTrigger = () => {
    if (!keyEditor) return;

    setTriggers(prev => {
      const copy = { ...prev };
      delete copy[keyEditor.key.code];
      return copy;
    });
  };

  const getFullRebindValue = key => getRemapValue(remaps, key);

  const updateFullRebind = value => {
    if (!keyEditor) return;

    setKeyModeForCode(keyEditor.key.code, 'full');

    setRemaps(prev => {
      const sourceKey = getWaywallKey(keyEditor.key);
      const copy = clearRemapForKey(prev, keyEditor.key);

      if (value.trim()) {
        copy[sourceKey] = value.trim().toUpperCase();
      } else {
        delete copy[sourceKey];
      }

      return copy;
    });
  };

  const resetLayout = () => {
    if (window.confirm('Reset the layout to the default symbols?')) {
      setLayout(buildInitialLayout());
      setRemaps({});
      setTriggers({});
      setKeyModes({});
      setActiveKey(null);
      setKeyEditor(null);
      setImportStatus('');
      if (window.location.pathname !== '/') {
        window.history.replaceState(null, '', '/');
      }
    }
  };

  const openShareModal = async () => {
    try {
      setCopiedField('');
      const token = await encodeStateToToken({
        layout,
        remaps,
        triggers,
        keyModes,
        keyboardLayout,
        removeUsedDefaults,
        remapsTakePriority,
        legacyRemapsFormat
      });
      const origin = window.location.origin;
      window.history.replaceState(null, '', `/${token}`);
      setShareModal({
        token,
        uiUrl: `${origin}/${token}`,
        xkbUrl: `${origin}/${token}.xkb`,
        luaUrl: `${origin}/${token}.lua`
      });
    } catch (error) {
      setImportStatus(`Could not encode share URL: ${error.message}`);
    }
  };

  const copyShareUrl = async (field, value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(current => (current === field ? '' : current)), 1600);
    } catch (error) {
      setImportStatus(`Could not copy URL: ${error.message}`);
    }
  };

  const splitRemapsForLayout = (importedRemaps, typeLayout) => {
    const fullRemaps = {};
    const splitTriggers = {};

    Object.entries(importedRemaps).forEach(([fromKey, toKey]) => {
      const sourceCode = getXkbCodeForWaywallKey(fromKey);

      if (sourceCode && typeLayout[sourceCode]) {
        splitTriggers[sourceCode] = toKey;
      } else {
        fullRemaps[fromKey] = toKey;
      }
    });

    return { fullRemaps, splitTriggers };
  };

  const openToolscreenPicker = () => {
    setShowToolscreenHelp(false);
    fileInputRef.current.click();
  };

  const handleToolscreenFile = async event => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    try {
      const toml = await file.text();
      const result = parseToolscreenLayout(toml);

      if (!result.importedCount && !result.remapCount) {
        setImportStatus(`No enabled Toolscreen rebinds found in ${file.name}.`);
        return;
      }

      setLayout(result.layout);
      setRemaps(result.remaps);
      setTriggers({});
      setKeyModes({});
      setActiveKey(null);
      setKeyEditor(null);
      setActiveLayer(0);
      setImportStatus(
        `Imported ${result.importedCount} types, ${result.remapCount} full remaps (${result.shiftCount} shift) from ${file.name}${
          result.skipped.length ? ` (${result.skipped.length} skipped)` : ''
        }.`
      );
    } catch (error) {
      setImportStatus(`Could not import ${file.name}: ${error.message}`);
    }
  };

  const handleXkbSymbolsFile = async event => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    try {
      const source = await file.text();
      const result = parseXkbSymbols(source);

      if (!result.importedCount) {
        setImportStatus(`No xkb_symbols keys found in ${file.name}.`);
        return;
      }

      const converted = splitRemapsForLayout(remaps, result.layout);

      setLayout(result.layout);
      setRemaps(converted.fullRemaps);
      setTriggers(prev => {
        return {
          ...prev,
          ...converted.splitTriggers
        };
      });
      setKeyModes(prev => {
        const next = { ...prev };
        Object.keys(converted.fullRemaps).forEach(fromKey => {
          const code = getXkbCodeForWaywallKey(fromKey);
          if (code) next[code] = 'full';
        });
        Object.keys(converted.splitTriggers).forEach(code => {
          next[code] = 'split';
        });
        return next;
      });
      setActiveLayer(0);
      setActiveKey(null);
      setKeyEditor(null);
      setImportStatus(
        `Imported ${result.importedCount} xkb_symbols keys from ${file.name}${
          Object.keys(converted.splitTriggers).length ? ` (${Object.keys(converted.splitTriggers).length} remaps converted to split triggers)` : ''
        }.`
      );
    } catch (error) {
      setImportStatus(`Could not import ${file.name}: ${error.message}`);
    }
  };

  const handleRemapsLuaFile = async event => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    try {
      const source = await file.text();
      const result = parseRemapsLua(source);

      if (!result.importedCount) {
        setImportStatus(`No remapped_kb entries found in ${file.name}.`);
        return;
      }

      const converted = splitRemapsForLayout(result.remaps, layout);

      setRemaps(converted.fullRemaps);
      setTriggers(prev => ({
        ...prev,
        ...converted.splitTriggers
      }));
      setKeyModes(prev => {
        const next = { ...prev };
        Object.keys(converted.fullRemaps).forEach(fromKey => {
          const code = getXkbCodeForWaywallKey(fromKey);
          if (code) next[code] = 'full';
        });
        Object.keys(converted.splitTriggers).forEach(code => {
          next[code] = 'split';
        });
        return next;
      });
      setActiveKey(null);
      setKeyEditor(null);
      setImportStatus(
        `Imported ${result.importedCount} remaps from ${file.name}${
          Object.keys(converted.splitTriggers).length ? ` (${Object.keys(converted.splitTriggers).length} split triggers)` : ''
        }.`
      );
    } catch (error) {
      setImportStatus(`Could not import ${file.name}: ${error.message}`);
    }
  };

  const downloadFile = (filename, contents, type) => {
    const blob = new Blob([contents], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setShowDownloadHelp(true);
  };

  return e(
    'div',
    { className: 'app-shell' },
    e(
      'header',
      { className: 'site-header' },
      e(
        'div',
        { className: 'brand-block' },
        e('h1', null, 'xkbedit')
      ),
      e(
        'div',
        { className: 'header-actions' },
        e('span', { className: 'header-meta' }, '4 levels'),
        e('button', { type: 'button', className: 'text-action text-action--strong', onClick: () => setShowToolscreenHelp(true) }, 'Import Toolscreen'),
        e('button', { type: 'button', className: 'text-action text-action--strong', onClick: () => xkbFileInputRef.current.click() }, 'Import xkb_symbols'),
        e('button', { type: 'button', className: 'text-action text-action--strong', onClick: () => remapsFileInputRef.current.click() }, 'Import remaps.lua'),
        e('button', { type: 'button', className: 'text-action text-action--strong', onClick: openShareModal }, 'Share URL'),
        e('button', { type: 'button', className: 'text-action', onClick: resetLayout }, 'Reset')
      ),
      e('input', {
        ref: fileInputRef,
        type: 'file',
        accept: '.toml,text/plain',
        className: 'visually-hidden',
        onChange: handleToolscreenFile
      }),
      e('input', {
        ref: xkbFileInputRef,
        type: 'file',
        className: 'visually-hidden',
        onChange: handleXkbSymbolsFile
      }),
      e('input', {
        ref: remapsFileInputRef,
        type: 'file',
        accept: '.lua,text/plain',
        className: 'visually-hidden',
        onChange: handleRemapsLuaFile
      }),
      e('p', { className: 'intro' }, 'Select a layer, click a key, and assign a symbol.'),
      importStatus && e('p', { className: 'import-status' }, importStatus)
    ),
    showToolscreenHelp && e(
      'div',
      { className: 'modal-backdrop', onClick: () => setShowToolscreenHelp(false) },
      e(
        'div',
        { className: 'import-modal', role: 'dialog', 'aria-modal': 'true', onClick: event => event.stopPropagation() },
        e('h2', null, 'Import Toolscreen'),
        e('p', null, 'In the file picker, open:'),
        e('code', null, '%USERPROFILE%\\.config\\Toolscreen\\config.toml'),
        e(
          'div',
          { className: 'modal-actions' },
          e('button', { type: 'button', className: 'text-action', onClick: () => setShowToolscreenHelp(false) }, 'Cancel'),
          e('button', { type: 'button', className: 'text-action text-action--strong', onClick: openToolscreenPicker }, 'Open picker')
        )
      )
    ),
    showDownloadHelp && e(
      'div',
      { className: 'modal-backdrop', onClick: () => setShowDownloadHelp(false) },
      e(
        'div',
        { className: 'import-modal', role: 'dialog', 'aria-modal': 'true', onClick: event => event.stopPropagation() },
        e('h2', null, 'Install downloaded files'),
        e('p', null, 'Put mc in:'),
        e('code', null, '~/.config/xkb/symbols/'),
        e('p', null, 'Put remaps.lua in:'),
        e('code', null, '~/.config/waywall/'),
        e(
          'div',
          { className: 'modal-actions' },
          e('button', { type: 'button', className: 'text-action text-action--strong', onClick: () => setShowDownloadHelp(false) }, 'Close')
        )
      )
    ),
    shareModal && e(
      'div',
      { className: 'modal-backdrop', onClick: () => setShareModal(null) },
      e(
        'div',
        { className: 'import-modal share-modal', role: 'dialog', 'aria-modal': 'true', onClick: event => event.stopPropagation() },
        e('h2', null, 'Share Layout (Brotli URL)'),
        e(
          'div',
          { className: 'share-rows' },
          [
            { key: 'ui', label: 'UI Link (auto-loads layout)', value: shareModal.uiUrl },
            { key: 'xkb', label: 'XKB Symbols API (.xkb)', value: shareModal.xkbUrl },
            { key: 'lua', label: 'Remaps Lua API (.lua)', value: shareModal.luaUrl }
          ].map(item =>
            e(
              'div',
              { key: item.key, className: 'share-row' },
              e('span', { className: 'share-label' }, item.label),
              e(
                'div',
                { className: 'share-input-row' },
                e('input', {
                  className: 'rebind-input',
                  value: item.value,
                  readOnly: true,
                  onFocus: evt => evt.target.select()
                }),
                e(
                  'button',
                  {
                    type: 'button',
                    className: 'trigger-picker-button',
                    onClick: () => copyShareUrl(item.key, item.value)
                  },
                  copiedField === item.key ? 'Copied' : 'Copy'
                ),
                e(
                  'a',
                  {
                    className: 'trigger-picker-button share-open-link',
                    href: item.value,
                    target: '_blank',
                    rel: 'noopener noreferrer'
                  },
                  'Open'
                )
              )
            )
          )
        ),
        e(
          'div',
          { className: 'modal-actions' },
          e('button', { type: 'button', className: 'text-action text-action--strong', onClick: () => setShareModal(null) }, 'Close')
        )
      )
    ),
    e(
      'section',
      { className: 'content-section keyboard-section' },
      e(
        'div',
        { className: 'section-heading' },
        e('h2', null, 'Keyboard'),
        e('span', { className: 'layer-indicator' }, LAYERS[activeLayer].label)
      ),
      e(
        'div',
        { className: 'layout-tabs' },
        KEY_LAYOUTS.map(item =>
          e(
            'button',
            {
              key: item.id,
              type: 'button',
              className: `layout-tab${keyboardLayout === item.id ? ' layout-tab--active' : ''}`,
              onClick: () => setKeyboardLayout(item.id)
            },
            item.label
          )
        )
      ),
      e(LayerSwitcher, { activeLayer, onChange: setActiveLayer }),
      e(Keyboard, { keyRows, layout: activeLayout, remaps: activeRemaps, triggers: activeTriggers, activeKey, activeLayer, removeUsedDefaults, onKeyClick: handleKeyClick }),
      e(KeyEditor, {
        activeLayer,
        clearTrigger,
        editor: keyEditor,
        getFullRebindValue,
        getLayerValue,
        getTriggerValue,
        getWaywallKey,
        setEditor: setKeyEditor,
        setMode: setKeyEditorMode,
        startEditorDrag,
        startFullRebindPick,
        startTriggerPick,
        updateFullRebind,
        updateSplitTypes
      })
    ),
    e(
      'section',
      { className: 'content-section export-section' },
      e(
        'div',
        { className: 'section-heading' },
        e('h2', null, 'xkb_symbols export'),
        e('span', { className: 'header-meta' }, '~/.config/xkb/symbols/mc')
      ),
      e(
        'div',
        { className: 'download-actions' },
        e(
          'label',
          { className: 'option-toggle' },
          e('input', {
            type: 'checkbox',
            checked: removeUsedDefaults,
            onChange: event => setRemoveUsedDefaults(event.target.checked)
          }),
          e('span', null, 'Remove used defaults')
        ),
        e(
          'label',
          { className: 'option-toggle' },
          e('input', {
            type: 'checkbox',
            checked: remapsTakePriority,
            onChange: event => setRemapsTakePriority(event.target.checked)
          }),
          e('span', null, 'Remaps before XKB')
        ),
        e(
          'label',
          { className: 'option-toggle' },
          e('input', {
            type: 'checkbox',
            checked: legacyRemapsFormat,
            onChange: event => setLegacyRemapsFormat(event.target.checked)
          }),
          e('span', null, 'Legacy remaps.lua format')
        ),
        e(
          'button',
          {
            type: 'button',
            className: 'text-action text-action--strong',
            onClick: openShareModal
          },
          'Share URL'
        ),
        e(
          'button',
          {
            type: 'button',
            className: 'text-action text-action--strong',
            onClick: () => downloadFile('mc', xkbSnippet, 'application/octet-stream')
          },
          'Download mc'
        ),
        e(
          'button',
          {
            type: 'button',
            className: 'text-action text-action--strong',
            onClick: () => downloadFile('remaps.lua', remapsLua, 'text/plain;charset=utf-8')
          },
          'Download remaps.lua'
        )
      ),
      e('textarea', {
        className: 'snippet',
        readOnly: true,
        value: xkbSnippet,
        onFocus: evt => evt.target.select()
      }),
      e('textarea', {
        className: 'snippet',
        readOnly: true,
        value: remapsLua,
        onFocus: evt => evt.target.select()
      })
    )
  );
};

module.exports = App;
