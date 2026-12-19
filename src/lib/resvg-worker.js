// The Worker's copy of the engine: wrangler compiles the .wasm import. Node never loads this file (tests pass their own engine).
import wasm from '@resvg/resvg-wasm/index_bg.wasm';
import { createEngine } from './resvg-engine.js';
export const engine = createEngine(wasm);
