import type { Footprint } from '#lib/types.js';
import { FootprintRepository, type FootprintDoc } from '../repositories/footprint.repository';
import type { FootprintInput } from '../schemas/footprint.schema';
import { censor, containsLink } from '../utils/word-filter';
import { persistentCache } from '../utils/cache.util';

const CACHE_KEY = 'footprints_public';
const PUBLIC_LIMIT = 300;

export type CreateResult =
	| { ok: true; footprint: Footprint; censored: number }
	| { ok: false; reason: 'link' };

const toPublic = (f: FootprintDoc): Footprint => ({
	id: f.id,
	name: f.name,
	message: f.message,
	lon: f.lon,
	lat: f.lat,
	createdAt: (f.createdAt instanceof Date ? f.createdAt : new Date(f.createdAt)).toISOString()
});

/**
 * Visitor notes on the Jejak map. Notes are censored before they are stored
 * (nothing uncensored is kept) and appear right away; the owner can hide or
 * delete them from the admin panel. No visitor location, IP or identifier is
 * stored — only the point the visitor chose on the map.
 */
export class FootprintService {
	private repository = new FootprintRepository();

	async listPublic(): Promise<Footprint[]> {
		return persistentCache.getWithFetch(
			CACHE_KEY,
			async () => {
				try {
					return (await this.repository.latest(PUBLIC_LIMIT)).map(toPublic);
				} catch (error) {
					console.error('FootprintService: failed to list footprints', error);
					return [];
				}
			},
			60 * 1000
		);
	}

	async listForAdmin(limit = 200): Promise<(Footprint & { hidden: boolean; censored: number })[]> {
		const docs = await this.repository.latest(limit, true);
		return docs.map((f) => ({ ...toPublic(f), hidden: !!f.hidden, censored: f.censored ?? 0 }));
	}

	async create(input: FootprintInput): Promise<CreateResult> {
		if (containsLink(input.message) || containsLink(input.name))
			return { ok: false, reason: 'link' };
		const message = censor(input.message);
		const name = censor(input.name);
		const doc = await this.repository.create({
			name: name.text,
			message: message.text,
			lon: Math.round(input.lon * 1e6) / 1e6,
			lat: Math.round(input.lat * 1e6) / 1e6,
			createdAt: new Date(),
			hidden: false,
			censored: message.count + name.count
		});
		persistentCache.clear(CACHE_KEY);
		return { ok: true, footprint: toPublic(doc), censored: message.count + name.count };
	}

	async setHidden(id: string, hidden: boolean): Promise<void> {
		await this.repository.update(id, { hidden });
		persistentCache.clear(CACHE_KEY);
	}

	async remove(id: string): Promise<void> {
		await this.repository.delete(id);
		persistentCache.clear(CACHE_KEY);
	}
}

export const footprintService = new FootprintService();
