import { z } from 'zod';
import { JEJAK_BOUNDS, JEJAK_MESSAGE_MAX, JEJAK_NAME_MAX } from '#lib/config/jejak.js';

const text = (max: number) =>
	z
		.string()
		.transform((s) =>
			s
				.replace(/[\u0000-\u001f\u007f]/g, ' ')
				.replace(/\s+/g, ' ')
				.trim()
		)
		.pipe(z.string().max(max));

export const footprintInputSchema = z.object({
	name: text(JEJAK_NAME_MAX).optional().default(''),
	message: text(JEJAK_MESSAGE_MAX).pipe(z.string().min(2)),
	lon: z.number().finite().min(JEJAK_BOUNDS.west).max(JEJAK_BOUNDS.east),
	lat: z.number().finite().min(JEJAK_BOUNDS.south).max(JEJAK_BOUNDS.north),
	/** honeypot: a field people never see; bots fill it in */
	website: z.string().max(200).optional().default('')
});

export type FootprintInput = z.infer<typeof footprintInputSchema>;
