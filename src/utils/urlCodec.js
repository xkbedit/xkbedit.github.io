const brotliWasm = require('../../node_modules/brotli-wasm/pkg.web/brotli_wasm.js');
const {
  deserializeShareState,
  fromBase64Url,
  serializeShareState,
  toBase64Url
} = require('./shareState');

let brotliReadyPromise = null;

const getBrotli = () => {
  if (!brotliReadyPromise) {
    const init = brotliWasm.default || brotliWasm;
    brotliReadyPromise = init('/brotli_wasm_bg.wasm').then(() => brotliWasm);
  }
  return brotliReadyPromise;
};

const encodeStateToToken = async state => {
  const brotli = await getBrotli();
  const json = serializeShareState(state);
  const inputBytes = new TextEncoder().encode(json);
  const compressed = brotli.compress(inputBytes, { quality: 11 });
  return toBase64Url(compressed);
};

const decodeTokenToState = async token => {
  const brotli = await getBrotli();
  const compressed = fromBase64Url(token);
  const decompressed = brotli.decompress(compressed);
  const json = new TextDecoder().decode(decompressed);
  return deserializeShareState(json);
};

module.exports = {
  decodeTokenToState,
  encodeStateToToken
};
