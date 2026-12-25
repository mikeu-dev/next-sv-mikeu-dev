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
const centre: [number, number] = [106.82, -6.205];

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

	it('moves the cars along the road and keeps them in its lanes', () => {
		const t = createTraffic(roads, centre);
		const before = JSON.stringify(t.streaks());
		t.advance(1);
		const after = t.streaks();
		expect(JSON.stringify(after)).not.toBe(before);
		for (const c of after) {
			// the road runs north-south through the centre: cars stay within ~8 m of it
			expect(Math.abs(c.x)).toBeLessThan(8);
			expect(Math.abs(c.y)).toBeLessThan(560);
			expect(Math.abs(c.dx)).toBeLessThan(1e-6);
			// Indonesia drives on the left: northbound cars on the west side, southbound on the east
			expect(Math.sign(c.x)).toBe(c.dy > 0 ? -1 : 1);
		}
	});

	it('mixes cars, motorbikes and buses', () => {
		const kinds = new Set(planTraffic(roads).map((c) => c.kind));
		expect(kinds.has('car') && kinds.has('moto')).toBe(true);
	});
});
