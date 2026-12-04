import type { RequestHandler } from './$types';
import { z } from 'zod';
import { footprintService } from '#lib/server/services/footprint.service.js';
import { env } from '#lib/server/config/env.js';

// /api/admin is also guarded in hooks.server.ts; checked again here.
const isOwner = (locals: App.Locals) => !!locals.user && locals.user.email === env.OWNER_EMAIL;

/** PATCH { hidden: boolean } — hide or show a note. */
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (!isOwner(locals)) return Response.json({ message: 'Forbidden' }, { status: 403 });
	const body = z.object({ hidden: z.boolean() }).safeParse(await request.json().catch(() => null));
	if (!body.success) return Response.json({ message: 'Invalid body' }, { status: 400 });
	await footprintService.setHidden(params.id, body.data.hidden);
	return Response.json({ ok: true });
};

/** DELETE — remove a note for good. */
export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!isOwner(locals)) return Response.json({ message: 'Forbidden' }, { status: 403 });
	await footprintService.remove(params.id);
	return Response.json({ ok: true });
};
