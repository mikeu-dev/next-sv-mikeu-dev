/**
 * Highlighted places shown on the Jejak map of Setiabudi (South Jakarta),
 * and the route of the camera flythrough that visits them.
 * Coordinates from Wikipedia; 3D buildings from OpenStreetMap
 * (© OpenStreetMap contributors, ODbL) via Cesium OSM Buildings.
 */
export interface Landmark {
	id: string;
	name: string;
	sub: { id: string; en: string };
	icon: 'road' | 'tower' | 'train';
	/** lon, lat */
	point: [number, number];
	/** metres: radius of the dashed ring drawn on the ground */
	radius: number;
}

export const LANDMARKS: Landmark[] = [
	{
		id: 'semanggi',
		name: 'Simpang Susun Semanggi',
		sub: { id: 'Sudirman × Gatot Subroto', en: 'Sudirman × Gatot Subroto' },
		icon: 'road',
		point: [106.814478, -6.219754],
		radius: 180
	},
	{
		id: 'mega-kuningan',
		name: 'Mega Kuningan',
		sub: { id: 'Kawasan perkantoran', en: 'Business district' },
		icon: 'tower',
		point: [106.82568, -6.23073],
		radius: 260
	},
	{
		id: 'lrt-setiabudi',
		name: 'Stasiun LRT Setiabudi',
		sub: { id: 'Jalan H.R. Rasuna Said', en: 'Jalan H.R. Rasuna Said' },
		icon: 'train',
		point: [106.830211, -6.209277],
		radius: 110
	}
];

/** Map centre: Setiabudi, between Semanggi, Kuningan and Rasuna Said. */
export const JEJAK_CENTER = { lon: 106.8245, lat: -6.2205 } as const;

/**
 * One stop of the flythrough: the camera flies to the point, then circles it
 * slowly for `dwell` ms. `heading` is the direction the camera looks (degrees
 * from north), `pitch` its tilt below the horizon, `range` its distance (m).
 */
export interface TourStop {
	id: string;
	/** id of a LANDMARKS entry (its label is highlighted), or a point of its own */
	landmark?: string;
	point?: [number, number];
	range: number;
	pitch: number;
	heading: number;
	/** seconds of flight from the previous stop */
	fly: number;
	/** ms spent circling the stop */
	dwell: number;
}

export const TOUR: TourStop[] = [
	{
		id: 'semanggi',
		landmark: 'semanggi',
		range: 700,
		pitch: -32,
		heading: 60,
		fly: 4.5,
		dwell: 5000
	},
	{
		id: 'rasuna-said',
		point: [106.831, -6.2195],
		range: 900,
		pitch: -18,
		heading: 180,
		fly: 4,
		dwell: 5000
	},
	{
		id: 'lrt-setiabudi',
		landmark: 'lrt-setiabudi',
		range: 520,
		pitch: -28,
		heading: 150,
		fly: 3.5,
		dwell: 4500
	},
	{
		id: 'mega-kuningan',
		landmark: 'mega-kuningan',
		range: 850,
		pitch: -20,
		heading: 320,
		fly: 4.5,
		dwell: 6000
	}
];

/** [lon, lat] of a tour stop. */
export const tourPoint = (stop: TourStop): [number, number] => {
	if (stop.point) return stop.point;
	const lm = LANDMARKS.find((l) => l.id === stop.landmark);
	if (!lm) throw new Error(`Unknown tour landmark: ${stop.landmark}`);
	return lm.point;
};

/** SVG path data (24×24, stroked) per landmark icon. */
export const LANDMARK_ICONS: Record<Landmark['icon'], string> = {
	road: '<path d="M4 20c4-4 4-12 8-16"/><path d="M20 20c-4-4-4-12-8-16"/><path d="M3 12h18"/>',
	tower:
		'<path d="M5 21V8l5-3v16"/><path d="M10 21V3l6 3v15"/><path d="M16 21v-9l4 2v7"/><path d="M3 21h18"/>',
	train:
		'<rect x="6" y="3" width="12" height="13" rx="3"/><path d="M6 10h12"/><path d="M9 20l-2 2M15 20l2 2"/>'
};

export const formatCoords = (lat: number, lon: number) =>
	`${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`;
