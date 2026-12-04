import type { PageServerLoad } from './$types';
import { footprintService } from '#lib/server/services/footprint.service.js';

export const load: PageServerLoad = async () => ({
	footprints: await footprintService.listForAdmin(200).catch(() => [])
});
