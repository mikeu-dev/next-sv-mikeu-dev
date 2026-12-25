/**
 * The loading screen's drawing: the hero's own city, built up the way a map is
 * made. Every building corner is plotted as a point, lines join them into
 * streets, a river and a route, the lines close into areas, and then the sheet
 * tilts from a plan seen straight down into exactly the hero's camera
 * (live/camera.ts), so the finished map can take over without a jump.
 *
 * Plain canvas 2D: nothing here waits for WebGL, which is what is loading.
 */
import plan from '../live/plan.json';
import { DISTANCE, VIEW, heroCamera, type Pt } from '../live/camera.js';
import { buildRibbon, points, RIBBON_STRIDE } from '../live/geometry.js';
import { themePaint, type Accents } from '../live/style.js';
import { tonedCss } from '../live/tone.js';

/** How far each step has come, 0..1. */
export interface PlanSteps {
	points: number;
	lines: number;
	areas: number;
	tilt: number;
}

const RAD = Math.PI / 180;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
/** Its own 0..1 for something that starts `at` (0..1) into a step and takes `span` of it. */
const part = (t: number, at: number, span: number) => clamp((t - at * (1 - span)) / span);

/** Everything farther from the middle than this is off the sheet until it tilts. */
const REACH = 1250;

interface Building {
	x: number;
	y: number;
	w: number;
	d: number;
	/** 0 in the middle of the sheet, 1 at its edge */
	at: number;
}
const buildings: Building[] = [];
for (let i = 0; i < plan.buildings.length; i += 5) {
	const [x0, y0, x1, y1] = plan.buildings.slice(i, i + 4);
	const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
	buildings.push({
		x,
		y,
		w: (x1 - x0) / 2,
		d: (y1 - y0) / 2,
		at: clamp(Math.hypot(x, y) / REACH)
	});
}

/** A line with a width: its middle, and which way its sides lie. */
interface Band {
	pts: Pt[];
	side: Pt[];
	/** where along the line drawing starts (0..1); it grows both ways from there */
	from: number;
	at: number;
	kind: 'street' | 'river' | 'highway' | 'route' | 'path';
	width: number;
}
function band(pts: Pt[], kind: Band['kind'], width: number, from?: number): Band {
	const r = buildRibbon(pts);
	const side = pts.map((_, i): Pt => [r[i * 2 * RIBBON_STRIDE + 2], r[i * 2 * RIBBON_STRIDE + 3]]);
	let best = 0;
	const off = pts.map((p) => Math.hypot(p[0], p[1]));
	off.forEach((d, i) => d < off[best] && (best = i));
	return {
		pts,
		side,
		from: from ?? best / (pts.length - 1),
		at: clamp(off[best] / REACH),
		kind,
		width
	};
}
/** A straight street in steps, so that it can grow and be cut off behind the camera. */
const straight = ([v, c, lo, hi]: number[]): Pt[] =>
	Array.from({ length: 25 }, (_, i) => {
		const k = mix(lo, hi, i / 24);
		return v ? [c, k] : [k, c];
	});
const STREETS = plan.streets.map((s) => band(straight(s), 'street', 8));
const PATHS = plan.paths.map((p) => band(points(p), 'path', 1.6));
const RIVER = band(points(plan.river), 'river', 46, 0);
const HIGHWAYS = plan.highways.map((p) => band(points(p), 'highway', 11, 0));
const ROUTE = band(points(plan.route), 'route', 12, 0);
const AREAS = [
	...plan.parks.map((p) => ({ pts: points(p), id: 'park', key: 'fill-color' })),
	{ pts: points(plan.pond), id: 'pond', key: 'fill-color' }
];

const length = (pts: Pt[]) =>
	pts.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
/** What the drawing holds, for the captions. */
export const COUNTS = {
	points: buildings.length * 4,
	km: Math.round(
		[...STREETS, ...HIGHWAYS, RIVER, ROUTE].reduce((l, b) => l + length(b.pts), 0) / 1000
	),
	areas: buildings.length + AREAS.length,
	buildings: buildings.length
};

export function drawPlan(
	ctx: CanvasRenderingContext2D,
	W: number,
	H: number,
	steps: PlanSteps,
	look: { dark: boolean; accents: Accents }
) {
	const tilt = easeInOut(clamp(steps.tilt));
	const cam = heroCamera(W, H, {
		zoom: 16,
		bearing: VIEW.bearing,
		pan: { x: 0, y: 0 },
		focusX: 50
	});
	const pitch = VIEW.pitch * tilt * RAD;
	const roll = VIEW.roll * tilt * RAD;
	const turn = mix(-8, VIEW.bearing, tilt) * RAD;
	const focal = DISTANCE / cam.mpp;
	const mpp = cam.mpp * mix(1.12, 1, tilt);
	const cx = W / 2 + (cam.padding.left - cam.padding.right) / 2;
	const cy = H / 2 + (cam.padding.top - cam.padding.bottom) / 2;
	const [ct, st, cp, sp, cr, sr] = [
		Math.cos(turn),
		Math.sin(turn),
		Math.cos(pitch),
		Math.sin(pitch),
		Math.cos(roll),
		Math.sin(roll)
	];
	let px = 0;
	let py = 0;
	/** ground -> screen in px, py; false behind the camera */
	const project = (e: number, n: number) => {
		const x = e / mpp;
		const y = n / mpp;
		const right = x * ct - y * st;
		const ahead = x * st + y * ct;
		const k = focal / (focal + ahead * sp);
		if (k <= 0 || k > 6) return false;
		const up = ahead * cp;
		px = cx + (right * cr - up * sr) * k;
		py = cy - (right * sr + up * cr) * k;
		return true;
	};
	const near = (m: number) => px > -m && py > -m && px < W + m && py < H + m;

	const paint = themePaint(look.dark, look.accents);
	const colour = (id: string, key = 'line-color') => paint[id][key] as string;

	ctx.globalAlpha = 1;
	ctx.fillStyle = colour('ground', 'background-color');
	ctx.fillRect(0, 0, W, H);
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';

	const grown = easeInOut(clamp(steps.areas * 1.25));

	/** The part of a band drawn so far, as [first, last] along it (0..pts-1). */
	const reach = (b: Band): [number, number] => {
		const t = easeInOut(part(steps.lines, b.at * 0.75, b.kind === 'street' ? 0.55 : 0.85));
		const n = b.pts.length - 1;
		return [b.from * n * (1 - t), mix(b.from * n, n, t)];
	};
	const along = (b: Band, k: number, shift: number) => {
		const i = Math.min(b.pts.length - 2, Math.floor(k));
		const f = k - i;
		return project(
			mix(b.pts[i][0], b.pts[i + 1][0], f) + mix(b.side[i][0], b.side[i + 1][0], f) * shift,
			mix(b.pts[i][1], b.pts[i + 1][1], f) + mix(b.side[i][1], b.side[i + 1][1], f) * shift
		);
	};
	const stops = ([a, z]: [number, number]) => {
		const out = [a];
		for (let k = Math.floor(a) + 1; k < z; k++) out.push(k);
		out.push(z);
		return out;
	};
	/** the band as an area `width` metres wide */
	const wide = (bands: Band[], width: number, fill: string, alpha: number) => {
		if (width <= 0 || alpha <= 0) return;
		ctx.globalAlpha = alpha;
		ctx.fillStyle = fill;
		ctx.beginPath();
		for (const b of bands) {
			const ks = stops(reach(b));
			let on = false;
			for (const [list, s] of [
				[ks, 1],
				[[...ks].reverse(), -1]
			] as const)
				for (const k of list) {
					if (!along(b, k, (s * width) / 2)) continue;
					if (on) ctx.lineTo(px, py);
					else ctx.moveTo(px, py);
					on = true;
				}
			if (on) ctx.closePath();
		}
		ctx.fill();
	};
	/** the band as a drawn line */
	const thin = (bands: Band[], px1: number, stroke: string, alpha: number) => {
		if (alpha <= 0) return;
		ctx.globalAlpha = alpha;
		ctx.strokeStyle = stroke;
		ctx.lineWidth = px1;
		ctx.beginPath();
		for (const b of bands) {
			const r = reach(b);
			if (r[1] - r[0] < 1e-3) continue;
			let on = false;
			for (const k of stops(r)) {
				if (!along(b, k, 0)) {
					on = false;
					continue;
				}
				if (on) ctx.lineTo(px, py);
				else ctx.moveTo(px, py);
				on = true;
			}
		}
		ctx.stroke();
	};

	// The areas, under the lines they grew from
	wide(STREETS, 13 * grown, colour('street-case'), grown);
	wide(STREETS, 8 * grown, colour('street'), grown);
	for (const a of AREAS) {
		const t = easeOut(clamp(steps.areas * 1.6));
		if (t <= 0) continue;
		ctx.globalAlpha = t;
		ctx.fillStyle = colour(a.id, a.key);
		ctx.beginPath();
		a.pts.forEach(([e, n], i) => {
			if (!project(e, n)) return;
			if (i) ctx.lineTo(px, py);
			else ctx.moveTo(px, py);
		});
		ctx.fill();
	}
	const ink = 1 - grown;
	thin(STREETS, 1.4, look.accents.primary, 0.55 * ink);
	thin(PATHS, 1.2, colour('path'), 1);
	const river = colour('river');
	wide([RIVER], mix(5, 46, grown), river, 1);
	wide(HIGHWAYS, mix(4, 16, grown), colour('highway-case'), 1);
	wide(HIGHWAYS, mix(0, 11, grown), colour('highway'), 1);

	// Building corners: points first, then the corners of filled plots
	const roof = tonedCss(look.dark, '#e4ddd0');
	const edge = tonedCss(look.dark, '#b9ae9c');
	const dots = steps.points > 0 && steps.areas < 1;
	ctx.globalAlpha = 1;
	ctx.beginPath();
	for (const b of buildings) {
		const t = easeOut(part(steps.areas, b.at, 0.45));
		if (t <= 0 || !project(b.x, b.y) || !near(140)) continue;
		const [w, d] = [b.w * t, b.d * t];
		const ok =
			project(b.x - w, b.y - d) &&
			(ctx.moveTo(px, py), project(b.x + w, b.y - d)) &&
			(ctx.lineTo(px, py), project(b.x + w, b.y + d)) &&
			(ctx.lineTo(px, py), project(b.x - w, b.y + d));
		if (!ok) continue;
		ctx.lineTo(px, py);
		ctx.closePath();
	}
	ctx.fillStyle = roof;
	ctx.fill();
	ctx.strokeStyle = edge;
	ctx.lineWidth = 1;
	ctx.stroke();

	if (dots) {
		ctx.fillStyle = look.accents.primary;
		const fade = 1 - easeOut(clamp(steps.areas * 1.2));
		// three passes, so newly plotted points can be larger without a path each
		const fresh: [number, number, number][] = [];
		ctx.globalAlpha = 0.78 * fade;
		for (const b of buildings) {
			const t = part(steps.points, b.at, 0.3);
			if (t <= 0 || !project(b.x, b.y) || !near(60)) continue;
			for (const [sx, sy] of [
				[-1, -1],
				[1, -1],
				[1, 1],
				[-1, 1]
			]) {
				if (!project(b.x + b.w * sx, b.y + b.d * sy)) continue;
				if (t < 1) fresh.push([px, py, t]);
				else ctx.fillRect(px - 1.4, py - 1.4, 2.8, 2.8);
			}
		}
		for (const [x, y, t] of fresh) {
			const r = mix(5.5, 1.4, easeOut(t));
			ctx.globalAlpha = Math.min(1, t * 4) * mix(1, 0.78, t) * fade;
			ctx.beginPath();
			ctx.arc(x, y, r, 0, 7);
			ctx.fill();
		}
	}

	// The route, the hero's one accent: drawn last and over everything
	wide([ROUTE], mix(0, 22, grown), tonedCss(false, '#ffffff'), grown);
	wide([ROUTE], mix(7, 12, grown), look.accents.route, 1);
	// Pens at the ends of the lines while they are being drawn
	if (steps.lines > 0 && steps.lines < 1)
		for (const [b, c, r] of [
			[RIVER, river, 7],
			...HIGHWAYS.map((h) => [h, colour('highway-case'), 6]),
			[ROUTE, look.accents.route, 7]
		] as [Band, string, number][]) {
			const [, z] = reach(b);
			if (z >= b.pts.length - 1 || !along(b, z, 0)) continue;
			ctx.globalAlpha = 0.25;
			ctx.fillStyle = c;
			ctx.beginPath();
			ctx.arc(px, py, r * 2.2, 0, 7);
			ctx.fill();
			ctx.globalAlpha = 1;
			ctx.beginPath();
			ctx.arc(px, py, r, 0, 7);
			ctx.fill();
		}
	ctx.globalAlpha = 1;
}
