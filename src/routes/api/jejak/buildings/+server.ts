import type { RequestHandler } from './$types';
import { getJejakBuildings } from '#lib/server/services/jejak-buildings.service.js';

/** GET /api/jejak/buildings — mid- and high-rise buildings of the Jejak area (OpenStreetMap), cached at the CDN for a week. */
export const GET: RequestHandler = async ({ fetch }) => {
	try {
		const buildings = await getJejakBuildings(fetch);
		return Response.json(
			{ buildings, attribution: '© OpenStreetMap contributors (ODbL)' },
			{
				headers: {
					'cache-control': buildings.length
						? 'public, s-maxage=604800, stale-while-revalidate=2592000'
						: 'public, s-maxage=300'
				}
			}
		);
	} catch (error) {
		console.error('Jejak buildings unavailable', error);
		return Response.json(
			{ buildings: [] },
			{ status: 503, headers: { 'cache-control': 'public, s-maxage=120' } }
		);
	}
};
