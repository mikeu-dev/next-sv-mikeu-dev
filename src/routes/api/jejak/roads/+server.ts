import type { RequestHandler } from './$types';
import { getJejakRoads } from '#lib/server/services/jejak-roads.service.js';

/** GET /api/jejak/roads — main roads of the Jejak area (OpenStreetMap), cached at the CDN for a week. */
export const GET: RequestHandler = async ({ fetch }) => {
	try {
		const roads = await getJejakRoads(fetch);
		return Response.json(
			{ roads, attribution: '© OpenStreetMap contributors (ODbL)' },
			{
				headers: {
					'cache-control': roads.length
						? 'public, s-maxage=604800, stale-while-revalidate=2592000'
						: 'public, s-maxage=300'
				}
			}
		);
	} catch (error) {
		console.error('Jejak roads unavailable', error);
		return Response.json(
			{ roads: [] },
			{ status: 503, headers: { 'cache-control': 'public, s-maxage=120' } }
		);
	}
};
