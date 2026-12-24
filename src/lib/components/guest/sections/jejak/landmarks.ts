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
 * Flythrough route: the camera glides at street height along a smooth curve
 * through these points, snapped onto the real roads (OpenStreetMap), from
 * the north end of Jalan Sudirman via Semanggi and Gatot Subroto to Mega
 * Kuningan, then up Jalan H.R. Rasuna Said to LRT Setiabudi. The points sit
 * on those roads in OpenStreetMap (Dec 2026); `landmark` highlights that
 * place's label while the camera is near.
 */
export interface RoutePoint {
	id: string;
	/** lon, lat */
	point: [number, number];
	landmark?: string;
	/**
	 * A point the street path is routed through. The others only shape the
	 * fallback curve (no street data) and say where a landmark's label shows.
	 */
	via?: true;
}

// Points read off the OSM main roads (Sudirman, Gatot Subroto, Rasuna Said)
export const ROUTE: RoutePoint[] = [
	{ id: 'sudirman-dukuh-atas', point: [106.823005, -6.201069], via: true },
	{ id: 'sudirman-bendungan-hilir', point: [106.822, -6.2067] },
	{ id: 'sudirman-karet', point: [106.8213, -6.2097] },
	{ id: 'sudirman-south', point: [106.8169, -6.2157] },
	{ id: 'semanggi', point: [106.813416, -6.220531], landmark: 'semanggi' },
	{ id: 'gatot-subroto', point: [106.8194, -6.2301], via: true },
	{ id: 'mega-kuningan', point: [106.8251, -6.2357], landmark: 'mega-kuningan' },
	{ id: 'kuningan', point: [106.8308, -6.233206], via: true },
	{ id: 'rasuna-said-south', point: [106.833, -6.2267] },
	{ id: 'rasuna-said', point: [106.832, -6.2211] },
	{ id: 'lrt-setiabudi', point: [106.830124, -6.209316], landmark: 'lrt-setiabudi', via: true }
];

/** Glide speed along the route, metres per second (about 125 km/h): slow enough for the photo tiles to stream in. */
export const TOUR_SPEED = 35;
/** Camera height above the street while gliding along it, metres. */
export const TOUR_STREET_ALTITUDE = 30;
/** Clearance above anything taller under the path (a flyover, a roof), metres. */
export const TOUR_CLEARANCE = 20;
/** Camera height above the ground when the streets can't be loaded, metres. */
export const TOUR_FALLBACK_ALTITUDE = 320;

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
