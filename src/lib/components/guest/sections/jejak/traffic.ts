/**
 * Traffic for the Jejak night map: short streaks of headlight white and
 * tail-light red moving along the main roads (OpenStreetMap lines from our
 * API). They are drawn as flat lines on the street, so they read as car
 * lights on the asphalt, not as dots floating in the air. A fixed seed keeps
 * the same traffic on every visit.
 */
import type { JejakRoad } from '#lib/types.js';
import { metres } from './road-path.js';

type LonLat = [number, number];

const KINDS = new Set(['motorway', 'trunk', 'primary', 'secondary']);
/** cars per km of carriageway, by road kind */
const PER_KM: Record<string, number> = { motorway: 30, trunk: 26, primary: 18, secondary: 9 };
const MAX_CARS = 900;
/** length of a car's light streak (m) */
const STREAK = 9;

/** Small deterministic PRNG (mulberry32). */
export function rng(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

interface Line {
	g: LonLat[];
	along: number[];
	length: number;
}

interface Car {
	line: Line;
	s: number;
	/** m/s; negative drives against the line's direction */
	v: number;
	/** metres to the right of the line, in the car's direction */
	side: number;
}

function pointAt(line: Line, s: number): { p: LonLat; dir: [number, number] } {
	const { g, along } = line;
	let lo = 0;
	let hi = g.length - 1;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (along[mid] <= s) lo = mid;
		else hi = mid;
	}
	const t = (s - along[lo]) / Math.max(1e-6, along[hi] - along[lo]);
	const a = g[lo];
	const b = g[hi];
	return {
		p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
		dir: [b[0] - a[0], b[1] - a[1]]
	};
}

export function planTraffic(roads: JejakRoad[], seed = 2026): Car[] {
	const rand = rng(seed);
	const lines = roads
		.filter((r) => KINDS.has(r.k) && !r.link && r.g.length > 1)
		.map((r) => {
			const along = [0];
			for (let i = 1; i < r.g.length; i++) along.push(along[i - 1] + metres(r.g[i - 1], r.g[i]));
			return { road: r, line: { g: r.g, along, length: along[along.length - 1] } };
		})
		.filter(({ line }) => line.length > 30);
	let want = 0;
	for (const { road, line } of lines)
		want += (line.length / 1000) * PER_KM[road.k] * (road.o ? 1 : 2);
	const scale = Math.min(1, MAX_CARS / Math.max(1, want));
	const cars: Car[] = [];
	for (const { road, line } of lines) {
		const dirs = road.o ? [1] : [1, -1];
		for (const dir of dirs) {
			const n = Math.round((line.length / 1000) * PER_KM[road.k] * scale * (0.7 + rand() * 0.6));
			for (let i = 0; i < n; i++) {
				const lane = Math.floor(rand() * 2);
				cars.push({
					line,
					s: rand() * line.length,
					v: dir * (7 + rand() * 9),
					side: road.o ? (lane - 0.5) * 3.2 : 1.8 + lane * 3.2
				});
			}
		}
	}
	return cars.slice(0, MAX_CARS);
}

/** The cars as GeoJSON lines (plain types: no GeoJSON typings in this project). */
export interface TrafficLines {
	type: 'FeatureCollection';
	features: {
		type: 'Feature';
		properties: { head: boolean };
		geometry: { type: 'LineString'; coordinates: LonLat[] };
	}[];
}

export interface Traffic {
	advance(dt: number): void;
	/** the cars as GeoJSON lines, `head: true` for headlights (towards the viewer's line direction) */
	lines(): TrafficLines;
}

export function createTraffic(roads: JejakRoad[]): Traffic {
	const cars = planTraffic(roads);
	return {
		advance(dt) {
			for (const c of cars) {
				const L = c.line.length;
				c.s = (((c.s + c.v * dt) % L) + L) % L;
			}
		},
		lines() {
			return {
				type: 'FeatureCollection',
				features: cars.map((c) => {
					const back = c.s - Math.sign(c.v) * STREAK;
					const a = pointAt(c.line, c.s);
					const b = pointAt(c.line, Math.max(0, Math.min(c.line.length, back)));
					// sideways offset, right of the direction of travel
					const kx = 111320 * Math.cos((a.p[1] * Math.PI) / 180);
					const dx = a.dir[0] * kx * Math.sign(c.v);
					const dy = a.dir[1] * 111320 * Math.sign(c.v);
					const len = Math.hypot(dx, dy) || 1;
					const ox = ((dy / len) * c.side) / kx;
					const oy = ((-dx / len) * c.side) / 111320;
					return {
						type: 'Feature' as const,
						properties: { head: c.v > 0 },
						geometry: {
							type: 'LineString' as const,
							coordinates: [
								[a.p[0] + ox, a.p[1] + oy],
								[b.p[0] + ox, b.p[1] + oy]
							]
						}
					};
				})
			};
		}
	};
}
