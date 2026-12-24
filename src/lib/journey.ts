import type { JourneyItem } from '#lib/types.js';

/**
 * HTML `pattern` for the journey year field: a single year ("2023"), a closed
 * range ("2023 — 2026") or an ongoing role ("2026 — Sekarang" / "2026 — Present").
 *
 * Kept in a constant because Svelte reads `{4}` inside a quoted attribute as an
 * expression, which silently turns `\d{4}` into `\d4`.
 */
export const JOURNEY_YEAR_PATTERN = '\\d{4}(\\s*(—|–|-)\\s*(\\d{4}|Sekarang|Present))?';

const isFilled = (value: unknown): value is string =>
	typeof value === 'string' && value.trim() !== '';

/**
 * Each locale is stored in its own document, so an item only needs its own
 * title and description. The `*_id` / `*_en` fields are optional: items saved
 * before they existed do not have them.
 */
export function isValidJourneyItem(item: unknown): item is JourneyItem {
	if (!item || typeof item !== 'object') return false;
	const { year, title, description } = item as Record<string, unknown>;
	return isFilled(year) && isFilled(title) && isFilled(description);
}
