/**
 * Highlighted places shown on the Jejak map to introduce the town.
 * Geometry from OpenStreetMap (© OpenStreetMap contributors, ODbL).
 */
export interface Landmark {
	id: string;
	name: string;
	sub: { id: string; en: string };
	icon: 'water' | 'mosque' | 'train';
	kind: 'water' | 'building' | 'point';
	/** lon lat pairs, closed ring (water / building) */
	ring?: string;
	/** lon, lat (point) */
	point?: [number, number];
	/** metres (point) */
	radius?: number;
}

export const LANDMARKS: Landmark[] = [
	{
		id: 'situ-buleud',
		name: 'Taman Air Mancur Sri Baduga',
		sub: { id: 'Situ Buleud', en: 'Situ Buleud lake' },
		icon: 'water',
		kind: 'water',
		ring: '107.445434 -6.556661 107.445488 -6.557620 107.445649 -6.557994 107.445810 -6.558122 107.446038 -6.558205 107.446296 -6.558226 107.446507 -6.558153 107.446786 -6.557844 107.446861 -6.557695 107.446872 -6.557439 107.446840 -6.556864 107.446725 -6.556382 107.446561 -6.556128 107.446314 -6.556043 107.446057 -6.556032 107.445824 -6.556105 107.445631 -6.556223 107.445499 -6.556416 107.445434 -6.556661'
	},
	{
		id: 'masjid-agung',
		name: 'Masjid Agung Purwakarta',
		sub: { id: 'Pusat kota', en: 'Town centre' },
		icon: 'mosque',
		kind: 'building',
		ring: '107.440860 -6.555784 107.441083 -6.555892 107.441205 -6.555645 107.440982 -6.555537 107.440860 -6.555784'
	},
	{
		id: 'stasiun',
		name: 'Stasiun Purwakarta',
		sub: { id: 'Jalur Cikampek–Padalarang', en: 'Cikampek–Padalarang line' },
		icon: 'train',
		kind: 'point',
		point: [107.446532, -6.55278],
		radius: 110
	}
];

/** Map centre: Purwakarta town centre. */
export const JEJAK_CENTER = { lon: 107.4438, lat: -6.5555 } as const;

/** SVG path data (24×24, stroked) per landmark icon. */
export const LANDMARK_ICONS: Record<Landmark['icon'], string> = {
	water: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
	mosque: '<path d="M4 20h16"/><path d="M6 20v-6a6 6 0 0 1 12 0v6"/><path d="M12 4v4"/>',
	train:
		'<rect x="6" y="3" width="12" height="13" rx="3"/><path d="M6 10h12"/><path d="M9 20l-2 2M15 20l2 2"/>'
};

export const formatCoords = (lat: number, lon: number) =>
	`${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`;
