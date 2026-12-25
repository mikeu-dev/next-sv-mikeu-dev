import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../../app.css';
import Hero from './hero.svelte';

// CI has no graphics card: Chromium draws WebGL in software there, which real
// visitors are not given (capable.ts). The test wants the live map all the same.
vi.mock('./live/capable.js', () => ({ canRunLiveHero: () => true }));

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const visible = (selector: string) =>
	[...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.offsetParent) ?? null;

/** What is on screen, as pixels: labels, clouds and the WebGL map together. */
async function picture(): Promise<ImageData> {
	const { base64 } = await page.screenshot({ base64: true });
	const img = new Image();
	img.src = `data:image/png;base64,${base64}`;
	await img.decode();
	const c = document.createElement('canvas');
	c.width = img.width;
	c.height = img.height;
	const ctx = c.getContext('2d', { willReadFrequently: true })!;
	ctx.drawImage(img, 0, 0);
	return ctx.getImageData(0, 0, c.width, c.height);
}

/** Share of pixels that clearly differ between two pictures. */
function changed(a: ImageData, b: ImageData): number {
	let n = 0;
	for (let i = 0; i < a.data.length; i += 4)
		if ([0, 1, 2].some((k) => Math.abs(a.data[i + k] - b.data[i + k]) > 24)) n++;
	return n / (a.data.length / 4);
}

/** Different colours in the picture, counted in 16 steps per channel. */
function colours(p: ImageData): number {
	const seen = new Set<number>();
	for (let i = 0; i < p.data.length; i += 4)
		seen.add(((p.data[i] >> 4) << 8) | ((p.data[i + 1] >> 4) << 4) | (p.data[i + 2] >> 4));
	return seen.size;
}

async function open(width: number, height: number) {
	await page.viewport(width, height);
	document.body.style.margin = '0';
	const screen = await render(Hero);
	// The live map shows its labels with its first frame.
	await vi.waitFor(() => expect(visible('.hero-live canvas')).not.toBeNull(), 60_000);
	await vi.waitFor(() => expect(document.querySelector('.river')).not.toBeNull(), 60_000);
	await wait(4000); // buildings grow, the drawn still underneath goes
	return screen;
}

describe('hero with the live map', () => {
	it('draws the city on a desktop and follows its controls', { timeout: 180_000 }, async () => {
		await open(1440, 900);
		const city = await picture();
		expect(colours(city)).toBeGreaterThan(150);

		const button = (n: number) =>
			visible('[data-hero] [role=group]')!.querySelectorAll('button')[n] as HTMLButtonElement;
		button(0).click(); // buildings off
		await wait(4000);
		const flat = await picture();
		expect(changed(city, flat)).toBeGreaterThan(0.05);
		button(0).click();

		const controls = visible('[data-hero] [role=toolbar]')!.querySelectorAll('button');
		const canvas = visible('.hero-live canvas');
		controls[0].click(); // closer
		controls[2].click(); // north up
		await wait(5000);
		expect(changed(city, await picture())).toBeGreaterThan(0.15);
		// still the same live map: it did not fall back to the drawn one
		expect(visible('.hero-live canvas')).toBe(canvas);
	});

	it('draws the city on a phone', { timeout: 120_000 }, async () => {
		await open(390, 844);
		expect(colours(await picture())).toBeGreaterThan(120);
		expect(visible('.hero-live canvas')!.clientWidth).toBeLessThanOrEqual(390);
	});
});
