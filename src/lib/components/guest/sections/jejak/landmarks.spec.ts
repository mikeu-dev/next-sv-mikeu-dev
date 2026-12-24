import { describe, expect, it } from 'vitest';
import { JEJAK_CENTER, LANDMARKS, ROUTE, TOUR_CLEARANCE, TOUR_SPEED } from './landmarks.js';
import { inJejakBounds } from '#lib/config/jejak.js';

describe('Jejak places and flythrough route', () => {
	it('keeps every highlighted place, the centre and every route point inside the guestbook area', () => {
		for (const lm of LANDMARKS) expect(inJejakBounds(...lm.point), lm.id).toBe(true);
		expect(inJejakBounds(JEJAK_CENTER.lon, JEJAK_CENTER.lat)).toBe(true);
		for (const r of ROUTE) expect(inJejakBounds(...r.point), r.id).toBe(true);
	});

	it('names only known places on the route, and passes every highlighted place', () => {
		const ids = new Set(LANDMARKS.map((l) => l.id));
		const onRoute = ROUTE.flatMap((r) => (r.landmark ? [r.landmark] : []));
		for (const id of onRoute) expect(ids.has(id), id).toBe(true);
		expect(new Set(onRoute)).toEqual(ids);
		expect(ROUTE.length).toBeGreaterThanOrEqual(4);
		expect(TOUR_SPEED).toBeGreaterThan(0);
		expect(TOUR_CLEARANCE).toBeGreaterThan(0);
	});

	it('has unique ids', () => {
		expect(new Set(ROUTE.map((r) => r.id)).size).toBe(ROUTE.length);
		expect(new Set(LANDMARKS.map((l) => l.id)).size).toBe(LANDMARKS.length);
	});
});
