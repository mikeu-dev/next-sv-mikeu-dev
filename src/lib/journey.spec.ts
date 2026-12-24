import { describe, expect, it } from 'vitest';
import { JOURNEY_YEAR_PATTERN, isValidJourneyItem } from './journey';

describe('JOURNEY_YEAR_PATTERN', () => {
	// Browsers anchor the pattern and compile it with the `v` flag
	const pattern = new RegExp(`^(?:${JOURNEY_YEAR_PATTERN})$`, 'v');

	it.each(['2023', '2023 — 2026', '2026 — Sekarang', '2026 — Present', '2023-2026'])(
		'accepts %s',
		(year) => expect(pattern.test(year)).toBe(true)
	);

	it.each(['', '23', '2023 —', 'Sekarang', '2023 — nanti'])('rejects "%s"', (year) =>
		expect(pattern.test(year)).toBe(false)
	);
});

describe('isValidJourneyItem', () => {
	const legacy = { year: '2023', title: 'Web Developer', description: 'Built things' };

	it('accepts items saved before the per-locale fields existed', () => {
		expect(isValidJourneyItem(legacy)).toBe(true);
	});

	it('rejects items with a missing or blank field', () => {
		expect(isValidJourneyItem({ ...legacy, title: ' ' })).toBe(false);
		expect(isValidJourneyItem({ year: '2023', title: 'Web Developer' })).toBe(false);
		expect(isValidJourneyItem(null)).toBe(false);
	});
});
