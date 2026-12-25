/**
 * The 3D street life of the Jejak map, drawn with three.js inside MapLibre as
 * a custom layer (the pattern from MapLibre's "3D model with three.js"
 * example): roadside trees, street lamps with their pools of light, and cars
 * driving along the main roads. Everything is instanced, so each kind of
 * object is one draw call however many there are.
 *
 * Coordinates are metres east (x) and north (y) of the map's centre, z up.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { trackAt, VIADUCT_HEIGHT, type Ecosystem, type Track } from './ecosystem3d.js';
import { mercatorFrame, type Traffic, type VehicleKind } from './traffic.js';

type LonLat = [number, number];

interface MapLike {
	getZoom(): number;
	getCanvas(): HTMLCanvasElement;
	triggerRepaint(): void;
}

const CAR_COLOURS = [0xd8dce4, 0x1c1f26, 0x8a919c, 0x7a1f24, 0x23395b, 0xe7e2d6, 0x3a3f47];
const TREE_GREENS = [0x1f4d36, 0x2a6145, 0x356f4a, 0x24573e, 0x3f7a52];

/** z-up versions of three.js's y-up primitives */
const upright = <T extends THREE.BufferGeometry>(g: T) => g.rotateX(Math.PI / 2);

/** Vehicle bodies, origin at the middle of the front bumper on the road. */
function carGeometry() {
	const body = new THREE.BoxGeometry(4.4, 1.8, 0.75).translate(-2.2, 0, 0.62);
	const cabin = new THREE.BoxGeometry(2.3, 1.6, 0.62).translate(-2.45, 0, 1.3);
	return mergeGeometries([body, cabin])!;
}
function motoGeometry() {
	const bike = new THREE.BoxGeometry(1.9, 0.35, 0.7).translate(-0.95, 0, 0.55);
	const rider = new THREE.BoxGeometry(0.5, 0.45, 0.75).translate(-1.1, 0, 1.25);
	const head = new THREE.BoxGeometry(0.28, 0.28, 0.28).translate(-1.05, 0, 1.78);
	return mergeGeometries([bike, rider, head])!;
}
function busGeometry() {
	// TransJakarta: a long single-deck bus
	const body = new THREE.BoxGeometry(12, 2.5, 2.9).translate(-6, 0, 1.75);
	return body;
}

/** One carriage, origin at the middle of its front on the rails. */
function carriageGeometry(length: number) {
	const body = new THREE.BoxGeometry(length - 0.8, 2.8, 3.2).translate(-length / 2, 0, 2.1);
	const roof = new THREE.BoxGeometry(length - 2, 2.2, 0.35).translate(-length / 2, 0, 3.85);
	return mergeGeometries([body, roof])!;
}

/** Trains: LRT Jabodebek sets of 6 cars, KRL commuter trains of 10. */
const TRAIN: Record<Track['kind'], { cars: number; len: number; speed: number; colour: number }> = {
	light_rail: { cars: 6, len: 18, speed: 14, colour: 0xd9dde3 },
	rail: { cars: 10, len: 20, speed: 16, colour: 0xc7ccd2 }
};
const VEHICLE_COLOURS: Record<VehicleKind, number[]> = {
	car: CAR_COLOURS,
	moto: [0x1c1f26, 0x8a919c, 0x7a1f24, 0x2b2f36],
	bus: [0x1d4f9c, 0x2a5fb0]
};

/** A soft round glow texture for the lamps' pools of light on the street. */
function glowTexture(rgb = '255,200,130') {
	const c = document.createElement('canvas');
	c.width = c.height = 64;
	const g = c.getContext('2d')!;
	const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
	grad.addColorStop(0, `rgba(${rgb},0.9)`);
	grad.addColorStop(0.45, `rgba(${rgb},0.35)`);
	grad.addColorStop(1, `rgba(${rgb},0)`);
	g.fillStyle = grad;
	g.fillRect(0, 0, 64, 64);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

export function createCity3dLayer(
	id: string,
	eco: Ecosystem,
	traffic: Traffic | null,
	centre: LonLat,
	opts: { minZoom: number }
) {
	const frame = mercatorFrame(centre);
	let map: MapLike | null = null;
	let renderer: THREE.WebGLRenderer | null = null;
	const scene = new THREE.Scene();
	const camera = new THREE.Camera();
	const local = new THREE.Matrix4().compose(
		new THREE.Vector3(frame.x, frame.y, 0),
		new THREE.Quaternion(),
		// north is up the screen, mercator y grows southwards
		new THREE.Vector3(frame.perMetre, -frame.perMetre, frame.perMetre)
	);
	const projection = new THREE.Matrix4();
	const disposables: { dispose(): void }[] = [];
	const vehicles: Partial<Record<VehicleKind, THREE.InstancedMesh>> = {};
	const trainMeshes: { track: Track; mesh: THREE.InstancedMesh; s: number; dir: number }[] = [];
	let roofLights: THREE.InstancedMesh | null = null;
	let roofGlow: THREE.Points | null = null;
	let last = 0;
	let clock = 0;

	const m4 = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const zAxis = new THREE.Vector3(0, 0, 1);
	const pos = new THREE.Vector3();
	const scl = new THREE.Vector3();
	const colour = new THREE.Color();

	function build() {
		// moonlit night: cool sky light, a soft moon from the north-east
		scene.add(new THREE.HemisphereLight(0x9fb4ff, 0x141a28, 2.2));
		const moon = new THREE.DirectionalLight(0xc8d6ff, 1.6);
		moon.position.set(0.4, 0.6, 1);
		scene.add(moon);

		// Trees: a trunk and a faceted canopy, both instanced
		const trunkGeo = upright(new THREE.CylinderGeometry(0.16, 0.24, 1, 6)).translate(0, 0, 0.5);
		const crownGeo = new THREE.IcosahedronGeometry(1, 1);
		const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4a3a2c });
		const crownMat = new THREE.MeshLambertMaterial({ flatShading: true });
		disposables.push(trunkGeo, crownGeo, trunkMat, crownMat);
		const n = eco.trees.length;
		if (n) {
			const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, n);
			const crowns = new THREE.InstancedMesh(crownGeo, crownMat, n);
			eco.trees.forEach((t, i) => {
				q.setFromAxisAngle(zAxis, t.rot);
				const trunkH = t.h * 0.45;
				m4.compose(pos.set(t.x, t.y, 0), q, scl.set(1, 1, trunkH));
				trunks.setMatrixAt(i, m4);
				m4.compose(pos.set(t.x, t.y, trunkH + t.r * 0.75), q, scl.set(t.r, t.r * 0.9, t.r * 0.85));
				crowns.setMatrixAt(i, m4);
				crowns.setColorAt(i, colour.set(TREE_GREENS[Math.floor(t.tint * TREE_GREENS.length)]));
			});
			scene.add(trunks, crowns);
		}

		// Street lamps: pole, arm and a glowing head, plus a pool of light on the road
		if (eco.lamps.length) {
			const pole = upright(new THREE.CylinderGeometry(0.09, 0.13, 9, 6)).translate(0, 0, 4.5);
			const arm = new THREE.BoxGeometry(2.4, 0.12, 0.12).translate(1.2, 0, 8.9);
			const poleGeo = mergeGeometries([pole, arm])!;
			const headGeo = new THREE.BoxGeometry(0.9, 0.35, 0.18).translate(2.2, 0, 8.75);
			const poolGeo = new THREE.PlaneGeometry(1, 1);
			const poleMat = new THREE.MeshLambertMaterial({ color: 0x5b6472 });
			const headMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0 });
			const tex = glowTexture();
			const poolMat = new THREE.MeshBasicMaterial({
				map: tex,
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending
			});
			disposables.push(pole, arm, poleGeo, headGeo, poolGeo, poleMat, headMat, poolMat, tex);
			const k = eco.lamps.length;
			const poles = new THREE.InstancedMesh(poleGeo, poleMat, k);
			const heads = new THREE.InstancedMesh(headGeo, headMat, k);
			const pools = new THREE.InstancedMesh(poolGeo, poolMat, k);
			eco.lamps.forEach((l, i) => {
				q.setFromAxisAngle(zAxis, l.face);
				m4.compose(pos.set(l.x, l.y, 0), q, scl.set(1, 1, 1));
				poles.setMatrixAt(i, m4);
				heads.setMatrixAt(i, m4);
				const px = l.x + Math.cos(l.face) * 2.2;
				const py = l.y + Math.sin(l.face) * 2.2;
				m4.compose(pos.set(px, py, 0.25), q.identity(), scl.set(16, 16, 1));
				pools.setMatrixAt(i, m4);
			});
			pools.renderOrder = 1;
			scene.add(poles, heads, pools);
		}

		// Vehicles: cars, motorbikes with riders and TransJakarta buses, moved every frame
		if (traffic) {
			const all = traffic.streaks();
			const geos: Record<VehicleKind, THREE.BufferGeometry> = {
				car: carGeometry(),
				moto: motoGeometry(),
				bus: busGeometry()
			};
			const mat = new THREE.MeshLambertMaterial();
			disposables.push(mat, ...Object.values(geos));
			for (const kind of ['car', 'moto', 'bus'] as VehicleKind[]) {
				const count = all.filter((c) => c.kind === kind).length;
				if (!count) continue;
				const mesh = new THREE.InstancedMesh(geos[kind], mat, count);
				mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
				const palette = VEHICLE_COLOURS[kind];
				for (let i = 0; i < count; i++)
					mesh.setColorAt(i, colour.set(palette[(i * 7919) % palette.length]));
				mesh.frustumCulled = false;
				vehicles[kind] = mesh;
				scene.add(mesh);
			}
		}

		// Railways: the LRT viaduct (deck and piers) and trains on every track
		const concrete = new THREE.MeshLambertMaterial({ color: 0x6f7784 });
		disposables.push(concrete);
		const deckSegs: { x: number; y: number; z: number; len: number; rot: number }[] = [];
		const piers: { x: number; y: number }[] = [];
		for (const t of eco.tracks) {
			let nextPier = 0;
			for (let i = 1; i < t.pts.length; i++) {
				const a = t.pts[i - 1];
				const b = t.pts[i];
				const len = t.along[i] - t.along[i - 1];
				if (len < 0.5 || (a[2] < 1 && b[2] < 1)) continue;
				deckSegs.push({
					x: (a[0] + b[0]) / 2,
					y: (a[1] + b[1]) / 2,
					z: (a[2] + b[2]) / 2,
					len,
					rot: Math.atan2(b[1] - a[1], b[0] - a[0])
				});
				if (a[2] >= VIADUCT_HEIGHT - 0.5 && b[2] >= VIADUCT_HEIGHT - 0.5) {
					for (let d = Math.max(nextPier, t.along[i - 1]); d < t.along[i]; d += 32) {
						const k = (d - t.along[i - 1]) / len;
						piers.push({ x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k });
						nextPier = d + 32;
					}
				}
			}
		}
		if (deckSegs.length) {
			const deckGeo = new THREE.BoxGeometry(1, 5.2, 1.1).translate(0, 0, -0.65);
			disposables.push(deckGeo);
			const deck = new THREE.InstancedMesh(deckGeo, concrete, deckSegs.length);
			deckSegs.forEach((d, i) => {
				q.setFromAxisAngle(zAxis, d.rot);
				m4.compose(pos.set(d.x, d.y, d.z), q, scl.set(d.len + 0.3, 1, 1));
				deck.setMatrixAt(i, m4);
			});
			scene.add(deck);
		}
		if (piers.length) {
			const pierGeo = upright(new THREE.CylinderGeometry(0.9, 1.1, 1, 8)).translate(0, 0, 0.5);
			disposables.push(pierGeo);
			const pierMesh = new THREE.InstancedMesh(pierGeo, concrete, piers.length);
			piers.forEach((p, i) => {
				m4.compose(pos.set(p.x, p.y, 0), q.identity(), scl.set(1, 1, VIADUCT_HEIGHT - 1.2));
				pierMesh.setMatrixAt(i, m4);
			});
			scene.add(pierMesh);
		}
		// one train on each track of 600 m or more, two on long ones
		const windowsMat = new THREE.MeshLambertMaterial({
			emissive: 0x8fa6c8,
			emissiveIntensity: 0.25
		});
		disposables.push(windowsMat);
		eco.tracks.forEach((t, ti) => {
			if (t.length < 600) return;
			const spec = TRAIN[t.kind];
			const geo = carriageGeometry(spec.len);
			disposables.push(geo);
			const n = t.length > 2500 ? 2 : 1;
			for (let k = 0; k < n; k++) {
				const mesh = new THREE.InstancedMesh(geo, windowsMat, spec.cars);
				for (let c = 0; c < spec.cars; c++) mesh.setColorAt(c, colour.set(spec.colour));
				mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
				mesh.frustumCulled = false;
				scene.add(mesh);
				trainMeshes.push({
					track: t,
					mesh,
					s: ((ti * 0.37 + k * 0.5) % 1) * t.length,
					dir: k % 2 ? -1 : 1
				});
			}
		});

		// Red aviation lights blinking on the tallest towers: a small bulb and a halo
		// that keeps its size on screen (points), so it reads from far away
		if (eco.roofLights.length) {
			const n = eco.roofLights.length;
			const bulbGeo = new THREE.SphereGeometry(0.9, 8, 6);
			const bulbMat = new THREE.MeshBasicMaterial({ color: 0xff2a1f });
			const tex = glowTexture('255,70,50');
			const haloGeo = new THREE.BufferGeometry();
			haloGeo.setAttribute(
				'position',
				new THREE.Float32BufferAttribute(
					eco.roofLights.flatMap((l) => [l.x, l.y, l.z]),
					3
				)
			);
			haloGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
			const haloMat = new THREE.PointsMaterial({
				map: tex,
				size: 22,
				sizeAttenuation: false,
				vertexColors: true,
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending
			});
			disposables.push(bulbGeo, bulbMat, haloGeo, haloMat, tex);
			roofLights = new THREE.InstancedMesh(bulbGeo, bulbMat, n);
			eco.roofLights.forEach((l, i) => {
				m4.compose(pos.set(l.x, l.y, l.z), q.identity(), scl.setScalar(1));
				roofLights!.setMatrixAt(i, m4);
			});
			roofGlow = new THREE.Points(haloGeo, haloMat);
			roofGlow.frustumCulled = false;
			roofGlow.renderOrder = 2;
			scene.add(roofLights, roofGlow);
		}

		// Warm halos on the street lamps' heads, the same way
		if (eco.lamps.length) {
			const tex = glowTexture('255,205,140');
			const geo = new THREE.BufferGeometry();
			geo.setAttribute(
				'position',
				new THREE.Float32BufferAttribute(
					eco.lamps.flatMap((l) => [
						l.x + Math.cos(l.face) * 2.2,
						l.y + Math.sin(l.face) * 2.2,
						8.6
					]),
					3
				)
			);
			const mat = new THREE.PointsMaterial({
				map: tex,
				color: 0xffd9a0,
				size: 9,
				sizeAttenuation: false,
				transparent: true,
				opacity: 0.85,
				depthWrite: false,
				blending: THREE.AdditiveBlending
			});
			disposables.push(geo, mat, tex);
			const halos = new THREE.Points(geo, mat);
			halos.frustumCulled = false;
			halos.renderOrder = 2;
			scene.add(halos);
		}
	}

	/** Trains glide along their track and turn back at its ends. */
	function moveTrains(dt: number) {
		for (const t of trainMeshes) {
			const spec = TRAIN[t.track.kind];
			const total = spec.cars * spec.len;
			t.s += t.dir * spec.speed * dt;
			if (t.s > t.track.length) {
				t.s = t.track.length;
				t.dir = -1;
			} else if (t.s < total) {
				t.s = total;
				t.dir = 1;
			}
			for (let c = 0; c < spec.cars; c++) {
				// cars follow the head along the track, whichever way it runs
				const front = t.dir > 0 ? t.s - c * spec.len : t.s - total + (c + 1) * spec.len;
				const p = trackAt(t.track, front);
				const heading = p.heading + (t.dir > 0 ? 0 : Math.PI);
				q.setFromAxisAngle(zAxis, heading);
				m4.compose(pos.set(p.x, p.y, p.z), q, scl.set(1, 1, 1));
				t.mesh.setMatrixAt(c, m4);
			}
			t.mesh.instanceMatrix.needsUpdate = true;
		}
	}

	/** Aviation lights: a short bright flash every 1.5 s, each tower in its own rhythm. */
	function blink() {
		if (!roofGlow) return;
		const col = roofGlow.geometry.getAttribute('color') as THREE.BufferAttribute;
		eco.roofLights.forEach((l, i) => {
			const t = (clock / 1.5 + l.phase) % 1;
			const v = t < 0.3 ? 1 : 0.12;
			col.setXYZ(i, v, v, v);
		});
		col.needsUpdate = true;
	}

	function moveCars() {
		if (!traffic) return;
		const index: Record<VehicleKind, number> = { car: 0, moto: 0, bus: 0 };
		for (const c of traffic.streaks()) {
			const mesh = vehicles[c.kind];
			if (!mesh) continue;
			// the light streak starts at the front bumper, where the body's origin is
			q.setFromAxisAngle(zAxis, Math.atan2(c.dy, c.dx));
			m4.compose(pos.set(c.x, c.y, 0), q, scl.set(1, 1, 1));
			mesh.setMatrixAt(index[c.kind]++, m4);
		}
		for (const mesh of Object.values(vehicles)) mesh.instanceMatrix.needsUpdate = true;
	}

	return {
		id,
		type: 'custom' as const,
		renderingMode: '3d' as const,
		onAdd(m: MapLike, gl: WebGLRenderingContext) {
			map = m;
			renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
			renderer.autoClear = false;
			build();
		},
		onRemove() {
			for (const d of disposables) d.dispose();
			renderer?.dispose();
			renderer = null;
			map = null;
		},
		render(
			_gl: WebGLRenderingContext,
			args: { defaultProjectionData: { mainMatrix: ArrayLike<number> } }
		) {
			if (!map || !renderer || map.getZoom() < opts.minZoom) return;
			const now = performance.now();
			const dt = last ? Math.min((now - last) / 1000, 0.25) : 0;
			last = now;
			clock += dt;
			moveCars();
			moveTrains(dt);
			blink();
			projection.fromArray(args.defaultProjectionData.mainMatrix as number[]).multiply(local);
			camera.projectionMatrix.copy(projection);
			camera.projectionMatrixInverse.copy(projection).invert();
			renderer.resetState();
			renderer.render(scene, camera);
			map.triggerRepaint();
		}
	};
}
