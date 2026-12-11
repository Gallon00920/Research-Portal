# PDF.js (vendored)

Mozilla PDF.js, from the npm package `pdfjs-dist` 6.5.438 (legacy build, which carries its own
polyfills), Apache-2.0 (see LICENSE and wasm/LICENSE_*). Used by the reader to show fund quarterly
updates as their PDF pages (panel/web/app.js, "the PDF itself").

Kept: legacy/build/pdf.min.mjs, legacy/build/pdf.worker.min.mjs, cmaps/, standard_fonts/, iccs/,
wasm/ (image decoders and colour management; the scripting engine is left out) and the
`.textLayer` rules of web/pdf_viewer.css (textlayer.css). To update, replace these files from a
newer pdfjs-dist and bump the version above.
