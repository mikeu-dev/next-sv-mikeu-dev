/**
 * Procedural street life for the Jejak night map: traffic (white headlights
 * one way, red tail lights the other) driving along the real roads, and warm
 * street lights along both sides. Everything is generated from the OSM road
 * lines with a fixed seed, so every visit sees the same city, and is drawn as
 * cheap points that vanish beyond VIEW_DISTANCE (only the streets near the
 * camera cost anything to draw).
 */
import type { JejakRoad, JejakRoadKind } from '#lib/types.js';
import type { CesiumNS } from './cesium-loader.js';

/** points further than this from the camera are not drawn (m) */
const VIEW_DISTANCE = 1600;
/** cars per km of road (per carriageway), by road kind */
const CARS_PER_KM: Record<JejakRoadKind, number> = {
	motorway: 46,
	trunk: 40,
	primary: 30,
	secondary: 18,
	tertiary: 9
};
/** street lights: spacing (m) and height (m) */
const LAMP_SPACING = 34;
const LAMP_HEIGHT = 9;
/** caps for the whole area; densities are scaled down evenly to fit */
const MAX_CARS = 3000;
const MAX_LAMPS = 3500;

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

/** Metres between two [lon, lat] points (equirectangular; fine at city scale). */
export function metres(a: [number, number], b: [number, number]) {
	const k = 111320;
	const dx = (b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
	const dy = (b[1] - a[1]) * k;
	return Math.hypot(dx, dy);
}

/** Length of a road line, metres. */
export const roadLength = (g: [number, number][]) => {
	let L = 0;
	for (let i = 1; i < g.length; i++) L += metres(g[i - 1], g[i]);
	return L;
};

/**
 * Plans the traffic and the street lights of a set of roads, as plain numbers
 * (no Cesium), so the plan can be tested: each car is a road, a start
 * distance, a speed (m/s, negative = against the line's direction) and a
 * sideways offset (m, right of travel); each lamp is a point and a side.
 */
export function planEcosystem(roads: JejakRoad[], seed = 2026) {
	const rand = rng(seed);
	const lengths = roads.map((r) => roadLength(r.g));
	const lanesOf = (road: JejakRoad) => road.l ?? (road.k === 'tertiary' ? 2 : road.o ? 3 : 4);
	const lit = (road: JejakRoad) => !road.link && road.k !== 'tertiary';
	// Scale evenly so the whole area fits the caps (no corner left empty)
	let wantCars = 0;
	let litLength = 0;
	roads.forEach((road, i) => {
		wantCars +=
			(lengths[i] / 1000) * CARS_PER_KM[road.k] * (road.link ? 0.5 : 1) * (road.o ? 1 : 2);
		if (lit(road)) litLength += lengths[i] * (road.o ? 1 : 2);
	});
	const carFactor = Math.min(1, MAX_CARS / Math.max(1, wantCars));
	const spacing = Math.max(LAMP_SPACING, litLength / MAX_LAMPS);

	const cars: { road: number; s: number; v: number; side: number }[] = [];
	const lamps: { road: number; s: number; side: number }[] = [];
	roads.forEach((road, ri) => {
		const L = lengths[ri];
		if (L < 20) return;
		const lanes = lanesOf(road);
		const density = CARS_PER_KM[road.k] * (road.link ? 0.5 : 1) * carFactor;
		const directions = road.o ? [1] : [1, -1];
		for (const dir of directions) {
			const n = Math.round((L / 1000) * density * (0.7 + rand() * 0.6));
			const laneCount = road.o ? lanes : Math.max(1, Math.floor(lanes / 2));
			for (let i = 0; i < n; i++) {
				const lane = Math.floor(rand() * laneCount);
				// Divided roads (one-way lines in OSM): lanes sit either side of the line.
				const side = road.o ? (lane - (laneCount - 1) / 2) * 3.2 : 1.8 + lane * 3.2;
				cars.push({ road: ri, s: rand() * L, v: dir * (8 + rand() * 9), side });
			}
		}
		if (lit(road)) {
			const edge = road.o ? (lanes / 2) * 3.2 + 1.5 : (lanes / 2) * 3.2 + 2;
			for (let s = rand() * spacing; s < L; s += spacing) {
				lamps.push({ road: ri, s, side: edge });
				if (!road.o) lamps.push({ road: ri, s: s + spacing / 2, side: -edge });
			}
		}
	});
	return { cars: cars.slice(0, MAX_CARS), lamps: lamps.slice(0, MAX_LAMPS) };
}

/** A road line in world coordinates, with distance along it and the "right" of each segment. */
interface WorldRoad {
	pts: CesiumNS[];
	along: number[];
	right: CesiumNS[];
	length: number;
}

export interface Ecosystem {
	/** move the traffic on by `dt` seconds */
	update(dt: number): void;
	destroy(): void;
}

/**
 * Adds the planned street life to the scene, at `height` metres (ellipsoid)
 * for the road surface. `still` (reduced motion) keeps the cars parked.
 */
export function createEcosystem(
	C: CesiumNS,
	scene: CesiumNS,
	roads: JejakRoad[],
	height: number,
	still = false
): Ecosystem {
	const world: WorldRoad[] = roads.map((road) => {
		const pts = road.g.map(([lon, lat]) => C.Cartesian3.fromDegrees(lon, lat, height));
		const along = [0];
		const right: CesiumNS[] = [];
		for (let i = 1; i < pts.length; i++) {
			along.push(along[i - 1] + C.Cartesian3.distance(pts[i - 1], pts[i]));
			const dir = C.Cartesian3.normalize(
				C.Cartesian3.subtract(pts[i], pts[i - 1], new C.Cartesian3()),
				new C.Cartesian3()
			);
			const up = C.Ellipsoid.WGS84.geodeticSurfaceNormal(pts[i - 1], new C.Cartesian3());
			right.push(
				C.Cartesian3.normalize(C.Cartesian3.cross(dir, up, new C.Cartesian3()), new C.Cartesian3())
			);
		}
		return { pts, along, right, length: along[along.length - 1] };
	});

	/** world position `s` metres along road `r`, `side` metres to the right, `up` metres up */
	const scratch = new C.Cartesian3();
	const upScratch = new C.Cartesian3();
	function place(r: WorldRoad, s: number, side: number, up: number, out: CesiumNS) {
		let lo = 0;
		let hi = r.pts.length - 1;
		while (hi - lo > 1) {
			const mid = (lo + hi) >> 1;
			if (r.along[mid] <= s) lo = mid;
			else hi = mid;
		}
		const t = (s - r.along[lo]) / Math.max(1e-6, r.along[hi] - r.along[lo]);
		C.Cartesian3.lerp(r.pts[lo], r.pts[hi], t, out);
		C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(r.right[lo], side, scratch), out);
		if (up) {
			C.Ellipsoid.WGS84.geodeticSurfaceNormal(out, upScratch);
			C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(upScratch, up, upScratch), out);
		}
		return out;
	}

	const plan = planEcosystem(roads);
	const points = scene.primitives.add(
		new C.PointPrimitiveCollection({ blendOption: C.BlendOption.OPAQUE_AND_TRANSLUCENT })
	);
	const near = new C.DistanceDisplayCondition(0, VIEW_DISTANCE);
	const scale = new C.NearFarScalar(60, 1.6, VIEW_DISTANCE, 0.35);
	const lampColor = C.Color.fromCssColorString('#ffb45a').withAlpha(0.95);
	const head = C.Color.fromCssColorString('#fff4d6');
	const tail = C.Color.fromCssColorString('#ff3b2f');

	for (const lamp of plan.lamps) {
		const r = world[lamp.road];
		if (lamp.s > r.length) continue;
		points.add({
			position: place(r, lamp.s, lamp.side, LAMP_HEIGHT, new C.Cartesian3()),
			color: lampColor,
			pixelSize: 5,
			scaleByDistance: scale,
			distanceDisplayCondition: near
		});
	}

	const cars = plan.cars.map((car) => {
		const r = world[car.road];
		// headlights point at the viewer when the car comes towards the line's start
		const p = points.add({
			position: place(r, car.s, car.v > 0 ? car.side : -car.side, 1.2, new C.Cartesian3()),
			color: car.v > 0 ? head : tail,
			pixelSize: 4,
			scaleByDistance: scale,
			distanceDisplayCondition: near
		});
		return { ...car, p, r };
	});

	const carScratch = new C.Cartesian3();
	return {
		update(dt: number) {
			if (still || dt <= 0) return;
			for (const car of cars) {
				const L = car.r.length;
				car.s = (((car.s + car.v * dt) % L) + L) % L;
				// the setter copies, so one scratch position serves every car
				car.p.position = place(car.r, car.s, car.v > 0 ? car.side : -car.side, 1.2, carScratch);
			}
		},
		destroy() {
			if (!points.isDestroyed()) scene.primitives.remove(points);
		}
	};
}
