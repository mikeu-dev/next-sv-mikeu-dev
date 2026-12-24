import type { RequestHandler } from '@sveltejs/kit';
import { isValidJourneyItem } from '#lib/journey.js';
import { JourneyService } from '#lib/server/services/journey.service.js';
import { isOwner } from '#lib/server/utils/project-visibility.js';

const journeyService = new JourneyService();

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	if (!isOwner(locals)) {
		return Response.json({ error: 'Unauthorized' }, { status: 401 });
	}

	const { lang } = params;

	if (lang !== 'en' && lang !== 'id') {
		return Response.json({ error: 'Invalid language' }, { status: 400 });
	}

	try {
		const { items } = await request.json();

		// Validate data structure
		if (!Array.isArray(items)) {
			return Response.json({ error: 'Invalid data structure' }, { status: 400 });
		}

		// Validate each item
		if (!items.every(isValidJourneyItem)) {
			return Response.json({ error: 'Invalid item structure' }, { status: 400 });
		}

		// Update via Service
		await journeyService.updateJourney(lang as 'en' | 'id', items);

		return Response.json({ success: true, message: 'Journey updated successfully' });
	} catch (error: unknown) {
		console.error('Update journey error:', error);
		const message = error instanceof Error ? error.message : 'Failed to update journey';
		return Response.json({ error: message }, { status: 500 });
	}
};

export const prerender = false;
