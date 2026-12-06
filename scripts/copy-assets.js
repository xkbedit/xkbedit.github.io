const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const publicDir = path.join(root, 'public');

const wasmSrc = path.join(root, 'node_modules', 'brotli-wasm', 'pkg.web', 'brotli_wasm_bg.wasm');
const wasmDest = path.join(publicDir, 'brotli_wasm_bg.wasm');
fs.copyFileSync(wasmSrc, wasmDest);

const indexSrc = path.join(publicDir, 'index.html');
const notFoundDest = path.join(publicDir, '404.html');
fs.copyFileSync(indexSrc, notFoundDest);
