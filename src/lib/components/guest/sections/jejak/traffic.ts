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
	/** metres to the left of the line, in the car's direction */
	side: number;
	kind: VehicleKind;
}

/** Jakarta's mix: mostly cars and motorbikes, TransJakarta buses on the main roads */
export type VehicleKind = 'car' | 'moto' | 'bus';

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
				const roll = rand();
				const busRoad = road.k === 'trunk' || road.k === 'primary';
				const kind: VehicleKind = busRoad && roll < 0.08 ? 'bus' : roll < 0.42 ? 'moto' : 'car';
				cars.push({
					line,
					s: rand() * line.length,
					v: dir * (kind === 'bus' ? 8 + rand() * 3 : 7 + rand() * 9),
					// buses keep to the busway on the inside (right) of the carriageway
					side:
						kind === 'bus' ? (road.o ? -2.2 : 1.6) : road.o ? (lane - 0.5) * 3.2 : 1.8 + lane * 3.2,
					kind
				});
			}
		}
	}
	return cars.slice(0, MAX_CARS);
}

/** Where a car's light streak is, in metres east/north of the map's centre. */
export interface Streak {
	/** front of the streak */
	x: number;
	y: number;
	/** unit vector of the direction of travel */
	dx: number;
	dy: number;
	kind: VehicleKind;
}

export interface Traffic {
	advance(dt: number): void;
	streaks(): Streak[];
}

export function createTraffic(roads: JejakRoad[], centre: LonLat): Traffic {
	const cars = planTraffic(roads);
	const kx = 111320 * Math.cos((centre[1] * Math.PI) / 180);
	const ky = 110574;
	return {
		advance(dt) {
			for (const c of cars) {
				const L = c.line.length;
				c.s = (((c.s + c.v * dt) % L) + L) % L;
			}
		},
		streaks() {
			return cars.map((c) => {
				const { p, dir } = pointAt(c.line, c.s);
				const sgn = Math.sign(c.v);
				let dx = dir[0] * kx * sgn;
				let dy = dir[1] * ky * sgn;
				const len = Math.hypot(dx, dy) || 1;
				dx /= len;
				dy /= len;
				// Indonesia drives on the left: lanes left of the direction of travel
				return {
					x: (p[0] - centre[0]) * kx - dy * c.side,
					y: (p[1] - centre[1]) * ky + dx * c.side,
					dx,
					dy,
					kind: c.kind
				};
			});
		}
	};
}

const VERT = `
attribute vec2 a_pos;
attribute vec2 a_uv;
attribute float a_head;
uniform mat4 u_matrix;
varying vec2 v_uv;
varying float v_head;
void main() {
	v_uv = a_uv;
	v_head = a_head;
	gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
uniform float u_alpha;
varying vec2 v_uv;
varying float v_head;
void main() {
	// bright at the front of the streak, fading to the back and to the sides
	float along = 1.0 - v_uv.x;
	float across = 1.0 - v_uv.y * v_uv.y;
	float core = smoothstep(0.55, 1.0, across);
	float a = along * (0.45 * across + core) * u_alpha;
	vec3 head = vec3(1.0, 0.95, 0.82);
	vec3 tail = vec3(1.0, 0.12, 0.08);
	gl_FragColor = vec4(mix(tail, head, v_head) * a * 1.4, a);
}`;

/** Minimal shape of the map the layer needs (keeps this file free of maplibre imports). */
interface MapLike {
	getZoom(): number;
	getBearing(): number;
	triggerRepaint(): void;
}

/** Centre of the local metre frame, as Web Mercator (0..1) and mercator units per metre. */
export function mercatorFrame(centre: LonLat) {
	const lat = (centre[1] * Math.PI) / 180;
	const x = (centre[0] + 180) / 360;
	const y = (1 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / Math.PI) / 2;
	const perMetre = 1 / (40075016.686 * Math.cos(lat));
	return { x, y, perMetre };
}

/**
 * The traffic drawn straight on the GPU as a custom map layer: the streaks are
 * rebuilt every frame in a small buffer, so nothing goes through the map's
 * tile workers (a GeoJSON source redrawn several times a second kept every
 * tile reloading and halved the frame rate).
 */
export function createTrafficLayer(
	id: string,
	traffic: Traffic,
	centre: LonLat,
	opts: { still: () => boolean; minZoom: number }
) {
	const frame = mercatorFrame(centre);
	let map: MapLike | null = null;
	let program: WebGLProgram | null = null;
	let buffer: WebGLBuffer | null = null;
	let data = new Float32Array(0);
	let last = 0;
	const matrix = new Float32Array(16);

	return {
		id,
		type: 'custom' as const,
		renderingMode: '3d' as const,
		onAdd(m: MapLike, gl: WebGLRenderingContext) {
			map = m;
			const shader = (type: number, src: string) => {
				const sh = gl.createShader(type)!;
				gl.shaderSource(sh, src);
				gl.compileShader(sh);
				return sh;
			};
			program = gl.createProgram()!;
			gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
			gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
			gl.linkProgram(program);
			buffer = gl.createBuffer();
		},
		onRemove(_m: MapLike, gl: WebGLRenderingContext) {
			if (program) gl.deleteProgram(program);
			if (buffer) gl.deleteBuffer(buffer);
			program = buffer = null;
			map = null;
		},
		render(
			gl: WebGLRenderingContext,
			args: { defaultProjectionData: { mainMatrix: ArrayLike<number> } }
		) {
			if (!map || !program || !buffer) return;
			const zoom = map.getZoom();
			if (zoom < opts.minZoom) return;
			const now = performance.now();
			const dt = last ? Math.min((now - last) / 1000, 0.25) : 0;
			last = now;
			if (!opts.still()) traffic.advance(dt);

			// half-width and length of a streak: a soft glow ~3 m wide and ~22 m long up
			// close, never thinner than ~3 px so it doesn't flicker when far away
			const metresPerPx = (78271.517 * Math.cos((centre[1] * Math.PI) / 180)) / 2 ** zoom;
			const w = Math.max(1.6, metresPerPx * 1.5);
			const len = Math.max(22, metresPerPx * 12);
			const streaks = traffic.streaks();
			const need = streaks.length * 6 * 5;
			if (data.length < need) data = new Float32Array(need);
			let o = 0;
			const put = (x: number, y: number, u: number, v: number, head: number) => {
				data[o++] = x;
				data[o++] = y;
				data[o++] = u;
				data[o++] = v;
				data[o++] = head;
			};
			// cars coming towards the camera show white headlights, the rest red tail lights
			const b = (map.getBearing() * Math.PI) / 180;
			const fx = Math.sin(b);
			const fy = Math.cos(b);
			for (const c of streaks) {
				const h = c.dx * fx + c.dy * fy < 0 ? 1 : 0;
				// a motorbike has one small light, a bus a wide one
				const k = c.kind === 'moto' ? 0.5 : c.kind === 'bus' ? 1.25 : 1;
				const nx = -c.dy * w * k;
				const ny = c.dx * w * k;
				const bx = c.x - c.dx * len * (c.kind === 'moto' ? 0.7 : 1);
				const by = c.y - c.dy * len * (c.kind === 'moto' ? 0.7 : 1);
				put(c.x + nx, c.y + ny, 0, -1, h);
				put(c.x - nx, c.y - ny, 0, 1, h);
				put(bx + nx, by + ny, 1, -1, h);
				put(bx + nx, by + ny, 1, -1, h);
				put(c.x - nx, c.y - ny, 0, 1, h);
				put(bx - nx, by - ny, 1, 1, h);
			}

			// metres around the centre -> Web Mercator (0..1) -> clip space
			const M = args.defaultProjectionData.mainMatrix;
			const s = frame.perMetre;
			for (let i = 0; i < 4; i++) {
				matrix[i] = M[i] * s;
				matrix[4 + i] = -M[4 + i] * s;
				matrix[8 + i] = M[8 + i] * s;
				matrix[12 + i] = M[i] * frame.x + M[4 + i] * frame.y + M[12 + i];
			}

			gl.useProgram(program);
			gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
			gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.DYNAMIC_DRAW);
			const attr = (name: string, size: number, offset: number) => {
				const loc = gl.getAttribLocation(program!, name);
				gl.enableVertexAttribArray(loc);
				gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 20, offset);
			};
			attr('a_pos', 2, 0);
			attr('a_uv', 2, 8);
			attr('a_head', 1, 16);
			gl.uniformMatrix4fv(gl.getUniformLocation(program, 'u_matrix'), false, matrix);
			// fade in between the zoom where they start and one level closer
			gl.uniform1f(gl.getUniformLocation(program, 'u_alpha'), Math.min(1, zoom - opts.minZoom));
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.ONE, gl.ONE);
			gl.depthMask(false);
			gl.drawArrays(gl.TRIANGLES, 0, o / 5);
			gl.depthMask(true);
			if (!opts.still()) map.triggerRepaint();
		}
	};
}
