/** The live hero's ground plan and analysis layers as a MapLibre style. No tile server involved. */
import type { Feature as GeoFeature, Geometry } from 'geojson';
import type {
	ExpressionSpecification,
	GeoJSONSourceSpecification,
	LayerSpecification,
	StyleSpecification
} from 'maplibre-gl';
import { MPP0, toLonLat, type Plan, type Pt } from './camera.js';
import { points } from './geometry.js';
import { tonedCss } from './tone.js';

const MAX_ZOOM = 18;

/** A line width in metres on the ground, whatever the zoom. */
const metres = (w: number): ExpressionSpecification => [
	'interpolate',
	['exponential', 2],
	['zoom'],
	8,
	(w / MPP0) * 2 ** 8,
	22,
	(w / MPP0) * 2 ** 22
];

type Feature = GeoFeature<Geometry, { k: string }>;
const line = (k: string, pts: Pt[]): Feature => ({
	type: 'Feature',
	properties: { k },
	geometry: { type: 'LineString', coordinates: pts.map(toLonLat) }
});
const area = (k: string, pts: Pt[]): Feature => ({
	type: 'Feature',
	properties: { k },
	geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]].map(toLonLat)] }
});
const circle = ([x, y]: number[], r: number): Pt[] =>
	Array.from({ length: 72 }, (_, i) => {
		const a = (i / 72) * Math.PI * 2;
		return [x + Math.cos(a) * r, y + Math.sin(a) * r];
	});
const source = (features: Feature[], more = {}): GeoJSONSourceSpecification => ({
	type: 'geojson',
	data: { type: 'FeatureCollection', features },
	maxzoom: MAX_ZOOM,
	...more
});

export interface Accents {
	primary: string;
	route: string;
}
type Paint = Record<string, unknown>;

/** Every paint property that changes with the site's theme, by layer. */
export function themePaint(dark: boolean, a: Accents): Record<string, Paint> {
	const c = (hex: string, alpha = 1) => tonedCss(dark, hex, alpha);
	return {
		ground: { 'background-color': c('#f2efe9') },
		'street-case': { 'line-color': c('#e2dccf') },
		street: { 'line-color': c('#ffffff') },
		park: { 'fill-color': c('#cde8c2') },
		path: { 'line-color': c('#b3d7a5') },
		river: { 'line-color': c('#aad3e6') },
		glint: { 'line-color': c('#ffffff', 0.35) },
		pond: { 'fill-color': c('#aad3e6') },
		'highway-case': { 'line-color': c('#e9c46f') },
		highway: { 'line-color': c('#ffe3a3') },
		pier: { 'fill-color': c('#9c7a55') },
		'reach-area': { 'fill-color': a.primary },
		reach: { 'line-color': a.primary },
		'reach-near': { 'line-color': a.primary },
		'zone-area': { 'fill-color': a.primary },
		route: { 'line-color': a.route }
	};
}

/** The analysis layers each switch in the hero's panel controls. */
export const SWITCHED = {
	route: ['route-case', 'route'],
	buffer: ['reach-area', 'reach', 'reach-near', 'pier'],
	poly: ['zone-area', 'zone']
} as const;

/** The first analysis layer; the custom ground layer goes right under it. */
export const FIRST_OVERLAY = 'reach-area';

/** The park's outline drawn up to `t` (0..1) of its length. */
export const zoneTrace = (t: number, colour: string): ExpressionSpecification =>
	t >= 1
		? ['step', ['line-progress'], colour, 2, colour]
		: ['step', ['line-progress'], colour, Math.max(0.001, t), 'rgba(0,0,0,0)'];

export function heroStyle(plan: Plan, dark: boolean, accents: Accents): StyleSpecification {
	const river = points(plan.river);
	const zone = points(plan.parks[plan.park]);
	const { at, along } = plan.pier;
	const across = [along[1], -along[0]];
	const pier = [
		[-34, -4],
		[-34, 4],
		[-10, 4],
		[-10, -4]
	].map(
		([k, w]): Pt => [at[0] + across[0] * k + along[0] * w, at[1] + across[1] * k + along[1] * w]
	);
	const paint = themePaint(dark, accents);
	const lines = (
		id: string,
		src: string,
		width: ExpressionSpecification | number,
		more: { kind?: string; cap?: 'round' | 'square' | 'butt'; paint?: Paint } = {}
	) =>
		({
			id,
			type: 'line',
			source: src,
			...(more.kind ? { filter: ['==', ['get', 'k'], more.kind] } : {}),
			layout: { 'line-cap': more.cap ?? 'round', 'line-join': 'round' },
			paint: { 'line-width': width, ...paint[id], ...more.paint }
		}) as LayerSpecification;
	const fill = (id: string, src: string, kind: string, more: Paint = {}) =>
		({
			id,
			type: 'fill',
			source: src,
			filter: ['==', ['get', 'k'], kind],
			paint: { ...paint[id], ...more }
		}) as LayerSpecification;

	return {
		version: 8,
		sources: {
			plan: source([
				...plan.streets.map(([v, c, lo, hi]) =>
					line(
						'street',
						v
							? [
									[c, lo],
									[c, hi]
								]
							: [
									[lo, c],
									[hi, c]
								]
					)
				),
				...plan.parks.map((p) => area('park', points(p))),
				...plan.paths.map((p) => line('path', points(p))),
				line('river', river),
				line('glint', river.slice(6, 60)),
				area('pond', points(plan.pond)),
				...plan.highways.map((p) => line('highway', points(p)))
			]),
			analysis: source([
				area('reach', circle(at, 200)),
				area('near', circle(at, 100)),
				area('pier', pier),
				area('zone', zone),
				line('route', points(plan.route))
			]),
			zone: source([line('zone', [...zone, zone[0]])], { lineMetrics: true })
		},
		layers: [
			{ id: 'ground', type: 'background', paint: paint.ground },
			lines('street-case', 'plan', metres(13), { kind: 'street', cap: 'square' }),
			lines('street', 'plan', metres(8), { kind: 'street', cap: 'square' }),
			fill('park', 'plan', 'park'),
			lines('path', 'plan', metres(1.6), {
				kind: 'path',
				cap: 'butt',
				paint: { 'line-dasharray': [3, 3] }
			}),
			lines('river', 'plan', metres(46), { kind: 'river' }),
			lines('glint', 'plan', metres(10), { kind: 'glint' }),
			fill('pond', 'plan', 'pond'),
			lines('highway-case', 'plan', metres(16), { kind: 'highway' }),
			lines('highway', 'plan', metres(11), { kind: 'highway' }),
			// the custom ground layer (haze and shadows) is added here
			fill('reach-area', 'analysis', 'reach', { 'fill-opacity': 0.08 }),
			lines('reach', 'analysis', 2, { kind: 'reach' }),
			lines('reach-near', 'analysis', 1.5, {
				kind: 'near',
				cap: 'butt',
				paint: { 'line-dasharray': [5, 4] }
			}),
			fill('pier', 'analysis', 'pier'),
			lines('route-case', 'analysis', metres(22), {
				kind: 'route',
				paint: { 'line-color': '#ffffff' }
			}),
			lines('route', 'analysis', metres(12), { kind: 'route' }),
			fill('zone-area', 'analysis', 'zone', { 'fill-opacity': 0.14 }),
			lines('zone', 'zone', 2.9, { paint: { 'line-gradient': zoneTrace(0, accents.primary) } })
		] as LayerSpecification[]
	};
}
