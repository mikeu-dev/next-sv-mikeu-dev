/**
 * Green spaces and railways of the Jejak area from OpenStreetMap
 * (© OpenStreetMap contributors, ODbL), via the Overpass API: parks, gardens,
 * grass and cemeteries (where the map grows trees) and the surface or
 * elevated railways (LRT Jabodebek, KRL commuter line) that carry its trains.
 * Fetched on the server and cached; the map reads a copy baked into the build.
 */
import { JEJAK_BOUNDS } from '#lib/config/jejak.js';
import type { JejakFeatures, JejakRail } from '#lib/types.js';
import { overpass, type OverpassOptions } from './overpass.js';

const TTL_MS = 24 * 60 * 60 * 1000;
let cache: { at: number; features: JejakFeatures } | null = null;

export function featuresQuery() {
	const { south, west, north, east } = JEJAK_BOUNDS;
	const b = `(${south},${west},${north},${east})`;
	return `[out:json][timeout:40];(way["leisure"~"^(park|garden)$"]${b};way["landuse"~"^(grass|cemetery|recreation_ground|village_green)$"]${b};relation["leisure"="park"]["type"="multipolygon"]${b};way["railway"~"^(light_rail|rail)$"]${b};);out tags geom;`;
}

interface El {
	type?: string;
	tags?: Record<string, string>;
	geometry?: { lat: number; lon: number }[];
	members?: { role?: string; geometry?: { lat: number; lon: number }[] }[];
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;
const pts = (g: { lat: number; lon: number }[] | undefined): [number, number][] =>
	(g ?? [])
		.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
		.map((p) => [round(p.lon), round(p.lat)]);
const closed = (r: [number, number][]) =>
	r.length >= 4 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1];

export function parseFeatures(json: unknown): JejakFeatures {
	const elements = (json as { elements?: El[] } | null)?.elements;
	const out: JejakFeatures = { parks: [], rails: [] };
	if (!Array.isArray(elements)) return out;
	for (const el of elements) {
		const t = el.tags ?? {};
		const rail = t.railway;
		if (el.type === 'way' && (rail === 'light_rail' || rail === 'rail')) {
			// underground lines (the MRT under Sudirman) are not drawn
			if (t.tunnel && t.tunnel !== 'no') continue;
			if (t.service) continue; // sidings and yards
			const g = pts(el.geometry);
			if (g.length < 2) continue;
			const layer = Number.parseInt(t.layer ?? '0', 10);
			const r: JejakRail = {
				k: rail,
				el: (t.bridge !== undefined && t.bridge !== 'no') || layer >= 1,
				g
			};
			out.rails.push(r);
			continue;
		}
		if (el.type === 'way') {
			const g = pts(el.geometry);
			if (closed(g)) out.parks.push(g);
		} else if (el.type === 'relation') {
			for (const m of el.members ?? []) {
				if (m.role !== 'outer') continue;
				const g = pts(m.geometry);
				if (closed(g)) out.parks.push(g);
			}
		}
	}
	return out;
}

export async function getJejakFeatures(
	fetchFn: typeof fetch = fetch,
	opts: OverpassOptions = {}
): Promise<JejakFeatures> {
	if (cache && Date.now() - cache.at < TTL_MS) return cache.features;
	const features = parseFeatures(
		await overpass(featuresQuery(), fetchFn, { timeoutMs: 45000, ...opts })
	);
	if (features.parks.length || features.rails.length) cache = { at: Date.now(), features };
	return features;
}
