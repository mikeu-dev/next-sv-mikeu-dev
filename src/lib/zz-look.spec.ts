// TEMPORARY: one CI run that looks at the built site in a real Chromium and
// prints what it saw. Removed in the next commit.
import { spawn } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';

const LOCAL = 'http://127.0.0.1:4199';
const LIVE = 'https://www.mikeudev.my.id';
let browser: Browser;
let server: ReturnType<typeof spawn>;
const say = (s: string) => process.stdout.write(`\n@@${s}\n`);
const env = { ...process.env, NODE_ENV: 'production', VITEST: undefined } as NodeJS.ProcessEnv;

beforeAll(async () => {
	await new Promise<void>((ok, no) => {
		const b = spawn('pnpm', ['build'], { env });
		let out = '';
		b.stdout.on('data', (d) => (out += d));
		b.stderr.on('data', (d) => (out += d));
		b.on('exit', (c) => (c ? no(new Error(out.slice(-3000))) : ok()));
	});
	server = spawn('pnpm', ['exec', 'vite', 'preview', '--host', '127.0.0.1', '--port', '4199'], {
		env,
		detached: true
	});
	for (let i = 0; i < 60; i++) {
		if (
			await fetch(LOCAL)
				.then((r) => r.ok)
				.catch(() => false)
		)
			break;
		await new Promise((r) => setTimeout(r, 1000));
	}
	browser = await chromium.launch({
		args: [
			'--use-gl=angle',
			'--use-angle=swiftshader',
			'--enable-unsafe-swiftshader',
			'--ignore-gpu-blocklist'
		]
	});
}, 600_000);
afterAll(async () => {
	await browser?.close();
	if (server?.pid) process.kill(-server.pid);
});

async function visit(name: string, url: string, phone: boolean, act: (p: Page) => Promise<void>) {
	const ctx = await browser.newContext({
		viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
		isMobile: phone,
		hasTouch: phone,
		locale: 'id-ID',
		serviceWorkers: 'block'
	});
	// software WebGL counts as a "major performance caveat"; let the page have it here
	await ctx.addInitScript(() => {
		const get = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
		HTMLCanvasElement.prototype.getContext = function (
			this: HTMLCanvasElement,
			t: string,
			o: object
		) {
			return get.call(this, t, o && { ...o, failIfMajorPerformanceCaveat: false });
		} as never;
	});
	const p = await ctx.newPage();
	p.on('pageerror', (e) => say(`ERR ${name} ${e.message.slice(0, 300)}`));
	p.on('console', (c) => {
		if (/error|warn/.test(c.type())) say(`LOG ${name} ${c.text().slice(0, 300)}`);
	});
	const cdp = await ctx.newCDPSession(p);
	await cdp.send('Network.enable');
	let bytes = 0;
	const kinds: Record<string, number> = {};
	const urls = new Map<string, string>();
	cdp.on('Network.responseReceived', (e) => urls.set(e.requestId, e.type));
	cdp.on('Network.loadingFinished', (e) => {
		bytes += e.encodedDataLength;
		const k = urls.get(e.requestId) ?? '?';
		kinds[k] = (kinds[k] ?? 0) + e.encodedDataLength;
	});
	const t0 = Date.now();
	try {
		await p.goto(url, { waitUntil: 'load', timeout: 60_000 });
		say(`T ${name} load ${Date.now() - t0}ms`);
		await act(p);
		say(`BYTES ${name} ${Math.round(bytes / 1024)}KB ${JSON.stringify(kinds)}`);
	} catch (e) {
		say(`FAIL ${name} ${String(e).slice(0, 500)}`);
		await shot(p, `${name}-fail`).catch(() => {});
	}
	await ctx.close();
}
async function shot(p: Page, name: string) {
	const b = (await p.screenshot({ type: 'jpeg', quality: 62, timeout: 90_000 })).toString('base64');
	for (let i = 0, n = 0; i < b.length; i += 16000, n++)
		say(`IMG ${name} ${n} ${b.slice(i, i + 16000)}`);
}
/** frames, the longest gap, and main-thread work in 5 seconds */
export async function pace(p: Page, name: string) {
	const cdp = await p.context().newCDPSession(p);
	await cdp.send('Performance.enable');
	const get = async () =>
		Object.fromEntries(
			(await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])
		);
	const a = await get();
	const f = await p.evaluate(
		() =>
			new Promise<{ n: number; worst: number }>((done) => {
				const t = performance.now();
				let last = t;
				let n = 0;
				let worst = 0;
				const step = (now: number) => {
					worst = Math.max(worst, now - last);
					last = now;
					n++;
					if (now - t > 5000) done({ n, worst });
					else requestAnimationFrame(step);
				};
				requestAnimationFrame(step);
			})
	);
	const b = await get();
	const d = (k: string) => (((b[k] - a[k]) / (b.Timestamp - a.Timestamp)) * 100).toFixed(1);
	say(
		`PACE ${name} ${(f.n / 5).toFixed(1)}fps worst ${f.worst.toFixed(0)}ms main ${d('TaskDuration')}% script ${d('ScriptDuration')}% style ${d('RecalcStyleDuration')}% layout ${d('LayoutDuration')}%`
	);
}
const ready = async (p: Page, name: string) => {
	const t = Date.now();
	await p.waitForSelector('.river', { state: 'attached', timeout: 60_000 });
	say(`T ${name} live after load +${Date.now() - t}ms`);
	await p.waitForTimeout(9000);
};

it('looks at the loading screen', { timeout: 900_000 }, async () => {
	for (const [name, dark, w, h] of [
		['intro', false, 1440, 900],
		['intro-dark', true, 1366, 680]
	] as const)
		await visit(name, `${LOCAL}/robots.txt`, false, async (p) => {
			await p.setViewportSize({ width: w, height: h });
			if (dark) await p.emulateMedia({ colorScheme: 'dark' });
			// page time is stepped by hand, so slow software WebGL gets the time it needs
			await p.clock.install();
			await p.goto(`${LOCAL}/?intro=1`, { waitUntil: 'load' });
			if (dark) await p.evaluate(() => document.documentElement.classList.add('dark'));
			await p.waitForTimeout(1500);
			await shot(p, `${name}-0`);
			let up = -1;
			for (let i = 1, n = 1; i <= 110; i++) {
				await p.clock.runFor(50);
				await p.waitForTimeout(up < 0 ? 120 : 40);
				const s = await p.evaluate(() => [
					document.documentElement.className,
					!!document.querySelector('.hero-live canvas'),
					document.querySelector('.sheet')?.className ?? 'gone'
				]);
				if (up < 0 && s[1]) {
					up = i;
					say(`T ${name} map mounted at ${i * 50}ms`);
				}
				if ([8, 18, 30, 40, 50, 58, 64, 68, 72, 80, 110].includes(i)) {
					say(`S ${name}-${n} ${i * 50}ms ${JSON.stringify(s)}`);
					await shot(p, `${name}-${n++}`);
				}
			}
		});
	await visit('real', `${LOCAL}/?intro=1`, false, async (p) => {
		const t = Date.now();
		await p.waitForFunction(() => !document.querySelector('.sheet'), null, { timeout: 60_000 });
		say(`T real sheet gone +${Date.now() - t}ms`);
		await p.waitForTimeout(12000);
		await shot(p, 'real');
		const js = await p.evaluate(() =>
			(performance.getEntriesByType('resource') as PerformanceResourceTiming[])
				.filter((e) => e.encodedBodySize > 15000)
				.map(
					(e) =>
						`${e.name.split('/').pop()}:${Math.round(e.encodedBodySize / 1024)}/${Math.round(e.decodedBodySize / 1024)}@${Math.round(e.startTime)}`
				)
		);
		say(`JS ${js.join(' ')}`);
	});
	await visit('phone', LOCAL, true, async (p) => {
		await ready(p, 'phone');
		await shot(p, 'phone');
	});
	expect(true).toBe(true);
});
