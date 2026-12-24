/**
 * Roads of the Jejak area from OpenStreetMap (© OpenStreetMap contributors,
 * ODbL), via the Overpass API. The Jejak map uses them to keep its
 * flythrough over the streets and to place its procedural traffic and street
 * lights. Fetched on the server and cached, so visitors never call Overpass.
 */
import { JEJAK_BOUNDS } from '#lib/config/jejak.js';
import type { JejakRoad, JejakRoadKind } from '#lib/types.js';

const OVERPASS = 'https://overpass-api.de/api/interpreter';
const KINDS: readonly JejakRoadKind[] = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];
const TTL_MS = 24 * 60 * 60 * 1000;

let cache: { at: number; roads: JejakRoad[] } | null = null;

export function overpassQuery() {
	const { south, west, north, east } = JEJAK_BOUNDS;
	return `[out:json][timeout:25];way["highway"~"^(${KINDS.join('|')})(_link)?$"](${south},${west},${north},${east});out tags geom;`;
}

interface OverpassWay {
	type?: string;
	tags?: Record<string, string>;
	geometry?: { lat: number; lon: number }[];
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Overpass JSON → compact roads (kind, one-way, lanes, [lon, lat] points). */
export function parseOverpass(json: unknown): JejakRoad[] {
	const elements = (json as { elements?: OverpassWay[] } | null)?.elements;
	if (!Array.isArray(elements)) return [];
	const roads: JejakRoad[] = [];
	for (const el of elements) {
		if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
		const base = (el.tags?.highway ?? '').replace(/_link$/, '') as JejakRoadKind;
		if (!KINDS.includes(base)) continue;
		const g = el.geometry
			.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
			.map((p) => [round(p.lon), round(p.lat)] as [number, number]);
		if (g.length < 2) continue;
		const lanes = Number.parseInt(el.tags?.lanes ?? '', 10);
		roads.push({
			k: base,
			link: (el.tags?.highway ?? '').endsWith('_link'),
			o: el.tags?.oneway === 'yes' || el.tags?.junction === 'roundabout',
			l: Number.isFinite(lanes) && lanes > 0 ? Math.min(lanes, 8) : undefined,
			g
		});
	}
	return roads;
}

export async function getJejakRoads(fetchFn: typeof fetch = fetch): Promise<JejakRoad[]> {
	if (cache && Date.now() - cache.at < TTL_MS) return cache.roads;
	const res = await fetchFn(OVERPASS, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			'user-agent': 'Jejak-map/1.0 (+https://www.mikeudev.my.id/world)'
		},
		body: new URLSearchParams({ data: overpassQuery() }),
		signal: AbortSignal.timeout(30000)
	});
	if (!res.ok) throw new Error(`Overpass responded ${res.status}`);
	const roads = parseOverpass(await res.json());
	if (roads.length) cache = { at: Date.now(), roads };
	return roads;
}
