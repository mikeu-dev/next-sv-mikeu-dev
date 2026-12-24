import { describe, expect, it } from 'vitest';
import { JEJAK_CENTER, LANDMARKS, TOUR, tourPoint } from './landmarks.js';
import { inJejakBounds } from '#lib/config/jejak.js';

describe('Jejak places and flythrough', () => {
	it('keeps every highlighted place, the centre and every tour stop inside the guestbook area', () => {
		for (const lm of LANDMARKS) expect(inJejakBounds(...lm.point), lm.id).toBe(true);
		expect(inJejakBounds(JEJAK_CENTER.lon, JEJAK_CENTER.lat)).toBe(true);
		for (const stop of TOUR) expect(inJejakBounds(...tourPoint(stop)), stop.id).toBe(true);
	});

	it('points tour stops at known places and gives each a usable camera pose', () => {
		const ids = new Set(LANDMARKS.map((l) => l.id));
		for (const stop of TOUR) {
			if (stop.landmark) expect(ids.has(stop.landmark), stop.id).toBe(true);
			else expect(stop.point, stop.id).toBeDefined();
			expect(stop.pitch).toBeLessThan(0);
			expect(stop.range).toBeGreaterThanOrEqual(150);
			expect(stop.fly).toBeGreaterThan(0);
			expect(stop.dwell).toBeGreaterThan(0);
		}
	});

	it('has unique ids', () => {
		expect(new Set(TOUR.map((s) => s.id)).size).toBe(TOUR.length);
		expect(new Set(LANDMARKS.map((l) => l.id)).size).toBe(LANDMARKS.length);
	});
});
