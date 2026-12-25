import { describe, expect, it } from 'vitest';
import plan from './plan.json';
import scene from '../hero-scene.json';
import { FRAME, VIEW, heroCamera, scaleBar, toLonLat, type HeroCamera, type Pt } from './camera.js';
import {
	buildBlocks,
	buildModels,
	buildRibbon,
	buildShadows,
	drivable,
	planCars,
	points
} from './geometry.js';
import { tonedCss } from './tone.js';

/** Where MapLibre puts a ground point on screen for these camera options. */
function project(c: HeroCamera, W: number, H: number, [e, n]: Pt): Pt {
	const rad = Math.PI / 180;
	const f = H / 2 / Math.tan((c.fov * rad) / 2);
	const [x, y] = [e - c.target[0], n - c.target[1]].map((v) => v / c.mpp);
	const [b, p, r] = [c.bearing, c.pitch, c.roll].map((v) => v * rad);
	const right = x * Math.cos(b) - y * Math.sin(b);
	const ahead = x * Math.sin(b) + y * Math.cos(b);
	const up = ahead * Math.cos(p);
	const depth = f + ahead * Math.sin(p);
	// MapLibre rolls the picture anticlockwise for a positive roll
	const sx = right * Math.cos(r) - up * Math.sin(r);
	const sy = right * Math.sin(r) + up * Math.cos(r);
	return [
		W / 2 + (c.padding.left - c.padding.right) / 2 + (sx * f) / depth,
		H / 2 + (c.padding.top - c.padding.bottom) / 2 - (sy * f) / depth
	];
}

describe('live hero camera', () => {
	const open = { zoom: 16, bearing: VIEW.bearing, pan: { x: 0, y: 0 } };
	it.each([
		[1440, 900, 50],
		[1920, 900, 50],
		[1024, 900, 50],
		[390, 528, 72]
	])('opens exactly on the drawn hero at %i x %i', (W, H, focusX) => {
		const c = heroCamera(W, H, { ...open, focusX });
		const scale = Math.max(W / 1440, H / 900);
		const left = (focusX / 100) * (W - 1440 * scale);
		const top = (H - 900 * scale) / 2;
		const places: [number[], number[]][] = [
			[plan.route.slice(0, 2), scene.pins[0].at],
			[plan.route.slice(-2), scene.pins[1].at],
			[plan.pier.at, scene.buffer.centre]
		];
		for (const [ground, art] of places) {
			const [x, y] = project(c, W, H, ground as Pt);
			expect(Math.abs(x - (left + art[0] * scale))).toBeLessThan(1);
			expect(Math.abs(y - (top + art[1] * scale))).toBeLessThan(1);
		}
	});
	it('zooms without moving the camera', () => {
		const a = heroCamera(1440, 900, { ...open, focusX: 50 });
		const b = heroCamera(1440, 900, { ...open, zoom: 18, focusX: 50 });
		expect(b.eye).toEqual(a.eye);
		expect(b.mpp).toBeCloseTo(a.mpp / 4);
		expect(b.zoom).toBeCloseTo(a.zoom + 2);
	});
	it('converts metres to coordinates', () => {
		const [lon, lat] = toLonLat([1000, 1000]);
		expect((lon - 107.4431) * 110600).toBeCloseTo(1000, -1);
		expect((lat + 6.5569) * 111195).toBeCloseTo(1000, -1);
		expect(FRAME.x).toBeCloseTo(0.798453);
	});
	it('picks a round distance that fits the scale bar', () => {
		expect(scaleBar(1.1)).toEqual({ metres: 50, width: 45 });
		expect(scaleBar(0.275)).toEqual({ metres: 20, width: 73 });
	});
});

describe('live hero city', () => {
	it('builds complete meshes', () => {
		for (const [mesh, stride] of [
			[buildBlocks(plan), 12],
			[buildShadows(plan), 6]
		] as const) {
			expect(mesh.vertices.length % stride).toBe(0);
			expect(mesh.vertices.every(Number.isFinite)).toBe(true);
			expect(mesh.indices.reduce((a, b) => Math.max(a, b))).toBe(mesh.vertices.length / stride - 1);
		}
		for (const model of Object.values(buildModels())) expect(model.length % 36).toBe(0);
	});
	it('keeps a ribbon as wide round a corner', () => {
		const r = buildRibbon([
			[0, 0],
			[10, 0],
			[10, 10]
		]);
		// the middle pair of vertices: offset by one half-width on both axes
		expect([Math.abs(r[14]), Math.abs(r[15])]).toEqual([1, 1].map((v) => expect.closeTo(v)));
		expect(r[16]).toBe(10);
	});
	it('keeps cars off the water', () => {
		const river = points(plan.river);
		expect(planCars(plan).length).toBeGreaterThan(100);
		const [x, y] = river[80];
		const parts = drivable(plan, [x - 400, y], [x + 400, y]);
		for (const p of parts.flat())
			expect(Math.min(...river.map((r) => Math.hypot(r[0] - p[0], r[1] - p[1])))).toBeGreaterThan(
				30
			);
	});
	it('turns day colours into the night ones', () => {
		expect(tonedCss(false, '#ffffff')).toBe('rgba(255,255,255,1)');
		const night = tonedCss(true, '#ffffff').match(/\d+/g)!.map(Number);
		expect(Math.max(...night.slice(0, 3))).toBeLessThan(60);
	});
});
