import type { RequestHandler } from './$types';
import { getJejakBuildings } from '#lib/server/services/jejak-buildings.service.js';

/**
 * GET /api/jejak/buildings.json — the same buildings as /api/jejak/buildings,
 * written once at build time and served as a static file, so the first
 * visitor after a deploy doesn't wait on Overpass. If Overpass can't be
 * reached during the build the list is empty and the map asks the live
 * endpoint instead.
 */
export const prerender = true;

export const GET: RequestHandler = async ({ fetch }) => {
	let buildings: Awaited<ReturnType<typeof getJejakBuildings>> = [];
	try {
		buildings = await getJejakBuildings(fetch, { rounds: 4, pauseMs: 20000 });
	} catch (error) {
		console.warn('Jejak buildings not baked into the build:', error);
	}
	return Response.json({ buildings, attribution: '© OpenStreetMap contributors (ODbL)' });
};
