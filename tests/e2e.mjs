import { chromium } from 'playwright';
import fs from 'fs';
const tone = fs.readFileSync(new URL('./tone.wav', import.meta.url));
const artists = ['Dua Lipa','Coldplay','Kendrick Lamar','Rosalía','The Weeknd','Billie Eilish','Bad Bunny','Arctic Monkeys'];
let n = 0;
const mk = (a) => ({ id: ++n, title: 'Canção ' + n, duration: 200, preview: 'https://cdn.test/p/' + n + '.wav', rank: 800000, isrc: 'ISRC' + n,
  artist: { id: artists.indexOf(a) + 1, name: a }, album: { id: n, title: 'Álbum', cover_medium: '' } });
const list = (k) => Array.from({ length: k }, (_, i) => mk(artists[i % artists.length]));
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
const errs = [];
p.on('pageerror', (e) => errs.push('pageerror ' + e.message));
p.on('console', (m) => m.type() === 'error' && errs.push('console ' + m.text()));
await p.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ body: '', contentType: 'text/css' }));
await p.route('https://cdn.test/**', (r) => r.fulfill({ body: tone, contentType: 'audio/wav' }));
await p.route('https://api.deezer.com/**', (r) => {
  const u = new URL(r.request().url()); const cb = u.searchParams.get('callback'); const path = u.pathname;
  let data;
  if (path === '/genre') data = { data: [{ id: 0, name: 'Todos' }, { id: 132, name: 'Pop' }, { id: 116, name: 'Rap/Hip Hop' }, { id: 152, name: 'Rock' }] };
  else if (path.startsWith('/track/')) { const id = +path.split('/')[2]; data = { ...mk(artists[0]), id, preview: 'https://cdn.test/p/' + id + '.wav' }; }
  else data = { data: list(path.includes('related') ? 4 : 20).map((t) => path.includes('related') ? { id: t.artist.id + 10, name: t.artist.name + ' B' } : t) };
  r.fulfill({ body: `${cb}(${JSON.stringify(data)})`, contentType: 'application/javascript' });
});
const base = process.argv[2] ?? 'http://localhost:4173/';
await p.goto(base);
await p.waitForTimeout(800);
await p.screenshot({ path: 'tests/out-onboard.png' });
await p.getByRole('button', { name: 'Pop' }).click();
await p.getByRole('button', { name: 'Rock' }).click();
await p.getByPlaceholder(/Dua Lipa/).fill('Coldplay');
await p.getByRole('button', { name: 'Começar' }).click();
await p.waitForTimeout(1500);
await p.screenshot({ path: 'tests/out-home.png', fullPage: false });
await p.getByRole('button', { name: /Tocar a tua mistura/ }).click();
await p.waitForTimeout(2500);
console.log('playing?', await p.getByRole('button', { name: 'Pausa' }).count());
await p.getByRole('button', { name: 'Seguinte' }).click();
await p.waitForTimeout(1200);
await p.locator('.bar').getByRole('button', { name: 'Gosto' }).click();
await p.screenshot({ path: 'tests/out-playing.png' });
await p.getByRole('button', { name: 'Fila' }).first().click();
await p.waitForTimeout(400);
await p.screenshot({ path: 'tests/out-queue.png' });
await p.getByRole('button', { name: 'Fechar fila' }).click();
await p.goto(base + '#pesquisar');
await p.getByLabel('Pesquisar').fill('coldplay');
await p.waitForTimeout(1200);
await p.screenshot({ path: 'tests/out-search.png' });
await p.goto(base + '#biblioteca'); await p.waitForTimeout(500);
const ev = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('musica-db'); r.onsuccess = () => { const q = r.result.transaction('events').objectStore('events').getAll(); q.onsuccess = () => res(q.result.map((e) => e.type + (e.isPreview ? '*' : ''))); }; }));
console.log('events', ev.join(','));
await p.screenshot({ path: 'tests/out-library.png' });
await p.setViewportSize({ width: 390, height: 844 });
await p.goto(base + '#inicio'); await p.waitForTimeout(1200);
await p.screenshot({ path: 'tests/out-mobile.png' });
await p.locator('.barinfo').click(); await p.waitForTimeout(500);
await p.screenshot({ path: 'tests/out-mobile-np.png' });
await p.setViewportSize({ width: 1280, height: 860 });
await p.goto(base + '#modos'); await p.waitForTimeout(600);
await p.screenshot({ path: 'tests/out-modos.png' });
for (const id of await p.evaluate(() => [...document.querySelectorAll('.modecard')].map((b) => b.textContent))) console.log('modo', id);
const nModes = await p.locator('.modecard').count();
for (let i = 0; i < nModes; i++) {
  await p.goto(base + '#modos'); await p.waitForTimeout(300);
  await p.locator('.modecard').nth(i).click(); await p.waitForTimeout(700);
  await p.screenshot({ path: `tests/out-modo-${i}.png` });
  const start = p.getByRole('button', { name: /Começar|Iniciar|Arrancar|Tocar/ }).first();
  if (await start.count()) { await start.click().catch(() => {}); await p.waitForTimeout(1500); console.log('modo', i, 'a tocar:', await p.locator('.bar .ttl').textContent().catch(() => '-')); }
}
// modo continua a encher a fila com o ecrã fechado, e sai do modo ao tocar outra coisa
await p.goto(base + '#modos'); await p.waitForTimeout(300);
await p.locator('.modecard', { hasText: 'Festa' }).click(); await p.waitForTimeout(600);
await p.getByRole('button', { name: /Começar|Iniciar|Arrancar|Tocar/ }).first().click(); await p.waitForTimeout(1500);
await p.goto(base + '#inicio'); await p.waitForTimeout(500);
const qlen = () => p.evaluate(() => JSON.parse(localStorage.getItem('musica:queue')).length - JSON.parse(localStorage.getItem('musica:index')));
console.log('festa restantes antes', await qlen());
for (let i = 0; i < 40; i++) { await p.locator('.bar').getByRole('button', { name: 'Seguinte' }).click(); await p.waitForTimeout(150); }
await p.waitForTimeout(800);
console.log('festa restantes depois de 40 saltos', await qlen(), 'ctx', await p.evaluate(() => { const q = JSON.parse(localStorage.getItem('musica:queue')); return q[JSON.parse(localStorage.getItem('musica:index'))]?.context; }));
await p.goto(base + '#modos'); await p.waitForTimeout(300);
console.log('modo ativo (cartões)', await p.locator('.modecard.on').count());
await p.goto(base + '#biblioteca'); await p.waitForTimeout(400);
await p.locator('.list .rowmain').first().click(); await p.waitForTimeout(1200);
await p.goto(base + '#modos'); await p.waitForTimeout(300);
console.log('modo ativo depois de tocar da biblioteca', await p.locator('.modecard.on').count());
console.log('errors', errs);
await b.close();
