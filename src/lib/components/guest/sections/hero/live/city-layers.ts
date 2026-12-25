/**
 * The live hero's city, drawn by two custom MapLibre layers on WebGL 2:
 * `ground` (haze, cast shadows, cloud shadows) goes under the route and the
 * analysis areas, `city` (traffic, boats, trees, buildings, birds) over them.
 * Light, colours and haze are the ones generate.py paints the SVG scene with.
 * Everything that moves is a handful of instanced draws, so a frame costs the
 * page's main thread very little.
 */
import type { CustomLayerInterface } from 'maplibre-gl';
import { AHEAD, DISTANCE, FRAME, RIGHT, VIEW, type Plan, type Pt } from './camera.js';
import {
	BLOCK_STRIDE,
	MODEL_STRIDE,
	RIBBON_STRIDE,
	SHADOW_STRIDE,
	Track,
	buildBlocks,
	buildModels,
	buildRibbon,
	buildShadows,
	offsetLine,
	planBoats,
	planCars,
	points,
	rng,
	type Mover
} from './geometry.js';
import { hexRgb, type Tone } from './tone.js';
import { CLOUDS } from '../clouds.js';

/** What the component changes from frame to frame. */
export interface CityState {
	/** seconds since the city first showed */
	time: number;
	/** seconds since the buildings started to rise; large = all up */
	rise: number;
	/** 0..1, the buildings layer's switch */
	buildings: number;
	/** 0..1, the route layer's switch */
	route: number;
	/** 0 in the opening view, 1 when turned or dragged away: towers in the way shrink */
	clear: number;
	target: Pt;
	eye: [number, number, number];
	dark: boolean;
	tone: Tone;
}

/** Things every vertex shader needs: how tall a building is right now. */
const HEIGHT = `
uniform float u_rise, u_show, u_clear;
uniform vec2 u_target, u_eye;
// 0..1.05: how much of its height a building at c, h metres tall, stands at
float grown(vec2 c, float h) {
	float wait = length(c) / 1100. + fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453) * .25;
	float t = clamp((u_rise - wait) / .9, 0., 1.) - 1.;
	float up = 1. + 2.2 * t * t * t + 1.2 * t * t;
	// towers between the camera and the target sink below the line of sight
	vec2 back = normalize(u_eye - u_target);
	vec2 r = c - u_target;
	float toward = dot(r, back), aside = abs(dot(r, vec2(-back.y, back.x)));
	float room = 26. + max(0., toward) * 1.05
		+ 1200. * smoothstep(200., 420., aside) + 1200. * smoothstep(-150., -380., toward);
	return max(0., up) * u_show * mix(1., min(1., room / max(h, 1.)), u_clear);
}`;

const HEAD_V = '#version 300 es\nprecision highp float;\nuniform mat4 u_m;\n';
const HEAD_F = `#version 300 es
precision highp float;
uniform mat4 u_tone;
out vec4 o;
vec3 toned(vec3 c) { return clamp((u_tone * vec4(c, 1.)).rgb, 0., 1.); }
`;

const BLOCK_V = `${HEAD_V}${HEIGHT}
layout(location=0) in vec4 a_pos; // xyz, face
layout(location=1) in vec4 a_uv;  // along, up, width, height of the face
layout(location=2) in vec4 a_box; // centre, box height, building height
out vec4 v_uv;
out vec3 v_at;
flat out vec3 v_kind; // face, box height, building height
flat out float v_far;
uniform vec3 u_cam;
void main() {
	float k = grown(a_box.xy, a_box.w);
	vec3 p = vec3(a_pos.xy, a_pos.z * k);
	v_uv = a_uv;
	v_at = p;
	v_kind = vec3(a_pos.w, a_box.zw);
	v_far = distance(vec3(a_box.xy, 0.), u_cam);
	// a building that is not there at all
	gl_Position = k < .004 ? vec4(2., 2., 2., 1.) : u_m * vec4(p, 1.);
}`;

const BLOCK_F = `${HEAD_F}
in vec4 v_uv;
in vec3 v_at;
flat in vec3 v_kind;
flat in float v_far;
uniform vec3 u_sun;
uniform float u_dark;
const vec3 LIT = vec3(.949, .831, .667), SHADE = vec3(.753, .729, .722), ROOF = vec3(.957, .933, .890);
const vec3 SUN = vec3(1., .839, .627), HAZE = vec3(.914, .894, .867), EDGE = vec3(.824, .788, .725);
// a line at every whole number of x, w pixels wide, gone when lines crowd together
float lines(float x, float w) {
	float px = fwidth(x);
	float d = abs(fract(x - .5) - .5) / max(px, 1e-5);
	return (1. - smoothstep(w * .5 - .4, w * .5 + .6, d)) * (1. - smoothstep(.09, .2, px));
}
void main() {
	vec3 c;
	float haze = clamp((v_far - 850.) / 1500. * .7, 0., .7);
	if (v_kind.x > 3.5) {
		c = mix(ROOF, SUN, .12 + u_sun.z * .22);
		c = mix(c, HAZE, haze);
		vec2 in_ = min(v_uv.xy, v_uv.zw - v_uv.xy) / max(fwidth(v_uv.xy), vec2(1e-5));
		float edge = min(in_.x, in_.y);
		float bright = step(120., v_kind.z);
		float w = mix(.9, 1.5, bright);
		c = mix(c, mix(mix(EDGE, HAZE, haze), vec3(1., .957, .878), bright), (1. - smoothstep(w - .5, w + .5, edge)) * .85);
	} else {
		vec3 n = v_kind.x < .5 ? vec3(0., -1., 0.) : v_kind.x < 1.5 ? vec3(1., 0., 0.) : v_kind.x < 2.5 ? vec3(0., 1., 0.) : vec3(-1., 0., 0.);
		float facing = max(0., dot(n, u_sun)) / length(u_sun.xy);
		float lam = pow(min(1., facing), .8);
		bool lit = facing > .15;
		// the night look inverts the colours; swap the walls so light still falls on the lit side
		c = mix(SHADE, LIT, mix(lam, 1. - lam, u_dark));
		c = mix(c, HAZE, haze);
		float h = v_kind.y;
		if (h > 90.) {
			vec3 line = mix(c, lit ? vec3(1., .969, .91) : vec3(.925, .933, .973), .42);
			float f = lines(v_uv.y / 11., 1.) * .5;
			f = max(f, lines(v_uv.y / 22., 1.1));
			f = max(f, lines(v_uv.y / 88., 1.1));
			if (h > 220.) f = max(f, lines(v_uv.x / 13., 1.));
			c = mix(c, line, f * .6);
		}
		if (v_kind.z > 60. && h > 60.) {
			float t = v_uv.y / v_uv.w;
			if (lit) {
				c = mix(c, vec3(.478, .29, .165), .16 * (1. - smoothstep(0., .5, t)));
				c = mix(c, vec3(1., .945, .855), .35 * smoothstep(.5, 1., t));
			} else
				c = mix(c, vec3(.29, .251, .22), .22 * (1. - smoothstep(0., .55, t)));
		}
	}
	o = vec4(toned(c), 1.);
}`;

const SHADOW_V = `${HEAD_V}${HEIGHT}
layout(location=0) in vec3 a_pos; // xy, roof?
layout(location=1) in vec3 a_box; // centre, height
uniform vec2 u_throw;
void main() {
	float h = a_box.z * grown(a_box.xy, a_box.z);
	gl_Position = u_m * vec4(a_pos.xy + u_throw * a_pos.z * h, 0., 1.);
}`;
const FLAT_F = `${HEAD_F}
uniform vec4 u_colour;
void main() { o = vec4(toned(u_colour.rgb) * u_colour.a, u_colour.a); }`;

/** A full-screen triangle: the far streets fade into warm paper. */
const HAZE_V = `#version 300 es
out float v_y;
void main() {
	vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
	v_y = .5 - .5 * p.y;
	gl_Position = vec4(p, 0., 1.);
}`;
const HAZE_F = `${HEAD_F}
in float v_y;
void main() {
	float a = v_y < .34 ? mix(.78, .18, v_y / .34) : mix(.18, 0., clamp((v_y - .34) / .26, 0., 1.));
	o = vec4(toned(vec3(.914, .894, .867)) * a, a);
}`;

const RIBBON_V = `${HEAD_V}
layout(location=0) in vec4 a_pos; // xy, sideways
layout(location=1) in vec2 a_at;  // along, side
uniform float u_half;
out vec2 v;
void main() {
	v = vec2(a_at.x, a_at.y * u_half);
	gl_Position = u_m * vec4(a_pos.xy + a_pos.zw * u_half, 0., 1.);
}`;
/** Rounded dashes sliding along the ribbon. */
const RIBBON_F = `${HEAD_F}
in vec2 v;
uniform vec4 u_colour;
uniform float u_half;
uniform vec3 u_dash; // length, period, offset
void main() {
	float s = mod(v.x - u_dash.z, u_dash.y);
	float d = length(vec2(max(abs(s - u_dash.y * .5) - u_dash.x * .5, 0.), v.y));
	float px = fwidth(v.y);
	float a = (1. - smoothstep(u_half - px, u_half, d)) * u_colour.a;
	o = vec4(toned(u_colour.rgb) * a, a);
}`;

const DISC_V = `${HEAD_V}
uniform vec2 u_c, u_ax, u_ay;
out vec2 v;
void main() {
	v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
	gl_Position = u_m * vec4(u_c + u_ax * v.x + u_ay * v.y, 0., 1.);
}`;
/** A soft cloud shadow, or (u_puck) the marker travelling along the route. */
const DISC_F = `${HEAD_F}
in vec2 v;
uniform vec4 u_colour;
uniform float u_puck;
void main() {
	float r = length(v);
	if (u_puck > .5) {
		float px = fwidth(r);
		float a = (1. - smoothstep(1. - px, 1., r)) * u_colour.a;
		vec3 c = mix(u_colour.rgb, vec3(1.), smoothstep(.72 - px, .72 + px, r));
		o = vec4(c * a, a);
	} else {
		float a = u_colour.a * (1. - smoothstep(0., 1., r));
		o = vec4(toned(u_colour.rgb) * a, a);
	}
}`;

const MODEL_V = `${HEAD_V}
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_n;
layout(location=2) in vec4 a_col;
layout(location=3) in vec2 a_k;    // share of the instance's colour, wing flap
layout(location=4) in vec4 i_at;   // position, scale
layout(location=5) in vec2 i_dir;
layout(location=6) in vec4 i_col;  // colour, phase
uniform vec3 u_sun;
uniform float u_time, u_dark;
out vec4 v;
void main() {
	vec3 p = a_pos;
	p.z += a_k.y * 3.2 * sin(u_time * 7. + i_col.a * 6.283);
	p *= i_at.w;
	mat2 turn = mat2(i_dir, -i_dir.y, i_dir.x);
	vec3 n = vec3(turn * a_n.xy, a_n.z);
	float lam = max(0., dot(n, u_sun));
	// inverted at night, like the walls
	float light = mix(.74 + .42 * lam, 1.06 - .3 * lam, u_dark);
	v = vec4(mix(a_col.rgb, a_col.rgb * i_col.rgb, a_k.x) * light, a_col.a);
	gl_Position = u_m * vec4(turn * p.xy + i_at.xy, p.z + i_at.z, 1.);
}`;
const MODEL_F = `${HEAD_F}
in vec4 v;
void main() { o = vec4(toned(v.rgb) * v.a, v.a); }`;

class Program {
	readonly p: WebGLProgram;
	private at = new Map<string, WebGLUniformLocation | null>();
	constructor(
		private gl: WebGL2RenderingContext,
		vert: string,
		frag: string
	) {
		this.p = gl.createProgram()!;
		const shaders: WebGLShader[] = [];
		for (const [type, src] of [
			[gl.VERTEX_SHADER, vert],
			[gl.FRAGMENT_SHADER, frag]
		] as const) {
			const sh = gl.createShader(type)!;
			gl.shaderSource(sh, src);
			gl.compileShader(sh);
			gl.attachShader(this.p, sh);
			shaders.push(sh);
		}
		gl.linkProgram(this.p);
		// Reported to the component, which goes back to the drawn hero
		if (!gl.getProgramParameter(this.p, gl.LINK_STATUS) && !gl.isContextLost())
			throw new Error(
				[
					'hero shader:',
					gl.getProgramInfoLog(this.p),
					...shaders.map((x) => gl.getShaderInfoLog(x))
				].join(' ')
			);
		for (const sh of shaders) gl.deleteShader(sh);
	}
	loc(name: string) {
		if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.p, name));
		return this.at.get(name)!;
	}
	set(values: Record<string, number | readonly number[] | Float32Array>) {
		const { gl } = this;
		for (const [k, v] of Object.entries(values)) {
			const l = this.loc(k);
			if (!l) continue;
			if (typeof v === 'number') gl.uniform1f(l, v);
			else if (v.length === 2) gl.uniform2fv(l, v);
			else if (v.length === 3) gl.uniform3fv(l, v);
			else if (v.length === 4) gl.uniform4fv(l, v);
			else gl.uniformMatrix4fv(l, false, v);
		}
	}
	use(values: Parameters<Program['set']>[0]) {
		this.gl.useProgram(this.p);
		this.set(values);
	}
}

interface Drawable {
	vao: WebGLVertexArrayObject;
	count: number;
}

/** Creates a VAO over one interleaved buffer (and optional indices). */
function vertexArray(
	gl: WebGL2RenderingContext,
	data: Float32Array,
	stride: number,
	sizes: number[],
	indices?: Uint32Array
): Drawable {
	const vao = gl.createVertexArray()!;
	gl.bindVertexArray(vao);
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
	let offset = 0;
	sizes.forEach((n, i) => {
		gl.enableVertexAttribArray(i);
		gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, offset * 4);
		offset += n;
	});
	if (indices) {
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
	}
	gl.bindVertexArray(null);
	return { vao, count: indices ? indices.length : data.length / stride };
}

/** floats per instance: position 3, scale, direction 2, colour 3, phase */
const INSTANCE = 10;
/** One model drawn many times, each with its own place, heading and colour. */
class Crowd {
	private d: Drawable;
	private buffer: WebGLBuffer;
	readonly data: Float32Array;
	constructor(
		private gl: WebGL2RenderingContext,
		model: Float32Array,
		readonly n: number
	) {
		this.d = vertexArray(gl, model, MODEL_STRIDE, [3, 3, 4, 2]);
		this.data = new Float32Array(n * INSTANCE);
		this.buffer = gl.createBuffer()!;
		gl.bindVertexArray(this.d.vao);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		[4, 2, 4].reduce((offset, size, i) => {
			gl.enableVertexAttribArray(4 + i);
			gl.vertexAttribPointer(4 + i, size, gl.FLOAT, false, INSTANCE * 4, offset * 4);
			gl.vertexAttribDivisor(4 + i, 1);
			return offset + size;
		}, 0);
		gl.bindVertexArray(null);
	}
	put(i: number, p: Pt, z: number, scale: number, d: Pt) {
		this.data.set([p[0], p[1], z, scale, d[0], d[1]], i * INSTANCE);
	}
	paint(i: number, rgb: readonly number[], phase = 0) {
		this.data.set([...rgb, phase], i * INSTANCE + 6);
	}
	upload() {
		const { gl } = this;
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW);
	}
	draw() {
		const { gl } = this;
		gl.bindVertexArray(this.d.vao);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, this.d.count, this.n);
	}
}

const rgbOf = (c: number) => [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const wrap = (x: number, n: number) => ((x % n) + n) % n;

/**
 * Two flocks between the camera and the roofs, crossing the view left to right
 * and back. `from` and `to` are the places on the ground they pass in front of
 * (metres right and ahead of the target); `z` is how high they fly.
 */
const FLOCKS = [
	{
		from: [-900, 180] as Pt,
		to: [900, 330] as Pt,
		z: 420,
		start: 1,
		birds: [
			[0, 0, 1],
			[-14, 9, 0.8],
			[-15, -10, 0.85],
			[-29, 4, 0.7],
			[-27, -19, 0.7]
		]
	},
	{
		from: [800, 90] as Pt,
		to: [-800, -30] as Pt,
		z: 470,
		start: 13,
		birds: [
			[0, 0, 0.75],
			[-12, 8, 0.65],
			[-11, -8, 0.6]
		]
	}
];
const FLOCK_SECONDS = 26;
const EYE_UP = DISTANCE * Math.cos((VIEW.pitch * Math.PI) / 180);
const EYE_BACK = DISTANCE * Math.sin((VIEW.pitch * Math.PI) / 180);
const AS_IS = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

type RenderArgs = Parameters<CustomLayerInterface['render']>[1];

/** Local metres -> clip space, in double precision until the last step. */
export function localMatrix(mvp: ArrayLike<number>, zoom: number): Float32Array {
	const world = 512 * 2 ** zoom;
	const s = world * FRAME.perMetre;
	const x = FRAME.x * world;
	const y = FRAME.y * world;
	const out = new Float32Array(16);
	for (let i = 0; i < 4; i++) {
		out[i] = mvp[i] * s;
		out[4 + i] = -mvp[4 + i] * s;
		out[8 + i] = mvp[8 + i];
		out[12 + i] = mvp[i] * x + mvp[4 + i] * y + mvp[12 + i];
	}
	return out;
}

export function createCityLayers(
	plan: Plan,
	state: CityState,
	zoom: () => number,
	/** a frame could not be drawn: the component falls back to the drawn hero */
	onError: (e: unknown) => void
): { ground: CustomLayerInterface; city: CustomLayerInterface } {
	const sun = plan.sun;
	const flatSun = Math.hypot(sun[0], sun[1]);
	const away: Pt = [-sun[0] / flatSun, -sun[1] / flatSun];
	const throwBy: Pt = [(away[0] * flatSun) / sun[2], (away[1] * flatSun) / sun[2]];

	const heightUniforms = () => ({
		u_rise: state.rise,
		u_show: state.buildings,
		u_clear: state.clear,
		u_target: state.target,
		u_eye: [state.eye[0], state.eye[1]]
	});
	/** Runs a layer's drawing; the first failure is reported once and stops it. */
	let broken = false;
	const guard = (draw: () => void) => {
		if (broken) return;
		try {
			draw();
		} catch (e) {
			broken = true;
			onError(e);
		}
	};
	const blend = (gl: WebGL2RenderingContext) => {
		gl.enable(gl.BLEND);
		gl.blendEquation(gl.FUNC_ADD);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.disable(gl.CULL_FACE);
		gl.colorMask(true, true, true, true);
	};

	// ---------------------------------------------------------------- ground
	let g: {
		haze: Program;
		shadow: Program;
		disc: Program;
		shadows: Drawable;
		empty: WebGLVertexArrayObject;
	} | null = null;
	const ground: CustomLayerInterface = {
		id: 'hero-ground',
		type: 'custom',
		renderingMode: '3d',
		onAdd(_map, context) {
			const gl = context as WebGL2RenderingContext;
			guard(() => {
				const s = buildShadows(plan);
				g = {
					haze: new Program(gl, HAZE_V, HAZE_F),
					shadow: new Program(gl, SHADOW_V, FLAT_F),
					disc: new Program(gl, DISC_V, DISC_F),
					shadows: vertexArray(gl, s.vertices, SHADOW_STRIDE, [3, 3], s.indices),
					empty: gl.createVertexArray()!
				};
			});
		},
		render(context, args: RenderArgs) {
			const gl = context as WebGL2RenderingContext;
			guard(() => {
				if (!g) return;
				const m = localMatrix(args.modelViewProjectionMatrix, zoom());
				blend(gl);
				gl.disable(gl.DEPTH_TEST);
				gl.bindVertexArray(g.empty);
				g.haze.use({ u_tone: state.tone });
				gl.drawArrays(gl.TRIANGLES, 0, 3);

				// One bit of the stencil marks ground already in shadow, so shadows that
				// overlap do not add up.
				gl.enable(gl.STENCIL_TEST);
				gl.stencilMask(0x80);
				gl.clearStencil(0);
				gl.clear(gl.STENCIL_BUFFER_BIT);
				gl.stencilFunc(gl.EQUAL, 0, 0x80);
				gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
				g.shadow.use({
					u_m: m,
					u_tone: state.tone,
					u_throw: throwBy,
					u_colour: [0.431, 0.4, 0.337, 0.15],
					...heightUniforms()
				});
				gl.bindVertexArray(g.shadows.vao);
				gl.drawElements(gl.TRIANGLES, g.shadows.count, gl.UNSIGNED_INT, 0);
				gl.stencilMask(0xff);
				gl.disable(gl.STENCIL_TEST);

				// Shadows of the clouds drifting between the camera and the city
				gl.bindVertexArray(g.empty);
				g.disc.use({
					u_m: m,
					u_tone: state.tone,
					u_colour: [0.275, 0.227, 0.173, 0.26],
					u_puck: 0
				});
				const wide = 1584;
				for (const c of CLOUDS) {
					const t = wrap((state.time - c.delay) / c.dur, 1);
					const across = (-0.45 + 1.5 * t + c.w / 200 - 0.5) * wide;
					const ahead = 520 - (c.y / 100) * 1000;
					const r = (c.w / 200) * wide;
					g.disc.set({
						u_c: [RIGHT[0] * across + AHEAD[0] * ahead, RIGHT[1] * across + AHEAD[1] * ahead],
						u_ax: [RIGHT[0] * r, RIGHT[1] * r],
						u_ay: [AHEAD[0] * r * 0.55, AHEAD[1] * r * 0.55]
					});
					gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
				}
				gl.bindVertexArray(null);
			});
		}
	};

	// ------------------------------------------------------------------ city
	const cars = planCars(plan);
	const boats = planBoats(plan);
	const route = points(plan.route);
	const routeTrack = new Track(route);
	const river = points(plan.river);
	const colours = { route: hexRgb('#e0662b') };
	let c: {
		block: Program;
		ribbon: Program;
		disc: Program;
		model: Program;
		blocks: Drawable;
		flow: Drawable[];
		routeRibbon: Drawable;
		cars: Crowd;
		boats: Crowd;
		trees: Crowd;
		birds: Crowd;
		empty: WebGLVertexArrayObject;
	} | null = null;

	const place = (crowd: Crowd, list: Mover[]) => {
		list.forEach((o, i) => {
			const L = o.track.length;
			const s = wrap(o.s + o.v * state.time, L);
			const { p, d } = o.track.at(s);
			const dir: Pt = o.v < 0 ? [-d[0], -d[1]] : d;
			// grows in and out at the ends of its road instead of popping
			const fade = Math.min(1, s / 25, (L - s) / 25);
			crowd.put(
				i,
				[p[0] - dir[1] * o.side, p[1] + dir[0] * o.side],
				0,
				o.scale * Math.max(0, fade),
				dir
			);
		});
		crowd.upload();
	};

	const city: CustomLayerInterface = {
		id: 'hero-city',
		type: 'custom',
		renderingMode: '3d',
		onAdd(_map, context) {
			const gl = context as WebGL2RenderingContext;
			guard(() => {
				const blocks = buildBlocks(plan);
				const models = buildModels();
				const ribbon = (pts: Pt[]) => vertexArray(gl, buildRibbon(pts), RIBBON_STRIDE, [4, 2]);
				const birds = FLOCKS.flatMap((f) => f.birds);
				c = {
					block: new Program(gl, BLOCK_V, BLOCK_F),
					ribbon: new Program(gl, RIBBON_V, RIBBON_F),
					disc: new Program(gl, DISC_V, DISC_F),
					model: new Program(gl, MODEL_V, MODEL_F),
					blocks: vertexArray(gl, blocks.vertices, BLOCK_STRIDE, [4, 4, 4], blocks.indices),
					flow: [-13, -4, 6, 14].map((o) => ribbon(offsetLine(river, o))),
					routeRibbon: ribbon(route),
					cars: new Crowd(gl, models.car, cars.length),
					boats: new Crowd(gl, models.boat, boats.length),
					trees: new Crowd(gl, models.tree, plan.trees.length / 3),
					birds: new Crowd(gl, models.bird, birds.length),
					empty: gl.createVertexArray()!
				};
				cars.forEach((o, i) => c!.cars.paint(i, rgbOf(o.colour)));
				boats.forEach((o, i) => c!.boats.paint(i, rgbOf(o.colour)));
				birds.forEach((_, i) => c!.birds.paint(i, [1, 1, 1], i * 0.21));
				const rand = rng(5);
				for (let i = 0; i < c.trees.n; i++) {
					const [x, y, r] = plan.trees.slice(i * 3, i * 3 + 3);
					// the shadow side of the model points away from the sun
					c.trees.put(i, [x, y], 0, r * 1.45 * (0.85 + rand() * 0.35), away);
					const t = rand();
					c.trees.paint(i, [0.62 + t * 0.12, 0.8 + t * 0.07, 0.56 + t * 0.1]);
				}
				c.trees.upload();
			});
		},
		render(context, args: RenderArgs) {
			const gl = context as WebGL2RenderingContext;
			guard(() => {
				if (!c) return;
				const m = localMatrix(args.modelViewProjectionMatrix, zoom());
				const base = { u_m: m, u_tone: state.tone };
				blend(gl);

				// On the ground first: the current, and the route's moving dots
				gl.disable(gl.DEPTH_TEST);
				c.ribbon.use({ ...base, u_colour: [1, 1, 1, 0.55], u_half: 0.9 });
				c.flow.forEach((r, i) => {
					c!.ribbon.set({ u_dash: [15, 52, state.time * (13 - i * 1.6)] });
					gl.bindVertexArray(r.vao);
					gl.drawArrays(gl.TRIANGLE_STRIP, 0, r.count);
				});
				if (state.route > 0.01) {
					c.ribbon.set({
						u_tone: AS_IS, // the route keeps its own colours at night
						u_colour: [1, 1, 1, state.route],
						u_half: 2,
						u_dash: [2, 33, state.time * 30]
					});
					gl.bindVertexArray(c.routeRibbon.vao);
					gl.drawArrays(gl.TRIANGLE_STRIP, 0, c.routeRibbon.count);
					// back and forth in 10 s, easing at both ends
					const t = wrap(state.time / 10, 2);
					const u = t < 1 ? t : 2 - t;
					const { p } = routeTrack.at(u * u * (3 - 2 * u) * routeTrack.length);
					c.disc.use({ ...base, u_colour: [...colours.route, state.route], u_puck: 1 });
					c.disc.set({ u_c: p, u_ax: [16.5, 0], u_ay: [0, 16.5] });
					gl.bindVertexArray(c.empty);
					gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
				}

				gl.enable(gl.DEPTH_TEST);
				gl.depthFunc(gl.LEQUAL);
				gl.depthMask(true);
				c.model.use({ ...base, u_sun: sun, u_time: state.time, u_dark: state.dark ? 1 : 0 });
				place(c.cars, cars);
				c.cars.draw();
				place(c.boats, boats);
				c.boats.draw();
				c.trees.draw();

				if (state.buildings > 0.004) {
					c.block.use({
						...base,
						...heightUniforms(),
						u_cam: state.eye,
						u_sun: sun,
						u_dark: state.dark ? 1 : 0
					});
					gl.bindVertexArray(c.blocks.vao);
					gl.drawElements(gl.TRIANGLES, c.blocks.count, gl.UNSIGNED_INT, 0);
				}

				let i = 0;
				for (const f of FLOCKS) {
					const t = wrap((state.time - f.start) / FLOCK_SECONDS, 1.3);
					// from over the ground up to height z along the opening view's lines of sight
					const near = 1 - f.z / EYE_UP;
					const x = (f.from[0] + (f.to[0] - f.from[0]) * t) * near;
					const over = f.from[1] + (f.to[1] - f.from[1]) * t + Math.sin(t * 7) * 60;
					const y = (over + EYE_BACK) * near - EYE_BACK;
					const l = Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1]);
					const vx = (f.to[0] - f.from[0]) / l;
					const vy = (f.to[1] - f.from[1]) / l;
					const world = (a: number, b: number): Pt => [
						RIGHT[0] * a + AHEAD[0] * b,
						RIGHT[1] * a + AHEAD[1] * b
					];
					for (const [bx, by, s] of f.birds) {
						const at = world(x + vx * bx - vy * by, y + vy * bx + vx * by);
						c.birds.put(i++, at, f.z, state.time < f.start ? 0 : s, world(vx, vy));
					}
				}
				c.birds.upload();
				c.model.use({});
				c.birds.draw();
				gl.bindVertexArray(null);
			});
		}
	};
	return { ground, city };
}
