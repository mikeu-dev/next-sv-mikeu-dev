/**
 * Where the 3D street life of the Jejak map goes: roadside trees and street
 * lamps along the main roads of Setiabudi. Pure planning, in metres east and
 * north of the map's centre, so it can be tested without a browser; the
 * three.js layer (city3d-layer.ts) turns it into instanced 3D models.
 * Procedural but fixed: the same seed gives the same street on every visit.
 */
import type { JejakBuilding, JejakFeatures, JejakRoad } from '#lib/types.js';
import { rng } from './traffic.js';

type LonLat = [number, number];
export type Vec2 = [number, number];

export interface Tree {
	x: number;
	y: number;
	/** height in metres */
	h: number;
	/** canopy radius in metres */
	r: number;
	/** rotation about the vertical axis */
	rot: number;
	/** 0..1, picks a shade of green */
	tint: number;
}

export interface Lamp {
	x: number;
	y: number;
	/** direction the arm points (towards the road), radians from east */
	face: number;
}

/** half the paved width of one carriageway line, by kind (m) */
const HALF_WIDTH: Record<string, number> = {
	motorway: 11,
	trunk: 10,
	primary: 8,
	secondary: 6,
	tertiary: 4.5
};
const TREE_KINDS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const LAMP_KINDS = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const TREE_STEP = 16;
const LAMP_STEP = 38;
const MAX_TREES = 6000;
const MAX_LAMPS = 1600;

/** Local metre frame around a centre (good to a few cm over a few km). */
export function frame(centre: LonLat) {
	const kx = 111320 * Math.cos((centre[1] * Math.PI) / 180);
	const ky = 110574;
	return {
		toLocal: ([lon, lat]: LonLat): Vec2 => [(lon - centre[0]) * kx, (lat - centre[1]) * ky]
	};
}

/** Grid of points for quick "anything within d metres?" checks. */
class PointGrid {
	private cells = new Map<string, Vec2[]>();
	constructor(private cell = 12) {}
	private key(x: number, y: number) {
		return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;
	}
	add(p: Vec2) {
		const k = this.key(p[0], p[1]);
		const list = this.cells.get(k);
		if (list) list.push(p);
		else this.cells.set(k, [p]);
	}
	near(x: number, y: number, d: number): boolean {
		const r = Math.ceil(d / this.cell);
		const cx = Math.floor(x / this.cell);
		const cy = Math.floor(y / this.cell);
		for (let i = -r; i <= r; i++)
			for (let j = -r; j <= r; j++) {
				const list = this.cells.get(`${cx + i},${cy + j}`);
				if (!list) continue;
				for (const p of list) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < d * d) return true;
			}
		return false;
	}
}

/** Footprints of the towers, for "is this point inside a building?" */
function footprintTest(buildings: JejakBuilding[], toLocal: (p: LonLat) => Vec2) {
	const cell = 60;
	const cells = new Map<string, { ring: Vec2[]; box: [number, number, number, number] }[]>();
	for (const b of buildings) {
		const ring = b.g.map(toLocal);
		let x0 = Infinity,
			y0 = Infinity,
			x1 = -Infinity,
			y1 = -Infinity;
		for (const [x, y] of ring) {
			x0 = Math.min(x0, x);
			y0 = Math.min(y0, y);
			x1 = Math.max(x1, x);
			y1 = Math.max(y1, y);
		}
		const entry = { ring, box: [x0, y0, x1, y1] as [number, number, number, number] };
		for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
			for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
				const k = `${i},${j}`;
				const list = cells.get(k);
				if (list) list.push(entry);
				else cells.set(k, [entry]);
			}
	}
	return (x: number, y: number, pad = 3): boolean => {
		const list = cells.get(`${Math.floor(x / cell)},${Math.floor(y / cell)}`);
		if (!list) return false;
		for (const { ring, box } of list) {
			if (x < box[0] - pad || x > box[2] + pad || y < box[1] - pad || y > box[3] + pad) continue;
			let inside = false;
			for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
				const [xi, yi] = ring[i];
				const [xj, yj] = ring[j];
				if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
			}
			if (inside) return true;
		}
		return false;
	};
}

/** Walks a polyline in steps of `step` metres, giving each point and the unit direction there. */
function* walk(line: Vec2[], step: number, start = 0) {
	let carry = start;
	for (let i = 1; i < line.length; i++) {
		const [ax, ay] = line[i - 1];
		const [bx, by] = line[i];
		const len = Math.hypot(bx - ax, by - ay);
		if (len < 1e-6) continue;
		const ux = (bx - ax) / len;
		const uy = (by - ay) / len;
		let d = carry;
		while (d <= len) {
			yield { x: ax + ux * d, y: ay + uy * d, ux, uy };
			d += step;
		}
		carry = d - len;
	}
}

/** A railway as one continuous line, with the height of the track at each point. */
export interface Track {
	kind: 'light_rail' | 'rail';
	/** points in metres, z = height of the rails */
	pts: [number, number, number][];
	/** distance along the track at each point */
	along: number[];
	length: number;
}

/** A red aviation light on the roof of a tall tower. */
export interface RoofLight {
	x: number;
	y: number;
	z: number;
	/** 0..1, so the towers don't blink in step */
	phase: number;
}

export interface Ecosystem {
	trees: Tree[];
	lamps: Lamp[];
	tracks: Track[];
	roofLights: RoofLight[];
}

/** height of an elevated track (LRT Jabodebek runs on a viaduct) */
export const VIADUCT_HEIGHT = 14;

/** Joins railway ways that meet end to end into long tracks. */
export function joinTracks(features: JejakFeatures, toLocal: (p: LonLat) => Vec2): Track[] {
	type Way = { kind: 'light_rail' | 'rail'; g: LonLat[]; el: boolean; used: boolean };
	const ways: Way[] = features.rails.map((r) => ({ kind: r.k, g: r.g, el: r.el, used: false }));
	const key = (p: LonLat) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
	const ends = new Map<string, Way[]>();
	for (const w of ways)
		for (const p of [w.g[0], w.g[w.g.length - 1]]) {
			const k = key(p);
			const list = ends.get(k);
			if (list) list.push(w);
			else ends.set(k, [w]);
		}
	const next = (at: LonLat, kind: Way['kind']) =>
		(ends.get(key(at)) ?? []).find((w) => !w.used && w.kind === kind);
	const tracks: Track[] = [];
	for (const start of ways) {
		if (start.used) continue;
		start.used = true;
		// points with their elevation flag
		let line: { p: LonLat; el: boolean }[] = start.g.map((p) => ({ p, el: start.el }));
		const grow = (forward: boolean) => {
			for (;;) {
				const tip = forward ? line[line.length - 1].p : line[0].p;
				const w = next(tip, start.kind);
				if (!w) return;
				w.used = true;
				let g = w.g;
				const tipKey = key(tip);
				if (forward ? key(g[0]) !== tipKey : key(g[g.length - 1]) !== tipKey) g = [...g].reverse();
				const add = g.map((p) => ({ p, el: w.el }));
				line = forward ? [...line, ...add.slice(1)] : [...add.slice(0, -1), ...line];
			}
		};
		grow(true);
		grow(false);
		const pts = line.map(({ p, el }) => {
			const [x, y] = toLocal(p);
			return [x, y, el ? VIADUCT_HEIGHT : 0] as [number, number, number];
		});
		const along = [0];
		for (let i = 1; i < pts.length; i++)
			along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
		const length = along[along.length - 1];
		if (length > 150) tracks.push({ kind: start.kind, pts, along, length });
	}
	return tracks;
}

/** Point and heading on a track `s` metres from its start. */
export function trackAt(t: Track, s: number) {
	const { pts, along } = t;
	s = Math.max(0, Math.min(t.length, s));
	let lo = 0;
	let hi = pts.length - 1;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (along[mid] <= s) lo = mid;
		else hi = mid;
	}
	const k = (s - along[lo]) / Math.max(1e-6, along[hi] - along[lo]);
	const a = pts[lo];
	const b = pts[hi];
	return {
		x: a[0] + (b[0] - a[0]) * k,
		y: a[1] + (b[1] - a[1]) * k,
		z: a[2] + (b[2] - a[2]) * k,
		heading: Math.atan2(b[1] - a[1], b[0] - a[0])
	};
}

function pointInRing(x: number, y: number, ring: Vec2[]) {
	let inside = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i];
		const [xj, yj] = ring[j];
		if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
	}
	return inside;
}

export function planEcosystem(
	roads: JejakRoad[],
	buildings: JejakBuilding[],
	centre: LonLat,
	features: JejakFeatures = { parks: [], rails: [] },
	seed = 2026
): Ecosystem {
	const rand = rng(seed);
	const { toLocal } = frame(centre);
	const lines = roads
		.filter((r) => TREE_KINDS.has(r.k) && r.g.length > 1)
		.map((r) => ({ road: r, pts: r.g.map(toLocal) }));

	// the paved area of every road, so nothing stands on a carriageway
	const paved = new PointGrid(10);
	const pavedHalf = new Map<Vec2, number>();
	for (const { road, pts } of lines) {
		const half = road.link ? 4 : HALF_WIDTH[road.k];
		for (const p of walk(pts, 4)) {
			const v: Vec2 = [p.x, p.y];
			paved.add(v);
			pavedHalf.set(v, half);
		}
	}
	const onRoad = (x: number, y: number) => paved.near(x, y, 7);
	const inBuilding = footprintTest(buildings, toLocal);

	const treeGrid = new PointGrid(12);
	const trees: Tree[] = [];
	const lampGrid = new PointGrid(20);
	const lamps: Lamp[] = [];

	for (const { road, pts } of lines) {
		if (road.link) continue;
		const half = HALF_WIDTH[road.k];
		// trees on both sides (a divided road gets them in its median too)
		for (const side of [-1, 1]) {
			for (const p of walk(pts, TREE_STEP, rand() * TREE_STEP)) {
				if (trees.length >= MAX_TREES) break;
				if (rand() < 0.18) continue; // gaps, as on a real street
				const off = half + 3 + rand() * 2.5;
				const x = p.x - p.uy * off * side + (rand() - 0.5) * 3;
				const y = p.y + p.ux * off * side + (rand() - 0.5) * 3;
				if (onRoad(x, y) || inBuilding(x, y) || treeGrid.near(x, y, 9)) continue;
				treeGrid.add([x, y]);
				const h = 7 + rand() * 6;
				trees.push({
					x,
					y,
					h,
					r: h * (0.32 + rand() * 0.12),
					rot: rand() * Math.PI * 2,
					tint: rand()
				});
			}
			// lamps on the left of each line (Indonesia drives on the left)
			if (!LAMP_KINDS.has(road.k) || side !== 1) continue;
			for (const p of walk(pts, LAMP_STEP, rand() * LAMP_STEP)) {
				if (lamps.length >= MAX_LAMPS) break;
				const off = half + 1.2;
				const x = p.x - p.uy * off;
				const y = p.y + p.ux * off;
				if (inBuilding(x, y, 1) || lampGrid.near(x, y, 20)) continue;
				lampGrid.add([x, y]);
				// the arm reaches back over the road
				lamps.push({ x, y, face: Math.atan2(-p.ux, p.uy) });
			}
		}
	}
	// Parks, gardens and cemeteries: trees scattered through them
	const railGrid = new PointGrid(12);
	const tracks = joinTracks(features, toLocal);
	for (const t of tracks)
		for (const p of walk(
			t.pts.map((q) => [q[0], q[1]] as Vec2),
			6
		))
			railGrid.add([p.x, p.y]);
	for (const park of features.parks) {
		const ring = park.map(toLocal);
		let x0 = Infinity,
			y0 = Infinity,
			x1 = -Infinity,
			y1 = -Infinity;
		for (const [x, y] of ring) {
			x0 = Math.min(x0, x);
			y0 = Math.min(y0, y);
			x1 = Math.max(x1, x);
			y1 = Math.max(y1, y);
		}
		const area = (x1 - x0) * (y1 - y0);
		if (area < 150) continue;
		const tries = Math.min(400, Math.round(area / 90));
		for (let i = 0; i < tries && trees.length < MAX_TREES + 3000; i++) {
			const x = x0 + rand() * (x1 - x0);
			const y = y0 + rand() * (y1 - y0);
			if (!pointInRing(x, y, ring)) continue;
			if (onRoad(x, y) || inBuilding(x, y) || railGrid.near(x, y, 6) || treeGrid.near(x, y, 6))
				continue;
			treeGrid.add([x, y]);
			const h = 6 + rand() * 9;
			trees.push({
				x,
				y,
				h,
				r: h * (0.3 + rand() * 0.16),
				rot: rand() * Math.PI * 2,
				tint: rand()
			});
		}
	}

	// Red aviation lights on the roofs of the towers of 100 m and up
	const roofLights: RoofLight[] = [];
	for (const b of buildings) {
		if (b.h < 100) continue;
		const ring = b.g.map(toLocal);
		let cx = 0;
		let cy = 0;
		for (const [x, y] of ring.slice(0, -1)) {
			cx += x;
			cy += y;
		}
		const n = Math.max(1, ring.length - 1);
		roofLights.push({ x: cx / n, y: cy / n, z: b.h + 2.5, phase: rand() });
	}

	return { trees, lamps, tracks, roofLights };
}
