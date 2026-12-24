import type { RequestHandler } from './$types';
import { applyPinPlan } from '#lib/server/services/migration/projects-seeder.js';
import { isOwner } from '#lib/server/utils/project-visibility.js';
import { logError } from '#lib/server/utils/logger.js';

/** Pins the six showcase projects and unpins the rest. Owner only. */
export const POST: RequestHandler = async ({ locals }) => {
	if (!isOwner(locals)) {
		return Response.json({ message: 'Forbidden' }, { status: 403 });
	}

	try {
		const changes = await applyPinPlan();
		return Response.json({ changes });
	} catch (error: unknown) {
		logError('API:Admin:ApplyPins', error);
		return Response.json({ message: 'Applying pins failed' }, { status: 500 });
	}
};
