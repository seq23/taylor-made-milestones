// SVG -> PNG with resvg compiled to WebAssembly (https://github.com/thx/resvg-js, package @resvg/resvg-wasm). Pure: the wasm is passed in,
// so the Worker (resvg-worker.js) and a plain Node test both use this same code.
import { initWasm, Resvg } from '@resvg/resvg-wasm';

export function createEngine(wasm) {
  let ready;
  return {
    // images: { href: Uint8Array } for every <image href> that is not a data: URL.
    async render(svg, { fonts, images = {}, width, family = 'Playfair Display' }) {
      ready ??= initWasm(wasm);
      await ready;
      const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: family } });
      try {
        for (const href of r.imagesToResolve()) { if (!images[href]) throw new Error('missing image ' + href); r.resolveImage(href, images[href]); }
        const out = r.render();
        try { return { png: out.asPng(), width: out.width, height: out.height }; } finally { out.free?.(); }
      } finally { r.free(); }
    }
  };
}
