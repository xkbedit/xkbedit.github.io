const { XKB_CODE_TO_WAYWALL_KEY } = require('../data/keyMaps');

const escapeLuaString = value => String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

const unescapeLuaString = value => value.replace(/\\"/g, '"').replace(/\\\\/g, '\\');

const getTriggerRemaps = triggers => {
  const triggerRemaps = {};

  Object.entries(triggers || {}).forEach(([targetCode, triggerKey]) => {
    const targetKey = XKB_CODE_TO_WAYWALL_KEY[targetCode] || targetCode;
    if (!triggerKey || triggerKey === targetKey) return;
    triggerRemaps[targetKey] = triggerKey;
  });

  return triggerRemaps;
};

const createRemapsLua = (remaps, triggers = {}, options = {}) => {
  const exportedRemaps = {
    ...remaps,
    ...getTriggerRemaps(triggers)
  };
  const keys = Object.keys(exportedRemaps).sort();

  if (options.legacyFormat) {
    const lines = [
      'return {',
      '    remapped_kb = {'
    ];

    keys.forEach(fromKey => {
      lines.push(`        ["${escapeLuaString(fromKey)}"] = "${escapeLuaString(exportedRemaps[fromKey])}",`);
    });

    lines.push(
      '',
      '    },',
      '',
      '    normal_kb = {',
      '',
      '    },',
      '',
      '}'
    );

    return lines.join('\n');
  }

  const lines = ['return {'];

  keys.forEach(fromKey => {
    lines.push(`    ["${escapeLuaString(fromKey)}"] = "${escapeLuaString(exportedRemaps[fromKey])}",`);
  });

  lines.push('', '}');

  return lines.join('\n');
};

const stripLuaLineComments = source => source.replace(/--[^\n]*/g, '');

const parseRemapsLua = source => {
  const remaps = {};
  const cleaned = stripLuaLineComments(source);
  const remappedBlock = cleaned.match(/remapped_kb\s*=\s*\{([\s\S]*?)\}/);
  const targetBlock = remappedBlock
    ? remappedBlock[1]
    : (cleaned.match(/return\s*\{([\s\S]*?)\}/) || [])[1];

  if (!targetBlock) return { remaps, importedCount: 0 };

  const entryPattern = /\[\s*"((?:\\"|[^"])*)"\s*\]\s*=\s*"((?:\\"|[^"])*)"/g;
  let match;
  let importedCount = 0;

  while ((match = entryPattern.exec(targetBlock))) {
    remaps[unescapeLuaString(match[1])] = unescapeLuaString(match[2]);
    importedCount += 1;
  }

  return { remaps, importedCount };
};

module.exports = {
  createRemapsLua,
  parseRemapsLua
};
