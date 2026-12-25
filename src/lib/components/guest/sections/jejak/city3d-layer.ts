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
import type { Ecosystem } from './ecosystem3d.js';
import { mercatorFrame, type Traffic } from './traffic.js';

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

function carGeometry() {
	const body = new THREE.BoxGeometry(4.4, 1.8, 0.75).translate(0, 0, 0.62);
	const cabin = new THREE.BoxGeometry(2.3, 1.6, 0.62).translate(-0.25, 0, 1.3);
	return mergeGeometries([body, cabin])!;
}

/** A soft round glow texture for the lamps' pools of light on the street. */
function glowTexture() {
	const c = document.createElement('canvas');
	c.width = c.height = 64;
	const g = c.getContext('2d')!;
	const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
	grad.addColorStop(0, 'rgba(255,214,150,0.9)');
	grad.addColorStop(0.45, 'rgba(255,190,120,0.35)');
	grad.addColorStop(1, 'rgba(255,170,100,0)');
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
	let cars: THREE.InstancedMesh | null = null;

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

		// Cars: simple bodies with a cabin, moved along the roads every frame
		if (traffic) {
			const count = traffic.streaks().length;
			const geo = carGeometry();
			const mat = new THREE.MeshLambertMaterial();
			disposables.push(geo, mat);
			cars = new THREE.InstancedMesh(geo, mat, count);
			cars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
			for (let i = 0; i < count; i++)
				cars.setColorAt(i, colour.set(CAR_COLOURS[(i * 7919) % CAR_COLOURS.length]));
			cars.frustumCulled = false;
			scene.add(cars);
		}
	}

	function moveCars() {
		if (!cars || !traffic) return;
		const streaks = traffic.streaks();
		for (let i = 0; i < streaks.length; i++) {
			const c = streaks[i];
			// the streak starts at the car's front bumper
			q.setFromAxisAngle(zAxis, Math.atan2(c.dy, c.dx));
			m4.compose(pos.set(c.x - c.dx * 2.2, c.y - c.dy * 2.2, 0), q, scl.set(1, 1, 1));
			cars.setMatrixAt(i, m4);
		}
		cars.instanceMatrix.needsUpdate = true;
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
			moveCars();
			projection.fromArray(args.defaultProjectionData.mainMatrix as number[]).multiply(local);
			camera.projectionMatrix.copy(projection);
			camera.projectionMatrixInverse.copy(projection).invert();
			renderer.resetState();
			renderer.render(scene, camera);
			if (traffic) map.triggerRepaint();
		}
	};
}
