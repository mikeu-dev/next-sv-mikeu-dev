import type { RequestHandler } from './$types';
import { footprintService } from '#lib/server/services/footprint.service.js';
import { footprintInputSchema } from '#lib/server/schemas/footprint.schema.js';
import { checkRateLimit } from '#lib/server/middleware/rate-limit.js';
import { isHumanBrowser } from '#lib/server/utils/visit-request.js';

/** GET /api/footprints — visible Jejak notes, newest first. */
export const GET: RequestHandler = async () => {
	const footprints = await footprintService.listPublic();
	return Response.json(
		{ footprints },
		{ headers: { 'cache-control': 'public, s-maxage=30, stale-while-revalidate=120' } }
	);
};

/**
 * POST /api/footprints — leave a note at a point the visitor picked on the
 * map. The client address is used only, in memory, for rate limiting; it is
 * never stored, and neither is any location of the visitor.
 */
export const POST: RequestHandler = async (event) => {
	const limited = checkRateLimit(event, {
		maxRequests: 3,
		windowMs: 10 * 60 * 1000,
		message: 'Terlalu banyak jejak dalam waktu singkat. Coba lagi beberapa menit lagi.'
	});
	if (limited) return limited;

	const { request } = event;
	if (!isHumanBrowser(request.headers.get('user-agent'), request.headers.get('accept-language'))) {
		return Response.json({ message: 'Permintaan ditolak.' }, { status: 403 });
	}

	const parsed = footprintInputSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) {
		return Response.json({ message: 'Data jejak tidak valid.', code: 'invalid' }, { status: 400 });
	}
	// Honeypot filled in: pretend it worked, store nothing.
	if (parsed.data.website) return new Response(null, { status: 204 });

	try {
		const result = await footprintService.create(parsed.data);
		if (!result.ok) {
			return Response.json(
				{ message: 'Jejak tidak boleh berisi tautan atau kontak.', code: 'link' },
				{ status: 422 }
			);
		}
		return Response.json(
			{ footprint: result.footprint, censored: result.censored },
			{ status: 201 }
		);
	} catch (error) {
		console.error('Failed to store footprint', error);
		return Response.json({ message: 'Gagal menyimpan jejak.' }, { status: 500 });
	}
};
