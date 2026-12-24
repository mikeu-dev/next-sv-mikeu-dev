/**
 * Turns the flythrough's waypoints into a path that follows the real streets:
 * the shortest way along the main OSM roads from each waypoint to the next.
 * A straight or splined line between waypoints cuts across the curves of
 * Sudirman and Semanggi, and with the towers drawn that means flying through
 * buildings.
 */
import type { JejakRoad, JejakRoadKind } from '#lib/types.js';

type LonLat = [number, number];

const KINDS: ReadonlySet<JejakRoadKind> = new Set(['motorway', 'trunk', 'primary', 'secondary']);

/** metres between two points (equirectangular, fine at city scale) */
export function metres(a: LonLat, b: LonLat): number {
	const kx = 111320 * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
	return Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * 111320);
}

const key = (p: LonLat) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;

interface Graph {
	pts: LonLat[];
	adj: { to: number; w: number }[][];
}

export function buildGraph(roads: JejakRoad[]): Graph {
	const index = new Map<string, number>();
	const pts: LonLat[] = [];
	const adj: { to: number; w: number }[][] = [];
	const node = (p: LonLat) => {
		const k = key(p);
		let i = index.get(k);
		if (i === undefined) {
			i = pts.length;
			index.set(k, i);
			pts.push(p);
			adj.push([]);
		}
		return i;
	};
	for (const road of roads) {
		if (!KINDS.has(road.k)) continue;
		// slip roads are fine to drive, but a little dearer than the main road
		const cost = road.link ? 1.6 : 1;
		for (let i = 1; i < road.g.length; i++) {
			const a = node(road.g[i - 1]);
			const b = node(road.g[i]);
			const w = metres(road.g[i - 1], road.g[i]) * cost;
			// a camera may fly against a one-way street
			adj[a].push({ to: b, w });
			adj[b].push({ to: a, w });
		}
	}
	return { pts, adj };
}

function nearest(g: Graph, p: LonLat, max: number): number | null {
	let best: number | null = null;
	let bestD = max;
	for (let i = 0; i < g.pts.length; i++) {
		const d = metres(p, g.pts[i]);
		if (d < bestD) {
			bestD = d;
			best = i;
		}
	}
	return best;
}

function shortest(g: Graph, from: number, to: number): number[] | null {
	const dist = new Float64Array(g.pts.length).fill(Infinity);
	const prev = new Int32Array(g.pts.length).fill(-1);
	dist[from] = 0;
	// binary heap of [distance, node]
	const heap: [number, number][] = [[0, from]];
	const push = (item: [number, number]) => {
		heap.push(item);
		let i = heap.length - 1;
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (heap[p][0] <= heap[i][0]) break;
			[heap[p], heap[i]] = [heap[i], heap[p]];
			i = p;
		}
	};
	const pop = () => {
		const top = heap[0];
		const last = heap.pop()!;
		if (heap.length) {
			heap[0] = last;
			let i = 0;
			for (;;) {
				const l = 2 * i + 1;
				const r = l + 1;
				let m = i;
				if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
				if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
				if (m === i) break;
				[heap[m], heap[i]] = [heap[i], heap[m]];
				i = m;
			}
		}
		return top;
	};
	while (heap.length) {
		const [d, u] = pop();
		if (u === to) break;
		if (d > dist[u]) continue;
		for (const { to: v, w } of g.adj[u]) {
			const nd = d + w;
			if (nd < dist[v]) {
				dist[v] = nd;
				prev[v] = u;
				push([nd, v]);
			}
		}
	}
	if (!Number.isFinite(dist[to])) return null;
	const path: number[] = [];
	for (let u = to; u !== -1; u = prev[u]) path.push(u);
	return path.reverse();
}

/**
 * The street path through `waypoints`, with the index in the path where each
 * waypoint falls. Null when a waypoint is not near a main road or two of them
 * are not connected.
 */
export function pathAlongRoads(
	waypoints: LonLat[],
	roads: JejakRoad[],
	maxSnap = 150
): { path: LonLat[]; at: number[] } | null {
	const g = buildGraph(roads);
	if (!g.pts.length) return null;
	const nodes = waypoints.map((p) => nearest(g, p, maxSnap));
	if (nodes.some((n) => n === null)) return null;
	const path: LonLat[] = [];
	const at: number[] = [0];
	for (let i = 1; i < nodes.length; i++) {
		const leg = shortest(g, nodes[i - 1]!, nodes[i]!);
		if (!leg) return null;
		for (let k = path.length ? 1 : 0; k < leg.length; k++) path.push(g.pts[leg[k]]);
		at.push(path.length - 1);
	}
	return { path, at };
}

/**
 * Cuts out short back-and-forths: where the path comes back within `tol`
 * metres of a point it passed up to `window` metres earlier (a waypoint that
 * sat on a slip road, a U-turn at a junction), it continues from there.
 */
export function removeLoops(path: LonLat[], tol = 30, window = 800): LonLat[] {
	const out: LonLat[] = [];
	for (const p of path) {
		let cut = -1;
		let acc = 0;
		for (let j = out.length - 1; j >= 0; j--) {
			if (j < out.length - 1) acc += metres(out[j], out[j + 1]);
			if (acc > window) break;
			if (acc > 60 && metres(out[j], p) < tol) cut = j;
		}
		if (cut >= 0) out.length = cut;
		out.push(p);
	}
	return out;
}

/** `count` points evenly spaced along `line`, with the fraction of the way through each waypoint index. */
export function resample(line: LonLat[], count: number): LonLat[] {
	const along = [0];
	for (let i = 1; i < line.length; i++) along.push(along[i - 1] + metres(line[i - 1], line[i]));
	const total = along[along.length - 1];
	const out: LonLat[] = [];
	let j = 1;
	for (let k = 0; k < count; k++) {
		const d = (k / (count - 1)) * total;
		while (j < line.length - 1 && along[j] < d) j++;
		const seg = along[j] - along[j - 1] || 1;
		const t = Math.max(0, Math.min(1, (d - along[j - 1]) / seg));
		out.push([
			line[j - 1][0] + (line[j][0] - line[j - 1][0]) * t,
			line[j - 1][1] + (line[j][1] - line[j - 1][1]) * t
		]);
	}
	return out;
}
