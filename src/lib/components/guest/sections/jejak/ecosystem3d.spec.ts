import { describe, expect, it } from 'vitest';
import type { JejakBuilding, JejakRoad } from '#lib/types.js';
import { frame, planEcosystem } from './ecosystem3d.js';

const centre: [number, number] = [106.82, -6.205];
// a 1.1 km north-south trunk road through the centre
const roads: JejakRoad[] = [
	{
		k: 'trunk',
		link: false,
		o: false,
		g: [
			[106.82, -6.2],
			[106.82, -6.21]
		]
	}
];
// a tower right beside the road on its east side
const tower: JejakBuilding = {
	h: 120,
	g: [
		[106.82015, -6.2045],
		[106.8205, -6.2045],
		[106.8205, -6.2055],
		[106.82015, -6.2055],
		[106.82015, -6.2045]
	]
};

describe('ecosystem3d', () => {
	it('lines the road with trees on both sides, off the carriageway', () => {
		const { trees } = planEcosystem(roads, [], centre);
		expect(trees.length).toBeGreaterThan(80);
		expect(trees.some((t) => t.x < 0) && trees.some((t) => t.x > 0)).toBe(true);
		for (const t of trees) expect(Math.abs(t.x)).toBeGreaterThan(9);
	});

	it('keeps trees out of buildings', () => {
		const { toLocal } = frame(centre);
		const [x0] = toLocal([106.82015, -6.2045]);
		const [x1, y1] = toLocal([106.8205, -6.2055]);
		const [, y0] = toLocal([106.8205, -6.2045]);
		const { trees } = planEcosystem(roads, [tower], centre);
		const inside = trees.filter((t) => t.x > x0 && t.x < x1 && t.y > y1 && t.y < y0);
		expect(inside).toEqual([]);
	});

	it('puts lamps along the road and is the same on every visit', () => {
		const a = planEcosystem(roads, [], centre);
		const b = planEcosystem(roads, [], centre);
		expect(a.lamps.length).toBeGreaterThan(20);
		expect(a).toEqual(b);
	});
});
