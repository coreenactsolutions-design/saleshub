const fs = require('fs');
const path = require('path');

if (process.env.VERCEL) {
  fs.rmSync('dist/core/localFrontend.js', { force: true });
  fs.rmSync('dist/core/localFrontend.js.map', { force: true });
}

// Copy PGlite runtime binary assets into dist/db/pglite-assets so Vercel's
// includeFiles ("dist/**") always packages them alongside the compiled backend,
// even when NFT only traces dist/index.cjs.
try {
  const pgliteDist = path.dirname(require.resolve('@electric-sql/pglite'));
  const targetDir = path.resolve('dist/db/pglite-assets');
  fs.mkdirSync(targetDir, { recursive: true });
  for (const asset of ['pglite.data', 'pglite.wasm', 'initdb.wasm']) {
    const src = path.join(pgliteDist, asset);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(targetDir, asset));
    }
  }
} catch (err) {
  console.warn('[vercel-postbuild] Could not copy PGlite binary assets:', err && err.message ? err.message : err);
}

fs.mkdirSync('public', { recursive: true });
fs.writeFileSync('public/robots.txt', 'User-agent: *\nDisallow: /\n');
