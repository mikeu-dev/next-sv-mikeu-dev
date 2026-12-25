/**
 * Mid- and high-rise buildings of the Jejak area from OpenStreetMap
 * (© OpenStreetMap contributors, ODbL), via the Overpass API: footprints with
 * a height (or a number of floors). The OpenFreeMap vector tiles leave most
 * of Setiabudi's towers out at the zoom the tiles are cut at, so the Jejak map
 * extrudes these itself. Fetched on the server and cached, so visitors never
 * call Overpass.
 */
import { JEJAK_BOUNDS } from '#lib/config/jejak.js';
import type { JejakBuilding } from '#lib/types.js';

const OVERPASS = 'https://overpass-api.de/api/interpreter';
const TTL_MS = 24 * 60 * 60 * 1000;
/** metres per floor when only building:levels is mapped */
const FLOOR = 3.4;
/** lower buildings are left to the vector tiles */
const MIN_HEIGHT = 10;

let cache: { at: number; buildings: JejakBuilding[] } | null = null;

export function buildingsQuery() {
	const { south, west, north, east } = JEJAK_BOUNDS;
	const bbox = `(${south},${west},${north},${east})`;
	return `[out:json][timeout:60];(way["building"]["building:levels"]${bbox};way["building"]["height"]${bbox};way["building:part"]["building:levels"]${bbox};way["building:part"]["height"]${bbox};relation["building"]["type"="multipolygon"]${bbox};);out tags geom;`;
}

interface OverpassElement {
	type?: string;
	tags?: Record<string, string>;
	geometry?: { lat: number; lon: number }[];
	members?: { type?: string; role?: string; geometry?: { lat: number; lon: number }[] }[];
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;
const num = (s: string | undefined) => {
	const n = Number.parseFloat((s ?? '').replace(',', '.'));
	return Number.isFinite(n) ? n : null;
};

/** Height in metres from OSM tags (height, else floors), or null. */
export function heightOf(tags: Record<string, string> = {}): number | null {
	const h = num(tags.height);
	if (h !== null && h > 0 && h < 700) return h;
	const levels = num(tags['building:levels']);
	if (levels !== null && levels > 0 && levels < 200) return levels * FLOOR;
	return null;
}

function minHeightOf(tags: Record<string, string> = {}): number {
	const m = num(tags.min_height);
	if (m !== null && m >= 0) return m;
	const minLevel = num(tags['building:min_level']);
	return minLevel !== null && minLevel > 0 ? minLevel * FLOOR : 0;
}

function ring(points: { lat: number; lon: number }[] | undefined): [number, number][] | null {
	if (!Array.isArray(points) || points.length < 4) return null;
	const g = points
		.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
		.map((p) => [round(p.lon), round(p.lat)] as [number, number]);
	if (g.length < 4) return null;
	const [a, b] = [g[0], g[g.length - 1]];
	if (a[0] !== b[0] || a[1] !== b[1]) return null; // not a closed footprint
	return g;
}

/** Overpass JSON → compact buildings (height, base height, footprint ring). */
export function parseBuildings(json: unknown): JejakBuilding[] {
	const elements = (json as { elements?: OverpassElement[] } | null)?.elements;
	if (!Array.isArray(elements)) return [];
	const out: JejakBuilding[] = [];
	for (const el of elements) {
		const h = heightOf(el.tags);
		if (h === null || h < MIN_HEIGHT) continue;
		const m = Math.min(minHeightOf(el.tags), h - 1);
		const rings =
			el.type === 'way'
				? [ring(el.geometry)]
				: el.type === 'relation'
					? (el.members ?? []).filter((mb) => mb.role === 'outer').map((mb) => ring(mb.geometry))
					: [];
		for (const g of rings) {
			if (!g) continue;
			out.push(m > 0 ? { h: Math.round(h), m: Math.round(m), g } : { h: Math.round(h), g });
		}
	}
	return out;
}

export async function getJejakBuildings(fetchFn: typeof fetch = fetch): Promise<JejakBuilding[]> {
	if (cache && Date.now() - cache.at < TTL_MS) return cache.buildings;
	const res = await fetchFn(OVERPASS, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			'user-agent': 'Jejak-map/1.0 (+https://www.mikeudev.my.id/world)'
		},
		body: new URLSearchParams({ data: buildingsQuery() }),
		signal: AbortSignal.timeout(60000)
	});
	if (!res.ok) throw new Error(`Overpass responded ${res.status}`);
	const buildings = parseBuildings(await res.json());
	if (buildings.length) cache = { at: Date.now(), buildings };
	return buildings;
}
