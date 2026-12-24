import type { RequestHandler } from './$types';
import { seedNewProjects } from '#lib/server/services/migration/projects-seeder.js';
import { isOwner } from '#lib/server/utils/project-visibility.js';
import { logError } from '#lib/server/utils/logger.js';

/**
 * Adds the new portfolio projects as unpublished drafts.
 * Lives under /api/admin, so hooks.server.ts already requires the owner's session;
 * the owner check here is a second guard.
 */
export const POST: RequestHandler = async ({ locals }) => {
	if (!isOwner(locals)) {
		return Response.json({ message: 'Forbidden' }, { status: 403 });
	}

	try {
		const results = await seedNewProjects();
		return Response.json({ results });
	} catch (error: unknown) {
		logError('API:Admin:SeedProjects', error);
		return Response.json({ message: 'Seeding failed' }, { status: 500 });
	}
};
