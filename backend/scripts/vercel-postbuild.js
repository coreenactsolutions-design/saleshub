const fs = require('fs');

if (process.env.VERCEL) {
  fs.rmSync('dist/core/localFrontend.js', { force: true });
  fs.rmSync('dist/core/localFrontend.js.map', { force: true });
}

fs.mkdirSync('public', { recursive: true });
fs.writeFileSync('public/robots.txt', 'User-agent: *\nDisallow: /\n');
