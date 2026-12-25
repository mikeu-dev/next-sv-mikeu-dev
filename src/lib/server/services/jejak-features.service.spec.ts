import { describe, expect, it } from 'vitest';
import { parseFeatures } from './jejak-features.service.js';

const ring = [
	{ lat: -6.21, lon: 106.82 },
	{ lat: -6.21, lon: 106.821 },
	{ lat: -6.211, lon: 106.821 },
	{ lat: -6.21, lon: 106.82 }
];

describe('jejak features', () => {
	it('keeps parks, surface and elevated railways, and drops tunnels and sidings', () => {
		const f = parseFeatures({
			elements: [
				{ type: 'way', tags: { leisure: 'park' }, geometry: ring },
				{
					type: 'way',
					tags: { railway: 'light_rail', bridge: 'viaduct' },
					geometry: ring.slice(0, 2)
				},
				{ type: 'way', tags: { railway: 'rail' }, geometry: ring.slice(0, 2) },
				{ type: 'way', tags: { railway: 'light_rail', tunnel: 'yes' }, geometry: ring.slice(0, 2) },
				{ type: 'way', tags: { railway: 'rail', service: 'siding' }, geometry: ring.slice(0, 2) },
				{
					type: 'relation',
					tags: { leisure: 'park' },
					members: [{ role: 'outer', geometry: ring }]
				}
			]
		});
		expect(f.parks).toHaveLength(2);
		expect(f.rails.map((r) => [r.k, r.el])).toEqual([
			['light_rail', true],
			['rail', false]
		]);
	});

	it('skips open rings', () => {
		const f = parseFeatures({
			elements: [{ type: 'way', tags: { landuse: 'grass' }, geometry: ring.slice(0, 3) }]
		});
		expect(f.parks).toEqual([]);
	});
});
