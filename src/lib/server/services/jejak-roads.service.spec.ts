import { describe, expect, it, vi } from 'vitest';
import { getJejakRoads, overpassQuery, parseOverpass } from './jejak-roads.service.js';

const sample = {
	elements: [
		{
			type: 'way',
			tags: { highway: 'trunk', oneway: 'yes', lanes: '4', name: 'Jalan Jenderal Sudirman' },
			geometry: [
				{ lat: -6.21, lon: 106.819 },
				{ lat: -6.2101234567, lon: 106.8191234567 }
			]
		},
		{
			type: 'way',
			tags: { highway: 'primary_link' },
			geometry: [
				{ lat: -6.22, lon: 106.82 },
				{ lat: -6.221, lon: 106.821 }
			]
		},
		{
			type: 'way',
			tags: { highway: 'residential' },
			geometry: [
				{ lat: 0, lon: 0 },
				{ lat: 1, lon: 1 }
			]
		},
		{ type: 'way', tags: { highway: 'secondary' }, geometry: [{ lat: -6.2, lon: 106.83 }] },
		{ type: 'node', lat: 1, lon: 1 }
	]
};

describe('Jejak roads', () => {
	it('keeps main roads as compact [lon, lat] lines and drops the rest', () => {
		const roads = parseOverpass(sample);
		expect(roads).toHaveLength(2);
		expect(roads[0]).toEqual({
			k: 'trunk',
			link: false,
			o: true,
			l: 4,
			g: [
				[106.819, -6.21],
				[106.819123, -6.210123]
			]
		});
		expect(roads[1]).toMatchObject({ k: 'primary', link: true, o: false, l: undefined });
	});

	it('returns nothing for malformed input', () => {
		expect(parseOverpass(null)).toEqual([]);
		expect(parseOverpass({ elements: 'x' })).toEqual([]);
	});

	it('asks Overpass for the Jejak area only', () => {
		expect(overpassQuery()).toContain('(-6.242,106.808,-6.2,106.852)');
	});

	it('fetches once and serves the cache afterwards', async () => {
		const fetchFn = vi.fn(async () => Response.json(sample));
		const a = await getJejakRoads(fetchFn as unknown as typeof fetch);
		const b = await getJejakRoads(fetchFn as unknown as typeof fetch);
		expect(a).toHaveLength(2);
		expect(b).toBe(a);
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});
});
