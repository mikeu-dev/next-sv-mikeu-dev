/**
 * Turns plan.json into the vertex data the live hero draws: buildings and their
 * cast shadows, ribbons on the ground, the small models (cars, boats, trees,
 * birds) and the paths things move along. Pure functions, no WebGL here.
 * Coordinates are metres: x east, y north, z up, around the camera's target.
 */
import type { Plan, Pt } from './camera.js';

/** [x0, y0, x1, y1, ...] -> points */
export function points(flat: readonly number[]): Pt[] {
	const out: Pt[] = [];
	for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
	return out;
}

/** Small deterministic PRNG (mulberry32): the same city on every visit. */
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

export interface Mesh {
	vertices: Float32Array;
	indices: Uint32Array;
}

/** floats per vertex: position 3, face, wall/roof coords 2, wall/roof size 2, centre 2, box height, building height */
export const BLOCK_STRIDE = 12;
/** faces: 0 south, 1 east, 2 north, 3 west, 4 roof */
export function buildBlocks(plan: Plan): Mesh {
	const v: number[] = [];
	const idx: number[] = [];
	const box = (
		[x0, y0, x1, y1]: number[],
		z0: number,
		z1: number,
		centre: Pt,
		/** the whole building's height; boxes on its roof rise and sink with it */
		total: number
	) => {
		const quad = (face: number, c: [number, number, number][], w: number, h: number) => {
			const at = v.length / BLOCK_STRIDE;
			const uv = [
				[0, 0],
				[w, 0],
				[w, h],
				[0, h]
			];
			c.forEach((p, i) =>
				v.push(...p, face, uv[i][0], uv[i][1], w, h, centre[0], centre[1], z1 - z0, total)
			);
			idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
		};
		const wall = (face: number, a: Pt, b: Pt) =>
			quad(
				face,
				[
					[...a, z0],
					[...b, z0],
					[...b, z1],
					[...a, z1]
				],
				Math.hypot(b[0] - a[0], b[1] - a[1]),
				z1 - z0
			);
		wall(0, [x0, y0], [x1, y0]);
		wall(1, [x1, y0], [x1, y1]);
		wall(2, [x1, y1], [x0, y1]);
		wall(3, [x0, y1], [x0, y0]);
		quad(
			4,
			[
				[x0, y0, z1],
				[x1, y0, z1],
				[x1, y1, z1],
				[x0, y1, z1]
			],
			x1 - x0,
			y1 - y0
		);
	};
	const B = plan.buildings;
	const centreOf = (i: number): Pt => [(B[i] + B[i + 2]) / 2, (B[i + 1] + B[i + 3]) / 2];
	for (let i = 0; i < B.length; i += 5) {
		const [x0, y0, x1, y1, h] = B.slice(i, i + 5);
		const c = centreOf(i);
		box([x0, y0, x1, y1], 0, h, c, h);
		const w = x1 - x0;
		const d = y1 - y0;
		// a set-back crown on the tall towers
		if (h > 200 && w > 30 && d > 30)
			box(
				[x0 + w * 0.18, y0 + d * 0.18, x1 - w * 0.18, y1 - d * 0.18],
				h,
				h + Math.min(46, h * 0.12),
				c,
				h
			);
	}
	const P = plan.plants;
	for (let i = 0; i < P.length; i += 6) {
		const at = P[i] * 5;
		box(P.slice(i + 1, i + 5), B[at + 4], B[at + 4] + P[i + 5], centreOf(at), B[at + 4]);
	}
	return { vertices: new Float32Array(v), indices: new Uint32Array(idx) };
}

/** floats per vertex: position 2, 1 if it is the roof's (thrown along the sun), centre 2, height */
export const SHADOW_STRIDE = 6;
/** Each building's shadow: its footprint, the roof's shadow, and what joins them. */
export function buildShadows(plan: Plan): Mesh {
	const v: number[] = [];
	const idx: number[] = [];
	const B = plan.buildings;
	for (let i = 0; i < B.length; i += 5) {
		const [x0, y0, x1, y1, h] = B.slice(i, i + 5);
		const at = v.length / SHADOW_STRIDE;
		for (const roof of [0, 1])
			for (const [x, y] of [
				[x0, y0],
				[x1, y0],
				[x1, y1],
				[x0, y1]
			])
				v.push(x, y, roof, (x0 + x1) / 2, (y0 + y1) / 2, h);
		const quad = (a: number, b: number, c: number, d: number) =>
			idx.push(at + a, at + b, at + c, at + a, at + c, at + d);
		quad(0, 1, 2, 3);
		quad(4, 5, 6, 7);
		for (let k = 0; k < 4; k++) quad(k, (k + 1) % 4, 4 + ((k + 1) % 4), 4 + k);
	}
	return { vertices: new Float32Array(v), indices: new Uint32Array(idx) };
}

/** floats per vertex: position 2, offset direction 2, distance along, side (-1 or 1) */
export const RIBBON_STRIDE = 6;
/** A line on the ground as a triangle strip; its width is set when it is drawn. */
export function buildRibbon(pts: Pt[]): Float32Array {
	const v: number[] = [];
	let along = 0;
	pts.forEach((p, i) => {
		const a = pts[Math.max(0, i - 1)];
		const b = pts[Math.min(pts.length - 1, i + 1)];
		if (i) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
		const unit = (from: Pt, to: Pt): Pt => {
			const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
			return [(to[0] - from[0]) / l, (to[1] - from[1]) / l];
		};
		const inn = i ? unit(a, p) : unit(p, b);
		const out = i < pts.length - 1 ? unit(p, b) : inn;
		// mitre: longer at the corner so both sides keep their width
		let nx = -(inn[1] + out[1]);
		let ny = inn[0] + out[0];
		const l = Math.hypot(nx, ny) || 1;
		nx /= l;
		ny /= l;
		const k = 1 / Math.max(0.5, nx * -inn[1] + ny * inn[0]);
		for (const side of [1, -1]) v.push(p[0], p[1], nx * k * side, ny * k * side, along, side);
	});
	return new Float32Array(v);
}

/** The line moved sideways (metres, positive to its left). */
export function offsetLine(pts: Pt[], by: number): Pt[] {
	return pts.map((p, i) => {
		const a = pts[Math.max(0, i - 1)];
		const b = pts[Math.min(pts.length - 1, i + 1)];
		const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
		return [p[0] - ((b[1] - a[1]) / l) * by, p[1] + ((b[0] - a[0]) / l) * by];
	});
}

/** A path to travel along at a steady speed. */
export class Track {
	readonly along: number[] = [0];
	readonly length: number;
	constructor(readonly pts: Pt[]) {
		for (let i = 1; i < pts.length; i++)
			this.along.push(
				this.along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
			);
		this.length = this.along[pts.length - 1];
	}
	/** Position and unit direction `s` metres from the start. */
	at(s: number): { p: Pt; d: Pt } {
		const { along, pts } = this;
		let lo = 0;
		let hi = pts.length - 1;
		while (hi - lo > 1) {
			const mid = (lo + hi) >> 1;
			if (along[mid] <= s) lo = mid;
			else hi = mid;
		}
		const len = Math.max(1e-6, along[hi] - along[lo]);
		const t = Math.min(1, Math.max(0, (s - along[lo]) / len));
		const [a, b] = [pts[lo], pts[hi]];
		return {
			p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
			d: [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
		};
	}
}

export interface Mover {
	track: Track;
	/** metres from the start at time 0 */
	s: number;
	/** m/s; negative goes back along the track */
	v: number;
	/** metres to the left of the direction of travel */
	side: number;
	colour: number;
	scale: number;
}

function inside([x, y]: Pt, ring: Pt[]): boolean {
	let odd = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [a, b] = [ring[i], ring[j]];
		if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
			odd = !odd;
	}
	return odd;
}

/** The stretches of a straight street a car can use: the river, the pond and the parks cut it. */
export function drivable(plan: Plan, a: Pt, b: Pt, step = 14): Pt[][] {
	const river = points(plan.river);
	const areas = [plan.pond, ...plan.parks].map(points);
	const wet = (p: Pt) =>
		river.some((r) => Math.hypot(r[0] - p[0], r[1] - p[1]) < 34) || areas.some((r) => inside(p, r));
	const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
	const n = Math.max(1, Math.round(length / step));
	const at = (i: number): Pt => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
	const out: Pt[][] = [];
	let from = -1;
	for (let i = 0; i <= n + 1; i++) {
		const ok = i <= n && !wet(at(i));
		if (ok && from < 0) from = i;
		if (!ok && from >= 0) {
			if (i - 1 > from) out.push([at(from), at(i - 1)]);
			from = -1;
		}
	}
	return out;
}

const CAR_COLOURS = [
	0xffffff, 0xffffff, 0xf4f1ea, 0xe0662b, 0x2b4c80, 0xf2c14e, 0x9aa3ad, 0xc7453b
];
/** cars further from the target than this are too small to see */
const CAR_RANGE = 1100;
const MAX_CARS = 240;

/** Traffic: both directions of every long enough street, keeping left as in Indonesia. */
export function planCars(plan: Plan, seed = 2412): Mover[] {
	const rand = rng(seed);
	const roads: { pts: Pt[]; every: number; side: number }[] = plan.streets
		// nothing beyond CAR_RANGE is worth cutting up
		.map(([v, c, lo, hi]) => [v, c, Math.max(lo, -CAR_RANGE), Math.min(hi, CAR_RANGE)])
		.filter(([, c, lo, hi]) => hi - lo > 180 && Math.abs(c) < CAR_RANGE)
		.flatMap(([v, c, lo, hi]) =>
			v ? drivable(plan, [c, lo], [c, hi]) : drivable(plan, [lo, c], [hi, c])
		)
		.map((pts) => ({ pts, every: 260, side: 2 }));
	for (const h of plan.highways) roads.push({ pts: points(h), every: 90, side: 2.8 });
	const cars: Mover[] = [];
	for (const { pts, every, side } of roads) {
		const track = new Track(pts);
		if (track.length < 180) continue;
		for (const dir of [1, -1]) {
			const n = Math.floor(track.length / every + rand());
			for (let i = 0; i < n; i++)
				cars.push({
					track,
					s: rand() * track.length,
					v: dir * (16 + rand() * 14),
					side,
					colour: CAR_COLOURS[Math.floor(rand() * CAR_COLOURS.length)],
					scale: 0.9 + rand() * 0.2
				});
		}
	}
	const near = cars.filter((c) => {
		const { p } = c.track.at(c.s);
		return Math.hypot(p[0], p[1]) < CAR_RANGE;
	});
	// thin out evenly rather than dropping whole streets
	const keep = Math.max(1, near.length / MAX_CARS);
	return near.filter((_, i) => Math.floor(i / keep) !== Math.floor((i - 1) / keep));
}

/** They keep to the far side of the channel from the pier. */
export function planBoats(plan: Plan): Mover[] {
	const track = new Track(points(plan.river));
	const L = track.length;
	return [
		{ track, s: L * 0.42, v: 15, side: -13, colour: 0xffffff, scale: 1 },
		{ track, s: L * 0.6, v: -12, side: -2, colour: 0xe9c46f, scale: 1.1 },
		{ track, s: L * 0.2, v: 10, side: -13, colour: 0xc7453b, scale: 0.9 }
	];
}

/** floats per vertex: position 3, normal 3, colour 4 (alpha), share of the instance colour, wing flap */
export const MODEL_STRIDE = 12;
type RGBA = [number, number, number, number];

class ModelBuilder {
	private v: number[] = [];
	private tri(
		a: number[],
		b: number[],
		c: number[],
		n: number[],
		col: RGBA,
		own: number,
		flap = [0, 0, 0]
	) {
		[a, b, c].forEach((p, i) => this.v.push(...p, ...n, ...col, own, flap[i]));
	}
	/** A prism standing on z0; the outline runs counter-clockwise. */
	prism(outline: Pt[], z0: number, z1: number, col: RGBA, own = 0) {
		const n = outline.length;
		outline.forEach((a, i) => {
			const b = outline[(i + 1) % n];
			const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
			const nm = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l, 0];
			this.tri([...a, z0], [...b, z0], [...b, z1], nm, col, own);
			this.tri([...a, z0], [...b, z1], [...a, z1], nm, col, own);
		});
		this.flat(outline, z1, col, own);
		return this;
	}
	/** A flat convex polygon facing up. */
	flat(outline: Pt[], z: number, col: RGBA, own = 0) {
		for (let i = 1; i + 1 < outline.length; i++)
			this.tri([...outline[0], z], [...outline[i], z], [...outline[i + 1], z], [0, 0, 1], col, own);
		return this;
	}
	/** A faceted round crown: rings of an ellipsoid, lit per facet. */
	crown(r: number, h: number, z: number, col: RGBA, own: number) {
		const R = 7;
		const ring = (k: number): number[][] =>
			Array.from({ length: R }, (_, i) => {
				const a = ((i + (k % 2) / 2) / R) * Math.PI * 2;
				const t = (k / 3) * (Math.PI / 2) * 1.15 - 0.25;
				return [Math.cos(a) * r * Math.cos(t), Math.sin(a) * r * Math.cos(t), z + h * Math.sin(t)];
			});
		const face = (a: number[], b: number[], c: number[]) => {
			const u = b.map((x, i) => x - a[i]);
			const w = c.map((x, i) => x - a[i]);
			const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
			const l = Math.hypot(...n) || 1;
			this.tri(
				a,
				b,
				c,
				n.map((x) => x / l),
				col,
				own
			);
		};
		for (let k = 0; k < 3; k++) {
			const lo = ring(k);
			const hi = k < 2 ? ring(k + 1) : Array.from({ length: R }, () => [0, 0, z + h]);
			for (let i = 0; i < R; i++) {
				const j = (i + 1) % R;
				face(lo[i], lo[j], hi[i]);
				if (k < 2) face(lo[j], hi[j], hi[i]);
			}
		}
		return this;
	}
	wing(side: 1 | -1) {
		const c: RGBA = [0.25, 0.25, 0.28, 1];
		const y = (d: number) => d * side;
		this.tri([1.4, 0, 0], [-1, 0, 0], [0.4, y(3), 0], [0, 0, 1], c, 0, [0, 0, 0.5]);
		this.tri([1.1, y(2.2), 0], [-0.4, y(2.2), 0], [-1.2, y(6), 0], [0, 0, 1], c, 0, [0.3, 0.3, 1]);
		return this;
	}
	done() {
		return new Float32Array(this.v);
	}
}

const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
	[x0, y0],
	[x1, y0],
	[x1, y1],
	[x0, y1]
];
const disc = (cx: number, cy: number, r: number, n = 10): Pt[] =>
	Array.from({ length: n }, (_, i) => {
		const a = (i / n) * Math.PI * 2;
		return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
	});

/** The models, nose along +x. Sizes are a little over life so they read from 760 m up. */
export function buildModels() {
	const SHADOW: RGBA = [0.27, 0.24, 0.2, 0.28];
	return {
		car: new ModelBuilder()
			.flat(rect(-6.9, -3.6, 6.7, 3.1), 0.2, SHADOW)
			.prism(rect(-6.2, -2.9, 6.2, 2.9), 0.6, 2.9, [1, 1, 1, 1], 1)
			.prism(rect(-3.6, -2.4, 2.2, 2.4), 2.9, 4.6, [0.28, 0.32, 0.37, 1])
			.flat(rect(-2.9, -2, 1.2, 2), 4.75, [1, 1, 1, 1], 1)
			.done(),
		boat: new ModelBuilder()
			.flat(
				[
					[-16, 0],
					[-70, -17],
					[-62, -10]
				],
				0.2,
				[1, 1, 1, 0.6]
			)
			.flat(
				[
					[-16, 0],
					[-62, 10],
					[-70, 17]
				],
				0.2,
				[1, 1, 1, 0.6]
			)
			.prism(
				[
					[-19, -6.5],
					[9, -6.5],
					[17, -3.6],
					[22, 0],
					[17, 3.6],
					[9, 6.5],
					[-19, 6.5]
				],
				0.4,
				4.2,
				[1, 1, 1, 1],
				1
			)
			.prism(rect(-12, -4, 2, 4), 4.2, 9, [0.97, 0.96, 0.95, 1])
			.prism(rect(-9, -2.8, -2, 2.8), 9, 11.5, [0.36, 0.4, 0.44, 1])
			.done(),
		/** crown of radius 1; the instance's scale is the tree's radius */
		tree: new ModelBuilder()
			.flat(disc(0.75, 0, 1.02), 0.02, [0.27, 0.32, 0.22, 0.26])
			.crown(1, 1.1, 0.6, [1, 1, 1, 1], 1)
			.done(),
		bird: new ModelBuilder().wing(1).wing(-1).done()
	};
}
