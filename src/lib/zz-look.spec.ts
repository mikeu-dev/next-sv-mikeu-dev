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
async function pace(p: Page, name: string) {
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

it('looks at the hero and the Jejak page', { timeout: 900_000 }, async () => {
	say(`CHROME ${browser.version()}`);
	await visit('new-desktop', LOCAL, false, async (p) => {
		await ready(p, 'new-desktop');
		await shot(p, 'new-desktop');
		await pace(p, 'new-desktop');
		await p.evaluate(() => document.documentElement.classList.add('dark'));
		await p.waitForTimeout(3000);
		await shot(p, 'new-desktop-dark');
		await p.evaluate(() => document.documentElement.classList.remove('dark'));
		await p.locator('[data-hero] [role=toolbar] button').nth(2).click();
		await p.waitForTimeout(6000);
		await shot(p, 'new-desktop-north');
	});
	await visit('old-desktop', LIVE, false, async (p) => {
		await p.waitForTimeout(12000);
		await shot(p, 'old-desktop');
		await pace(p, 'old-desktop');
	});
	await visit('new-phone', LOCAL, true, async (p) => {
		await ready(p, 'new-phone');
		await shot(p, 'new-phone');
		await pace(p, 'new-phone');
	});
	await visit('old-phone', LIVE, true, async (p) => {
		await p.waitForTimeout(10000);
		await shot(p, 'old-phone');
		await pace(p, 'old-phone');
	});
	await visit('jejak-desktop', `${LIVE}/world`, false, async (p) => {
		await p.waitForTimeout(25000);
		await shot(p, 'jejak-desktop');
		await pace(p, 'jejak-desktop');
	});
	await visit('jejak-phone', `${LIVE}/world`, true, async (p) => {
		await p.waitForTimeout(25000);
		await shot(p, 'jejak-phone');
	});
	expect(true).toBe(true);
});
