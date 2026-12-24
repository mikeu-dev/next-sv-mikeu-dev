import { describe, expect, it } from 'vitest';
import { metres, planEcosystem, rng, roadLength } from './ecosystem.js';
import type { JejakRoad } from '#lib/types.js';

// ~1.1 km straight road along a meridian, and a one-way carriageway beside it
const roads: JejakRoad[] = [
	{
		k: 'trunk',
		link: false,
		o: false,
		l: 4,
		g: [
			[106.82, -6.2],
			[106.82, -6.21]
		]
	},
	{
		k: 'primary',
		link: false,
		o: true,
		g: [
			[106.8203, -6.2],
			[106.8203, -6.21]
		]
	},
	{
		k: 'tertiary',
		link: true,
		o: false,
		g: [
			[106.83, -6.2],
			[106.83, -6.2001]
		]
	}
];

describe('Jejak procedural street life', () => {
	it('measures distances at city scale', () => {
		expect(metres([106.82, -6.2], [106.82, -6.21])).toBeCloseTo(1113, -1);
		expect(roadLength(roads[0].g)).toBeCloseTo(1113, -1);
	});

	it('is the same city on every visit (fixed seed)', () => {
		expect(planEcosystem(roads)).toEqual(planEcosystem(roads));
		const a = rng(1);
		const b = rng(1);
		expect([a(), a(), a()]).toEqual([b(), b(), b()]);
	});

	it('puts traffic both ways on two-way roads and one way on one-way roads', () => {
		const { cars, lamps } = planEcosystem(roads);
		const two = cars.filter((c) => c.road === 0);
		const one = cars.filter((c) => c.road === 1);
		expect(two.some((c) => c.v > 0) && two.some((c) => c.v < 0)).toBe(true);
		expect(one.every((c) => c.v > 0)).toBe(true);
		expect(cars.every((c) => Math.abs(c.v) >= 8 && Math.abs(c.v) <= 17)).toBe(true);
		// a 1.1 km trunk road: about 40 cars per km each way
		expect(two.length).toBeGreaterThan(40);
		expect(two.length).toBeLessThan(120);
		// street lights on the main roads, none on a 11 m slip road
		expect(lamps.some((l) => l.road === 0)).toBe(true);
		expect(lamps.some((l) => l.road === 2)).toBe(false);
		expect(cars.some((c) => c.road === 2)).toBe(false);
	});

	it('spreads a big network evenly within the caps', () => {
		// 200 parallel 1.1 km trunk roads: far more than the caps allow
		const many: JejakRoad[] = Array.from({ length: 200 }, (_, i) => ({
			k: 'trunk',
			link: false,
			o: false,
			l: 4,
			g: [
				[106.81 + i * 0.0002, -6.2],
				[106.81 + i * 0.0002, -6.21]
			]
		}));
		const { cars, lamps } = planEcosystem(many);
		expect(cars.length).toBeLessThanOrEqual(3000);
		expect(lamps.length).toBeLessThanOrEqual(3500);
		// the last roads get traffic too
		expect(cars.some((c) => c.road > 190)).toBe(true);
		expect(lamps.some((l) => l.road > 190)).toBe(true);
	});
});
