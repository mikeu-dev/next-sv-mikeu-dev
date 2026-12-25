import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/**
 * Screenshots of the Jejak 3D map (WebGL through SwiftShader), so the street
 * life can be checked on a machine without a GPU. Saved to jejak-screens/ and
 * uploaded by the "Jejak screenshots" workflow; the test only fails when the
 * map or its 3D layers don't come up.
 */
const OUT = 'jejak-screens';

test('Jejak map draws the city and its 3D street life', async ({ page }) => {
	test.setTimeout(240_000);
	mkdirSync(OUT, { recursive: true });
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	page.on('console', (m) => {
		if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
	});
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.goto('/world?jejakdebug=1', { waitUntil: 'domcontentloaded' });

	// the map and its 3D objects layer are up
	await page.waitForFunction(
		() => {
			const j = (window as unknown as { __jejak?: { map: { getLayer(id: string): unknown } } })
				.__jejak;
			return !!j?.map.getLayer('city-3d-objects');
		},
		undefined,
		{ timeout: 120_000 }
	);
	const early = await page.evaluate(() =>
		(
			window as unknown as { __jejak: { map: { getStyle(): { layers: { id: string }[] } } } }
		).__jejak.map
			.getStyle()
			.layers.map((l) => l.id)
			.filter((id) => /city|towers|traffic|road-/.test(id))
	);
	writeFileSync(`${OUT}/early.json`, JSON.stringify({ early, errors }, null, 2));
	await page.waitForTimeout(4000);
	await page.screenshot({ path: `${OUT}/1-arrival.jpg`, type: 'jpeg', quality: 55 });

	const stats = await page.evaluate(() => {
		const j = (
			window as unknown as {
				__jejak: {
					map: { getStyle(): { layers: { id: string }[] } };
					ecosystem: {
						trees: unknown[];
						lamps: unknown[];
						tracks: { kind: string; length: number }[];
						roofLights: unknown[];
					} | null;
				};
			}
		).__jejak;
		const e = j.ecosystem;
		const m = j.map as unknown as { getLayer(id: string): unknown };
		return {
			// custom layers (traffic, 3D objects) are not listed by getStyle()
			custom: ['traffic', 'city-3d-objects'].filter((id) => !!m.getLayer(id)),
			layers: j.map.getStyle().layers.map((l) => l.id),
			trees: e?.trees.length ?? 0,
			lamps: e?.lamps.length ?? 0,
			tracks: e?.tracks.map((t) => `${t.kind} ${Math.round(t.length)} m`) ?? [],
			roofLights: e?.roofLights.length ?? 0
		};
	});

	// the flythrough on Sudirman
	await page.waitForTimeout(12_000);
	await page.screenshot({ path: `${OUT}/2-tour.jpg`, type: 'jpeg', quality: 55 });
	await page.waitForTimeout(12_000);
	await page.screenshot({ path: `${OUT}/3-tour.jpg`, type: 'jpeg', quality: 55 });

	// close views: stop the tour, then look at the LRT on Rasuna Said and at Kuningan
	// the LRT: a point a third of the way along its longest elevated track
	const lrt = await page.evaluate(() => {
		const j = (
			window as unknown as {
				__jejak: {
					ecosystem: {
						tracks: { kind: string; length: number; pts: [number, number, number][] }[];
					} | null;
				};
			}
		).__jejak;
		const t = (j.ecosystem?.tracks ?? [])
			.filter((x) => x.kind === 'light_rail')
			.sort((a, b) => b.length - a.length)[0];
		if (!t) return null;
		const p = t.pts[Math.floor(t.pts.length / 3)];
		const q = t.pts[Math.floor(t.pts.length / 3) + 1] ?? p;
		const lat0 = -6.2205;
		const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
		const heading = (Math.atan2(q[0] - p[0], q[1] - p[1]) * 180) / Math.PI;
		return { lon: 106.8245 + p[0] / kx, lat: lat0 + p[1] / 110574, heading, z: p[2] };
	});
	writeFileSync(`${OUT}/lrt.json`, JSON.stringify(lrt));
	const views: [string, number, number, number, number, number][] = [
		...(lrt
			? ([
					['4-lrt-side', lrt.lon, lrt.lat, 17.4, 70, lrt.heading + 60],
					['4b-lrt-along', lrt.lon, lrt.lat, 17.8, 75, lrt.heading]
				] as [string, number, number, number, number, number][])
			: []),
		['5-kuningan', 106.8265, -6.2305, 16.4, 72, 35],
		['6-semanggi', 106.8155, -6.2205, 16.8, 68, 120],
		['7-overview', 106.8245, -6.2205, 15, 60, 20]
	];
	// the flythrough would take the camera back: stop it first
	const stop = page.getByRole('button', { name: /Hentikan terbang|Stop the flight/i });
	if (await stop.isVisible()) await stop.click();
	await page.waitForTimeout(1500);
	for (const [name, lon, lat, zoom, pitch, bearing] of views) {
		await page.evaluate(
			([lon, lat, zoom, pitch, bearing]) => {
				const j = (
					window as unknown as {
						__jejak: { map: { stop(): void; jumpTo(o: object): void } };
					}
				).__jejak;
				j.map.stop();
				j.map.jumpTo({ center: [lon, lat], zoom, pitch, bearing });
			},
			[lon, lat, zoom, pitch, bearing]
		);
		await page.waitForTimeout(7000);
		await page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 55 });
	}

	const fps = await page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				let n = 0;
				const t0 = performance.now();
				const f = (t: number) => {
					n++;
					if (t - t0 < 3000) requestAnimationFrame(f);
					else resolve(Math.round(n / 3));
				};
				requestAnimationFrame(f);
			})
	);
	writeFileSync(
		`${OUT}/stats.json`,
		JSON.stringify({ ...stats, softwareFps: fps, errors }, null, 2)
	);
	expect(stats.custom).toEqual(['traffic', 'city-3d-objects']);
	expect(stats.trees).toBeGreaterThan(100);
});
