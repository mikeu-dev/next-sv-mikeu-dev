import { describe, expect, it, vi } from 'vitest';
import {
	buildingsQuery,
	getJejakBuildings,
	heightOf,
	parseBuildings
} from './jejak-buildings.service.js';

const square = (h: number) => [
	{ lat: -6.21, lon: 106.82 },
	{ lat: -6.21, lon: 106.821 },
	{ lat: -6.211, lon: 106.821 },
	{ lat: -6.21, lon: 106.82 + h * 0 }
];

describe('Jejak buildings', () => {
	it('reads a height from height, else from floors', () => {
		expect(heightOf({ height: '152 m' })).toBe(152);
		expect(heightOf({ 'building:levels': '10' })).toBe(34);
		expect(heightOf({})).toBeNull();
	});

	it('keeps closed footprints of 10 m and more, with their base height', () => {
		const out = parseBuildings({
			elements: [
				{ type: 'way', tags: { building: 'yes', height: '120' }, geometry: square(1) },
				{ type: 'way', tags: { building: 'yes', 'building:levels': '2' }, geometry: square(1) },
				{
					type: 'way',
					tags: { 'building:part': 'yes', height: '80', min_height: '20' },
					geometry: square(1)
				},
				{ type: 'way', tags: { building: 'yes', height: '50' }, geometry: square(1).slice(0, 3) },
				{
					type: 'relation',
					tags: { building: 'yes', height: '60' },
					members: [
						{ role: 'outer', geometry: square(1) },
						{ role: 'inner', geometry: square(1) }
					]
				}
			]
		});
		expect(out.map((b) => [b.h, b.m])).toEqual([
			[120, undefined],
			[80, 20],
			[60, undefined]
		]);
		expect(out[0].g[0]).toEqual([106.82, -6.21]);
	});

	it('asks Overpass for buildings with heights or floors in the Jejak bounds', () => {
		expect(buildingsQuery()).toContain('building:levels');
		expect(buildingsQuery()).toContain('out tags geom');
	});

	it('caches the parsed buildings', async () => {
		const fetchFn = vi.fn(async () =>
			Response.json({
				elements: [{ type: 'way', tags: { building: 'yes', height: '99' }, geometry: square(1) }]
			})
		);
		const a = await getJejakBuildings(fetchFn as unknown as typeof fetch);
		const b = await getJejakBuildings(fetchFn as unknown as typeof fetch);
		expect(a).toHaveLength(1);
		expect(b).toBe(a);
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});
});
