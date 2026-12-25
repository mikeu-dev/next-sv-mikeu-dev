/**
 * The hero's camera, for MapLibre. It is the same camera scripts/hero-scene/
 * generate.py draws the SVG scene with, so the live map takes over from the
 * picture without anything moving. hero-map.svelte crops that picture like
 * object-fit: cover; here the crop becomes a field of view and a lens shift.
 */
import type plan from './plan.json';

/** Where the plan's origin (the camera's target) sits: central Purwakarta. */
export const ORIGIN = { lon: 107.4431, lat: -6.5569 };
/** Compass bearing and roll of the opening view, and MapLibre's pitch (0 = straight down). */
export const VIEW = { bearing: 48, pitch: 30, roll: 5 };
/** Camera to target, metres. */
export const DISTANCE = 880;
export const ART_W = 1440;
export const ART_H = 900;
/** focal length in art pixels: 84 degrees across the 1440 px frame */
const FOCAL = ART_W / 2 / Math.tan((42 * Math.PI) / 180);
/** the target's offset from the middle of the frame, art pixels */
const SHIFT_X = 110;
const SHIFT_Y = -20;
/** where the camera can be dragged to, metres from the opening view */
export const PAN_LIMIT = { x: 520, y: 300 };

const RAD = Math.PI / 180;
/** metres per pixel at zoom 0 (512 px tiles) at the origin's latitude */
export const MPP0 = 78271.51696402048 * Math.cos(ORIGIN.lat * RAD);

export type Pt = [number, number];
export type Plan = typeof plan;

/** The origin in Web Mercator (0..1), and mercator units per metre there. */
export const FRAME = (() => {
	const lat = ORIGIN.lat * RAD;
	return {
		x: (ORIGIN.lon + 180) / 360,
		y: (1 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / Math.PI) / 2,
		perMetre: 1 / (40075016.68557849 * Math.cos(lat))
	};
})();

/** Metres east and north of the origin -> [lon, lat]. */
export function toLonLat([e, n]: Pt): Pt {
	const x = FRAME.x + e * FRAME.perMetre;
	const y = FRAME.y - n * FRAME.perMetre;
	return [x * 360 - 180, (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * y))) - Math.PI / 2) / RAD];
}

/** Ground directions (east, north) that are right and ahead on screen. */
export const RIGHT: Pt = [Math.cos(VIEW.bearing * RAD), -Math.sin(VIEW.bearing * RAD)];
export const AHEAD: Pt = [Math.sin(VIEW.bearing * RAD), Math.cos(VIEW.bearing * RAD)];

export interface CameraState {
	/** 16 is the opening view; each step magnifies twice */
	zoom: number;
	bearing: number;
	/** metres right and ahead of the opening view */
	pan: { x: number; y: number };
	/** which part of the picture a narrow screen shows, like object-position x (%) */
	focusX: number;
}

export interface HeroCamera {
	center: Pt;
	/** the target in metres east and north, and the camera with its height */
	target: Pt;
	eye: [number, number, number];
	zoom: number;
	/** vertical field of view, degrees */
	fov: number;
	pitch: number;
	bearing: number;
	roll: number;
	padding: { left: number; right: number; top: number; bottom: number };
	/** metres per pixel on the ground at the target */
	mpp: number;
}

/**
 * The camera for a W x H view. Zooming narrows the field of view and leaves the
 * camera where it is: it hangs between towers, so flying closer would put it
 * inside one.
 */
export function heroCamera(W: number, H: number, s: CameraState): HeroCamera {
	const scale = Math.max(W / ART_W, H / ART_H);
	const focal = FOCAL * scale * 2 ** (s.zoom - 16);
	const left = (s.focusX / 100) * (W - ART_W * scale);
	const top = (H - ART_H * scale) / 2;
	const dx = left + (ART_W / 2 + SHIFT_X) * scale - W / 2;
	const dy = top + (ART_H / 2 + SHIFT_Y) * scale - H / 2;
	const target: Pt = [
		RIGHT[0] * s.pan.x + AHEAD[0] * s.pan.y,
		RIGHT[1] * s.pan.x + AHEAD[1] * s.pan.y
	];
	const back = DISTANCE * Math.sin(VIEW.pitch * RAD);
	const b = s.bearing * RAD;
	const mpp = DISTANCE / focal;
	return {
		center: toLonLat(target),
		target,
		eye: [
			target[0] - Math.sin(b) * back,
			target[1] - Math.cos(b) * back,
			DISTANCE * Math.cos(VIEW.pitch * RAD)
		],
		zoom: Math.log2(MPP0 / mpp),
		fov: (2 * Math.atan(H / 2 / focal)) / RAD,
		pitch: VIEW.pitch,
		bearing: s.bearing,
		roll: VIEW.roll,
		padding: {
			left: Math.max(0, dx * 2),
			right: Math.max(0, -dx * 2),
			top: Math.max(0, dy * 2),
			bottom: Math.max(0, -dy * 2)
		},
		mpp
	};
}

/** A round distance for the scale bar, and its width in pixels (at most `max`). */
export function scaleBar(mpp: number, max = 90): { metres: number; width: number } {
	const m = [500, 200, 100, 50, 20, 10, 5].find((d) => d / mpp <= max) ?? 5;
	return { metres: m, width: Math.round(m / mpp) };
}
