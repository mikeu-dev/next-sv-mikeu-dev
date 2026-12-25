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

export async function overpass(
	query: string,
	fetchFn: typeof fetch = fetch,
	timeoutMs = 60000
): Promise<unknown> {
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
