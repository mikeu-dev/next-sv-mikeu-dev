import { chromium } from 'playwright';
import fs from 'node:fs';
fs.mkdirSync('zz-out', { recursive: true });
const S = process.env.SIZE;
const sizes = S === 'misc' ? [] : [S.split('x').map(Number)];
const b = await chromium.launch({ args: ['--no-sandbox'] });
const out = {};
const init = () => {
	window.__seq = [];
	const cur = () => [...document.querySelectorAll('.layers button')].findIndex((x) => x.getAttribute('aria-pressed') === 'true') + 1;
	window.__cur = cur;
	const loop = () => { const c = cur(); const l = window.__seq.at(-1); if (c && (!l || l[0] !== c)) window.__seq.push([c, Math.round(scrollY)]); requestAnimationFrame(loop); };
	requestAnimationFrame(loop);
};
const one = async ([w, h]) => {
	const k = `${w}x${h}`; const r = (out[k] = {});
	const page = await b.newPage({ viewport: { width: w, height: h } });
	page.on('pageerror', (e) => (r.errors ??= []).push(e.message));
	await page.addInitScript(init);
	const open = async () => { await page.goto('about:blank'); await page.goto('http://127.0.0.1:4173/zz-work', { waitUntil: 'load' }); await page.waitForSelector('.layers'); await page.waitForTimeout(3500); await page.mouse.move(w / 2, 40); };
	const st = () => page.evaluate(() => { const s = document.querySelector('.stage').getBoundingClientRect(); return { cur: window.__cur(), y: Math.round(scrollY), top: Math.round(s.top), bottom: Math.round(s.bottom), pinned: !!document.querySelector('.pin-spacer') && getComputedStyle(document.querySelector('.stage')).position === 'fixed' }; });
	const seq = (reset = true) => page.evaluate((x) => { const s = window.__seq; if (x) window.__seq = []; return s; }, reset);
	await open();
	r.start = await st();
	await page.screenshot({ path: `zz-out/${k}-top.jpg`, type: 'jpeg', quality: 60 });
	r.pageH = await page.evaluate(() => document.documentElement.scrollHeight);
	// wheel down, slow notches
	await seq(); const track = [];
	for (let i = 0; i < 90; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(110); const s = await st(); track.push(s); if (s.bottom < 0) break; }
	r.notchesPinnedPerLayer = [1,2,3,4,5,6].map((c) => track.filter((t) => t.pinned && t.cur === c).length);
	r.wheelDown = (await seq()).map((x) => x[0]).join('>');
	r.stagePinnedTops = [...new Set(track.filter((t) => t.pinned).map((t) => `${t.top}..${t.bottom}`))].slice(0, 5);
	await page.waitForTimeout(800);
	for (let i = 0; i < 90; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(110); if ((await st()).y <= 0) break; }
	r.wheelUp = (await seq()).map((x) => x[0]).join('>');
	// stop in the middle of a layer: must stay put
	await open(); await seq();
	for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(110); if ((await st()).pinned) break; }
	await page.waitForTimeout(900); const a1 = await st(); await page.waitForTimeout(1500); r.restAfterEntry = [a1, await st()];
	await page.screenshot({ path: `zz-out/${k}-entry.jpg`, type: 'jpeg', quality: 70 });
	// fast flick
	await open(); await seq(); for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 240);
	await page.waitForTimeout(2500); r.flick = [(await seq()).map((x) => x[0]).join('>'), await st()];
	// PageDown / PageUp
	await open(); await seq(); const pd = [];
	for (let i = 0; i < 10; i++) { await page.keyboard.press('PageDown'); await page.waitForTimeout(1500); const s = await st(); pd.push(`${s.cur}${s.pinned ? 'p' : ''}@${s.y}`); }
	r.pageDown = pd; const pu = [];
	for (let i = 0; i < 10; i++) { await page.keyboard.press('PageUp'); await page.waitForTimeout(1500); const s = await st(); pu.push(`${s.cur}${s.pinned ? 'p' : ''}@${s.y}`); }
	r.pageUp = pu;
	// click each
	await open(); await page.evaluate(() => document.querySelector('.stage').scrollIntoView({ block: 'center' })); await page.waitForTimeout(1200);
	const btn = page.locator('.layers button'); r.clicks = []; r.layers = [];
	for (const i of [5, 0, 4, 1, 2, 3]) {
		await seq(); await btn.nth(i).click(); await page.waitForTimeout(2300);
		r.clicks.push(`${i + 1}: ${(await seq()).map((x) => x[0]).join('>')}`);
		r.layers.push(await page.evaluate(() => {
			const q = (s) => document.querySelector(s); const box = (e) => { const x = e.getBoundingClientRect(); return [x.left, x.top, x.width, x.height].map(Math.round); };
			const d = q('.detail:not(.off)'); const p = d.querySelector('.detail-text'); const panel = q('.panel').getBoundingClientRect(); const list = q('.layers'); const L = list.getBoundingClientRect(); const last = list.lastElementChild.getBoundingClientRect();
			return { cur: window.__cur(), link: box(d.querySelector('a')), map: box(q('.map')), detail: box(d), detailOverPanel: Math.round(d.getBoundingClientRect().bottom - panel.bottom), inner: Math.round([...d.children].reduce((m, c) => Math.max(m, ...[...c.children].map((g) => g.getBoundingClientRect().bottom)), 0) - d.getBoundingClientRect().bottom), textClamped: p.scrollHeight - p.clientHeight, title: Math.round(d.querySelector('h3').getBoundingClientRect().height), lastItemOverList: Math.round(last.bottom - L.bottom), tagsHidden: d.querySelector('.tags').scrollHeight - d.querySelector('.tags').clientHeight, vh: innerHeight, stageBottom: Math.round(q('.stage').getBoundingClientRect().bottom), focus: document.activeElement?.className?.slice(0, 5) };
		}));
		if (i === 4 || i === 1) await page.screenshot({ path: `zz-out/${k}-L${i + 1}.jpg`, type: 'jpeg', quality: 70 });
	}
	// unattended timer: does anything change by itself?
	await seq(); await page.mouse.move(2, 2); await page.evaluate(() => document.activeElement?.blur()); await page.waitForTimeout(9500); r.idle = (await seq()).map((x) => x[0]).join('>');
	await page.close();
};
await Promise.all(sizes.map(one));
if (S === 'misc') {
// reduced motion + resize + anchor + phone
{
	const c = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }); const page = await c.newPage(); await page.addInitScript(init);
	await page.goto('http://127.0.0.1:4173/zz-work#work'); await page.waitForTimeout(6000);
	out.reduced = await page.evaluate(() => ({ seq: window.__seq, spacer: !!document.querySelector('.pin-spacer'), stage: document.querySelector('.stage').offsetHeight }));
	await page.screenshot({ path: 'zz-out/reduced.jpg', type: 'jpeg', quality: 60 });
}
{
	const page = await b.newPage({ viewport: { width: 1440, height: 900 } }); await page.addInitScript(init);
	await page.goto('http://127.0.0.1:4173/zz-work'); await page.waitForTimeout(3000); const o = [];
	for (const [w, h] of [[1366,650],[900,900],[1536,730],[1280,560],[1440,900]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(1200); o.push(await page.evaluate(() => [innerWidth, innerHeight, !!document.querySelector('.pin-spacer'), document.querySelector('.stage').offsetHeight, document.documentElement.scrollWidth])); }
	out.resize = o;
}
{
	const page = await b.newPage({ viewport: { width: 390, height: 844 } }); await page.addInitScript(init);
	await page.goto('http://127.0.0.1:4173/zz-work'); await page.waitForTimeout(2500); await page.locator('.stage').scrollIntoViewIfNeeded(); await page.evaluate(() => scrollTo(0, document.querySelector('.panel').getBoundingClientRect().top + scrollY - 80)); await page.waitForTimeout(1500);
	await page.screenshot({ path: 'zz-out/phone.jpg', type: 'jpeg', quality: 60 }); out.phone = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, shown: [...document.querySelectorAll('.detail')].filter((x) => x.offsetHeight).length }));
}
}
fs.writeFileSync('zz-out/result.json', JSON.stringify(out));
await b.close();
