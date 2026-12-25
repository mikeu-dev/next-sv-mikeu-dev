import { describe, expect, it, vi } from 'vitest';
import { overpass, OVERPASS_ENDPOINTS } from './overpass.js';

describe('overpass', () => {
	it('falls back to a mirror when the main instance is busy', async () => {
		const fetchFn = vi.fn(async (url: string) =>
			url === OVERPASS_ENDPOINTS[0]
				? new Response('busy', { status: 429 })
				: Response.json({ elements: [1] })
		);
		await expect(overpass('q', fetchFn as unknown as typeof fetch)).resolves.toEqual({
			elements: [1]
		});
		expect(fetchFn).toHaveBeenCalledTimes(2);
	});

	it('throws when every instance fails', async () => {
		const fetchFn = vi.fn(async () => new Response('down', { status: 504 }));
		await expect(overpass('q', fetchFn as unknown as typeof fetch)).rejects.toThrow(/504/);
		expect(fetchFn).toHaveBeenCalledTimes(OVERPASS_ENDPOINTS.length);
	});
});
