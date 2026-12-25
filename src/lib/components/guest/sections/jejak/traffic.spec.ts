import { describe, expect, it } from 'vitest';
import type { JejakRoad } from '#lib/types.js';
import { createTraffic, planTraffic } from './traffic.js';

const roads: JejakRoad[] = [
	{
		k: 'trunk',
		link: false,
		o: false,
		g: [
			[106.82, -6.2],
			[106.82, -6.21]
		]
	},
	{
		k: 'tertiary',
		link: false,
		o: false,
		g: [
			[106.83, -6.2],
			[106.83, -6.21]
		]
	}
];

describe('traffic', () => {
	it('puts cars on main roads only, both ways on a two-way road', () => {
		const cars = planTraffic(roads);
		expect(cars.length).toBeGreaterThan(10);
		expect(cars.every((c) => c.line.g[0][0] === 106.82)).toBe(true);
		expect(cars.some((c) => c.v > 0) && cars.some((c) => c.v < 0)).toBe(true);
	});

	it('is the same on every visit', () => {
		expect(planTraffic(roads).map((c) => c.s)).toEqual(planTraffic(roads).map((c) => c.s));
	});

	it('moves the cars along the road and keeps them on it', () => {
		const t = createTraffic(roads);
		const before = JSON.stringify(t.lines());
		t.advance(1);
		const after = t.lines();
		expect(JSON.stringify(after)).not.toBe(before);
		for (const f of after.features)
			for (const [lon, lat] of f.geometry.coordinates) {
				expect(Math.abs(lon - 106.82)).toBeLessThan(0.0001);
				expect(lat).toBeLessThanOrEqual(-6.2 + 1e-6);
				expect(lat).toBeGreaterThanOrEqual(-6.21 - 1e-6);
			}
	});
});
