/**
 * Overpass API with a fallback: the main instance often answers 429 or 504
 * when asked twice in a row (as a build does for roads and buildings), so the
 * query is tried on two public mirrors before giving up.
 */
export const OVERPASS_ENDPOINTS = [
	'https://overpass-api.de/api/interpreter',
	'https://overpass.private.coffee/api/interpreter',
	'https://overpass.kumi.systems/api/interpreter'
];

export interface OverpassOptions {
	timeoutMs?: number;
	/** passes over all instances; a build can afford to wait for a free slot */
	rounds?: number;
	/** pause between passes (Overpass frees a slot within seconds to a minute) */
	pauseMs?: number;
}

export async function overpass(
	query: string,
	fetchFn: typeof fetch = fetch,
	{ timeoutMs = 60000, rounds = 1, pauseMs = 20000 }: OverpassOptions = {}
): Promise<unknown> {
	let lastError: unknown = null;
	for (let round = 0; round < rounds; round++) {
		if (round) await new Promise((r) => setTimeout(r, pauseMs));
		try {
			return await overpassOnce(query, fetchFn, timeoutMs);
		} catch (error) {
			lastError = error;
		}
	}
	throw lastError ?? new Error('Overpass unavailable');
}

async function overpassOnce(query: string, fetchFn: typeof fetch, timeoutMs: number) {
	let lastError: unknown = null;
	for (const url of OVERPASS_ENDPOINTS) {
		try {
			const res = await fetchFn(url, {
				method: 'POST',
				headers: {
					'content-type': 'application/x-www-form-urlencoded',
					'user-agent': 'Jejak-map/1.0 (+https://www.mikeudev.my.id/world)'
				},
				body: new URLSearchParams({ data: query }),
				signal: AbortSignal.timeout(timeoutMs)
			});
			if (!res.ok) throw new Error(`Overpass ${new URL(url).host} responded ${res.status}`);
			return await res.json();
		} catch (error) {
			lastError = error;
		}
	}
	throw lastError ?? new Error('Overpass unavailable');
}
