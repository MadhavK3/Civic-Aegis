const { chromium } = require(process.argv[2]);
const fs = require('fs'), path = require('path');
(async () => {
  const dir = process.argv[3], out = process.argv[4];
  const b = await chromium.launch();
  const p = await b.newPage({ deviceScaleFactor: 2 });
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.svg'))) {
    await p.goto('file:///' + path.join(dir, f).replace(/\\/g, '/'));
    const el = await p.$('svg');
    await el.screenshot({ path: path.join(out, f.replace('.svg', '.png')) });
  }
  await b.close();
})();
