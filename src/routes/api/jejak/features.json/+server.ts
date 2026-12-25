import type { RequestHandler } from './$types';
import type { JejakFeatures } from '#lib/types.js';
import { getJejakFeatures } from '#lib/server/services/jejak-features.service.js';

/**
 * GET /api/jejak/features.json — the same parks and railways as
 * /api/jejak/features, written once at build time and served as a static file
 * (see buildings.json). Empty when Overpass couldn't be reached during the
 * build; the map then asks the live endpoint.
 */
export const prerender = true;

export const GET: RequestHandler = async ({ fetch }) => {
	let features: JejakFeatures = { parks: [], rails: [] };
	try {
		features = await getJejakFeatures(fetch, { rounds: 4, pauseMs: 20000 });
	} catch (error) {
		console.warn('Jejak features not baked into the build:', error);
	}
	return Response.json({ ...features, attribution: '© OpenStreetMap contributors (ODbL)' });
};
