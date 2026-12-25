import { describe, expect, it } from 'vitest';
import type { JejakRoad } from '#lib/types.js';
import { metres, pathAlongRoads, resample } from './road-path.js';

// An L-shaped main road and a short cut across the corner that isn't a main road
const roads: JejakRoad[] = [
	{
		k: 'trunk',
		link: false,
		o: false,
		g: [
			[0, 0],
			[0.001, 0],
			[0.002, 0]
		]
	},
	{
		k: 'trunk',
		link: false,
		o: true,
		g: [
			[0.002, 0],
			[0.002, 0.001],
			[0.002, 0.002]
		]
	},
	{
		k: 'tertiary',
		link: false,
		o: false,
		g: [
			[0, 0],
			[0.002, 0.002]
		]
	}
];

describe('pathAlongRoads', () => {
	it('follows the main road round the corner, not the minor shortcut', () => {
		const r = pathAlongRoads(
			[
				[0, 0.0001],
				[0.002, 0.0021]
			],
			roads
		);
		expect(r).not.toBeNull();
		expect(r!.path).toContainEqual([0.002, 0]);
		expect(r!.at).toEqual([0, r!.path.length - 1]);
	});

	it('flies against a one-way street', () => {
		const r = pathAlongRoads(
			[
				[0.002, 0.002],
				[0, 0]
			],
			roads
		);
		expect(r!.path[0]).toEqual([0.002, 0.002]);
		expect(r!.path.at(-1)).toEqual([0, 0]);
	});

	it('gives up when a waypoint is far from any main road', () => {
		expect(
			pathAlongRoads(
				[
					[0, 0],
					[0.01, 0.01]
				],
				roads
			)
		).toBeNull();
	});
});

describe('resample', () => {
	it('spaces points evenly along the line', () => {
		const pts = resample(
			[
				[0, 0],
				[0.002, 0],
				[0.002, 0.002]
			],
			5
		);
		expect(pts).toHaveLength(5);
		const gaps = pts.slice(1).map((p, i) => metres(pts[i], p));
		for (const g of gaps) expect(Math.abs(g - gaps[0])).toBeLessThan(1);
	});
});

describe('removeLoops', () => {
	it('cuts a U-turn out and keeps going', async () => {
		const { removeLoops } = await import('./road-path.js');
		// east 300 m, back west 150 m, then on east past the start of the detour
		const path: [number, number][] = [
			[0, 0],
			[0.001, 0],
			[0.002, 0],
			[0.0027, 0],
			[0.002, 0.0001],
			[0.002, 0],
			[0.003, 0]
		];
		const out = removeLoops(path, 30);
		expect(out).not.toContainEqual([0.0027, 0]);
		expect(out.at(-1)).toEqual([0.003, 0]);
	});
});
