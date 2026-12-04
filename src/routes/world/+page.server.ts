import type { PageServerLoad } from './$types';
import { footprintService } from '#lib/server/services/footprint.service.js';

// Live data: never prerender.
export const prerender = false;

export const load: PageServerLoad = async ({ setHeaders, locals }) => {
	setHeaders({
		'cache-control': locals.user
			? 'private, no-store'
			: 'public, s-maxage=30, stale-while-revalidate=120'
	});
	return { footprints: await footprintService.listPublic() };
};
