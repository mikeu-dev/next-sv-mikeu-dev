import { BaseRepository } from '../core/base.repository';
import type { QueryDocumentSnapshot } from 'firebase-admin/firestore';

/** Stored shape of a Jejak note (`footprints` collection). */
export interface FootprintDoc {
	id: string;
	name: string;
	message: string;
	lon: number;
	lat: number;
	createdAt: Date;
	hidden: boolean;
	/** how many words the filter masked */
	censored: number;
}

export class FootprintRepository extends BaseRepository<FootprintDoc> {
	constructor() {
		super('footprints');
	}

	/** Newest first; `includeHidden` for the admin list. */
	async latest(limit: number, includeHidden = false): Promise<FootprintDoc[]> {
		const col = this.getCollection();
		if (!col) return [];
		const snapshot = await col.orderBy('createdAt', 'desc').limit(limit).get();
		return snapshot.docs
			.map((doc: QueryDocumentSnapshot) => ({ ...this.toPOJO(doc.data()), id: doc.id }))
			.filter((f: FootprintDoc) => includeHidden || !f.hidden);
	}
}
