import type { RequestHandler } from './$types';
import { getJejakRoads } from '#lib/server/services/jejak-roads.service.js';

/**
 * GET /api/jejak/roads.json — the same roads as /api/jejak/roads, written
 * once at build time and served as a static file (see buildings.json). Empty
 * when Overpass couldn't be reached during the build; the map then asks the
 * live endpoint.
 */
export const prerender = true;

export const GET: RequestHandler = async ({ fetch }) => {
	let roads: Awaited<ReturnType<typeof getJejakRoads>> = [];
	try {
		roads = await getJejakRoads(fetch, { rounds: 4, pauseMs: 20000 });
	} catch (error) {
		console.warn('Jejak roads not baked into the build:', error);
	}
	return Response.json({ roads, attribution: '© OpenStreetMap contributors (ODbL)' });
};
