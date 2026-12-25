import { describe, expect, it } from 'vitest';
import type { JejakBuilding, JejakRoad } from '#lib/types.js';
import { frame, joinTracks, planEcosystem, trackAt, VIADUCT_HEIGHT } from './ecosystem3d.js';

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

	it('joins railway ways end to end, raised where the line is a viaduct', () => {
		const { toLocal } = frame(centre);
		const tracks = joinTracks(
			{
				parks: [],
				rails: [
					{
						k: 'light_rail',
						el: true,
						g: [
							[106.83, -6.2],
							[106.83, -6.205]
						]
					},
					{
						k: 'light_rail',
						el: true,
						g: [
							[106.83, -6.21],
							[106.83, -6.205]
						]
					},
					{
						k: 'rail',
						el: false,
						g: [
							[106.84, -6.2],
							[106.84, -6.21]
						]
					}
				]
			},
			toLocal
		);
		expect(tracks).toHaveLength(2);
		const lrt = tracks.find((t) => t.kind === 'light_rail')!;
		expect(lrt.length).toBeGreaterThan(1000);
		expect(trackAt(lrt, lrt.length / 2).z).toBe(VIADUCT_HEIGHT);
		expect(trackAt(tracks.find((t) => t.kind === 'rail')!, 100).z).toBe(0);
	});

	it('grows trees inside parks and puts red lights on towers of 100 m and up', () => {
		const park: [number, number][] = [
			[106.83, -6.22],
			[106.832, -6.22],
			[106.832, -6.222],
			[106.83, -6.222],
			[106.83, -6.22]
		];
		const eco = planEcosystem(roads, [tower, { ...tower, h: 60 }], centre, {
			parks: [park],
			rails: []
		});
		const { toLocal } = frame(centre);
		const [px0, py0] = toLocal([106.83, -6.222]);
		const [px1, py1] = toLocal([106.832, -6.22]);
		const inPark = eco.trees.filter((t) => t.x > px0 && t.x < px1 && t.y > py0 && t.y < py1);
		expect(inPark.length).toBeGreaterThan(20);
		expect(eco.roofLights).toHaveLength(1);
		expect(eco.roofLights[0].z).toBeGreaterThan(120);
	});
});
