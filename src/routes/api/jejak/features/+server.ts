import type { RequestHandler } from './$types';
import { getJejakFeatures } from '#lib/server/services/jejak-features.service.js';

/** GET /api/jejak/features — parks and railways of the Jejak area (OpenStreetMap), cached at the CDN for a week. */
export const GET: RequestHandler = async ({ fetch }) => {
	try {
		const features = await getJejakFeatures(fetch);
		const some = features.parks.length || features.rails.length;
		return Response.json(
			{ ...features, attribution: '© OpenStreetMap contributors (ODbL)' },
			{
				headers: {
					'cache-control': some
						? 'public, s-maxage=604800, stale-while-revalidate=2592000'
						: 'public, s-maxage=300'
				}
			}
		);
	} catch (error) {
		console.error('Jejak features unavailable', error);
		return Response.json(
			{ parks: [], rails: [] },
			{ status: 503, headers: { 'cache-control': 'public, s-maxage=120' } }
		);
	}
};
