<script module lang="ts">
	export type GlobeStatus = 'loading' | 'ready' | 'basic' | 'error';
</script>

<script lang="ts">
	/**
	 * Cesium 3D map of Purwakarta for the Jejak guestbook: highlighted places
	 * (introduction to the town), visitor notes as dots with balloons that make
	 * room for each other (see placeNoteBalloons), and picking a
	 * point for a new note. Nothing here reads the visitor's location.
	 *
	 * With a Cesium ion token: world terrain + OSM 3D buildings. Without one (or
	 * if ion fails): the same map on a flat globe without buildings.
	 */
	import { onMount } from 'svelte';
	import type { Footprint } from '#lib/types.js';
	import { loadCesium, type CesiumNS } from './cesium-loader.js';
	import { createEcosystem, type Ecosystem } from './ecosystem.js';
	import { pathAlongRoads, removeLoops, resample } from './road-path.js';
	import type { JejakRoad } from '#lib/types.js';
	import {
		LANDMARKS,
		LANDMARK_ICONS,
		JEJAK_CENTER,
		ROUTE,
		TOUR_SPEED,
		TOUR_CLEARANCE,
		TOUR_STREET_ALTITUDE,
		TOUR_FALLBACK_ALTITUDE,
		formatCoords
	} from './landmarks.js';

	let {
		footprints,
		token,
		locale,
		label,
		dateFmt,
		cover = () => [],
		placing = false,
		draft = null,
		selectedId = null,
		onPick,
		onSelect,
		onStatus,
		onTour
	}: {
		footprints: Footprint[];
		token: string;
		locale: 'id' | 'en';
		label: string;
		/** formats a note's date (notes are anonymous: no names are shown) */
		dateFmt: Intl.DateTimeFormat;
		/** screen boxes [x, y, w, h] (map pixels) covered by page UI, e.g. the side panel */
		cover?: () => [number, number, number, number][];
		placing?: boolean;
		draft?: { lon: number; lat: number } | null;
		selectedId?: string | null;
		onPick: (lon: number, lat: number) => void;
		onSelect: (id: string | null) => void;
		onStatus: (status: GlobeStatus) => void;
		/** the flythrough started (true) or ended (false) */
		onTour?: (touring: boolean) => void;
	} = $props();

	/** resting view: close in, so only the streets around the centre are drawn */
	const RANGE = 800;
	const PITCH_DEG = -22; // low enough to see the towers stand up
	const ORBIT_DEG_PER_SEC = 1.5;
	const RESUME_AFTER_MS = 6000;
	const LABEL_FADE = [2600, 4200] as const;
	/** notes show their balloon up to this camera distance (m), fading from the first */
	const NOTE_FADE = [3800, 6000] as const;
	/** at most this many note balloons at once; the rest show as dots until you zoom in */
	const MAX_NOTE_BALLOONS = 40;
	/** the flythrough looks this far ahead (m) and this much lower (m) */
	const LOOK_AHEAD = 150;
	const LOOK_DROP = 14;
	/** road kinds the flythrough follows */
	/** strongest radial "speed" blur, as a share of the distance to the frame's centre */
	const MAX_SPEED_BLUR = 0.02;
	/** night look: the map's own colours */
	const NIGHT_BG = '#070b14';
	/** the flythrough plays by itself once per browser session */
	const TOUR_SEEN_KEY = 'jejak-tour-seen';

	let container: HTMLDivElement;
	let labelEls: HTMLDivElement[] = $state([]);
	/** note balloons by footprint id */
	let noteEls: Record<string, HTMLDivElement> = $state({});
	let ready = $state(false);
	let activeLandmark = $state<string | null>(null);
	/** [lon, lat] of each highlighted place, for its label */
	let landmarkCentres = $state<[number, number][]>([]);

	let C: CesiumNS;
	let viewer: CesiumNS;
	let notes: CesiumNS;
	let draftEntity: CesiumNS = null;
	let anchors: CesiumNS[] = [];
	let groundOffset = 0;
	let hasTerrain = false;
	let orbiting = false;
	let heading = 0;
	let resumeTimer: ReturnType<typeof setTimeout> | undefined;
	/** what the camera circles: the town centre (home) or a flythrough stop */
	let target: CesiumNS;
	let home: CesiumNS;
	let orbitPitch = 0;
	let orbitRange = RANGE;
	/** photo-textured 3D tiles (Google, via Cesium ion) are shown instead of the globe */
	let photoreal = false;
	/** the 3D city tileset (photo tiles or OSM buildings) */
	let cityTiles: CesiumNS = null;
	/** OSM towers drawn over the flat photo tiles (they're not the street) */
	let towers: CesiumNS = null;
	/** Cesium World Terrain, the trustworthy ground height under the route */
	let worldTerrain: CesiumNS = null;
	/** how the last route was built (shown only through the ?jejakdebug hook) */
	let routeInfo: Record<string, unknown> = {};
	/**
	 * Flythrough: the glide path sampled into points with their distance along
	 * the path and the highlighted place near each, built once the 3D city is
	 * loaded (its roof heights set the camera height).
	 */
	type Route = { at: CesiumNS[]; along: number[]; total: number; near: (string | null)[] };
	let route: Route | null = null;
	let routeReady: Promise<void> | null = null;
	let touring = false;
	let travelled = 0;
	let tourTime = 0;
	/** 0..1, drives the speed blur post effect */
	let speed = 0;
	let ecosystem: Ecosystem | null = null;

	const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

	const css = (name: string, fallback: string) =>
		getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

	const svgUri = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
	const pinImage = (fill: string) =>
		svgUri(
			`<svg xmlns="http://www.w3.org/2000/svg" width="30" height="40" viewBox="0 0 30 40"><path d="M15 1C7.3 1 1 7.1 1 14.7 1 25 15 39 15 39s14-14 14-24.3C29 7.1 22.7 1 15 1z" fill="${fill}" stroke="#fff" stroke-width="2.5"/><circle cx="15" cy="15" r="5" fill="#fff"/></svg>`
		);

	/** Measured [width, height] of balloons and place labels (sizes don't change as they move). */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain cache read per frame, not UI state
	const sizes = new Map<string, [number, number]>();
	const sizeOf = (key: string, el: HTMLElement): [number, number] => {
		let s = sizes.get(key);
		if (!s) {
			s = [el.offsetWidth, el.offsetHeight];
			sizes.set(key, s);
		}
		return s;
	};
	$effect(() => {
		void selectedId; // the selected balloon shows the full message
		void footprints;
		sizes.clear();
	});

	/** World position of each note, at ground height once the terrain is known. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain cache read per frame, not UI state
	const noteAnchors = new Map<string, { at: CesiumNS; grounded: boolean }>();
	function noteAnchor(f: Footprint) {
		let a = noteAnchors.get(f.id);
		if (!a || !a.grounded) {
			let h: number | undefined = 0;
			const carto = C.Cartographic.fromDegrees(f.lon, f.lat);
			if (photoreal) h = viewer.scene.sampleHeight(carto);
			else if (hasTerrain) h = viewer.scene.globe.getHeight(carto);
			a = {
				at: C.Cartesian3.fromDegrees(f.lon, f.lat, (h ?? groundOffset) + 2),
				grounded: !hasTerrain || h !== undefined
			};
			noteAnchors.set(f.id, a);
		}
		return a.at;
	}

	function lock() {
		viewer.camera.lookAt(target, new C.HeadingPitchRange(heading, orbitPitch, orbitRange));
	}

	function orbitHome() {
		target = home;
		orbitPitch = C.Math.toRadians(PITCH_DEG);
		orbitRange = RANGE;
	}

	function pauseOrbit() {
		if (!viewer) return;
		if (touring) endTour();
		orbiting = false;
		clearTimeout(resumeTimer);
		viewer.camera.lookAtTransform(C.Matrix4.IDENTITY);
	}

	/** Stop the flythrough where it is; the slow orbit of the centre resumes later. */
	function endTour() {
		touring = false;
		speed = 0;
		viewer.camera.cancelFlight();
		activeLandmark = null;
		orbitHome();
		onTour?.(false);
		viewer.scene.requestRender();
	}

	/**
	 * Flythrough: the camera glides low over the rooftops along ROUTE (Sudirman,
	 * Semanggi, Gatot Subroto, Mega Kuningan, Rasuna Said), looking ahead, then
	 * returns to the centre and its slow orbit. Any input from the visitor
	 * (drag, zoom, a click on a note) ends it.
	 */
	export function startTour() {
		if (!ready || !routeReady) return;
		pauseOrbit();
		if (selectedId) onSelect(null);
		touring = true;
		onTour?.(true);
		void routeReady.then(() => {
			if (!touring || !route) return;
			travelled = 0;
			tourTime = 0;
			if (reducedMotion()) {
				// No gliding: show the route's last view, then go home.
				finishTour();
				return;
			}
			// Ease into the start of the route, then glide (see glideStep).
			const start = route.at[0];
			const [dir, up] = lookAt(0);
			viewer.camera.flyTo({
				destination: start,
				orientation: { direction: dir, up },
				duration: 2.6,
				easingFunction: C.EasingFunction.QUADRATIC_IN_OUT,
				complete: () => {
					// Let the street at the start load (up to 20 s), then glide
					const city = cityTiles;
					const t0 = performance.now();
					const wait = () => {
						if (!touring) return;
						if (!city || city.tilesLoaded || performance.now() - t0 > 20000) {
							tourTime = 0.0001;
							return;
						}
						setTimeout(wait, 150);
					};
					wait();
				}
			});
		});
	}

	export function stopTour() {
		if (!touring) return;
		pauseOrbit();
		scheduleResume();
	}

	function finishTour() {
		const still = reducedMotion();
		endTour();
		viewer.camera.flyToBoundingSphere(new C.BoundingSphere(home, 60), {
			offset: new C.HeadingPitchRange(viewer.camera.heading, orbitPitch, RANGE),
			duration: still ? 0 : 3.5,
			easingFunction: C.EasingFunction.QUADRATIC_IN_OUT,
			complete: () => {
				if (touring || placing || selectedId) return;
				heading = viewer.camera.heading;
				lock();
				orbiting = !still;
			}
		});
	}

	/** Position on the route `d` metres from its start (clamped). */
	function routeAt(d: number, out: CesiumNS) {
		const r = route as Route;
		if (d <= 0) return C.Cartesian3.clone(r.at[0], out);
		const last = r.at.length - 1;
		if (d >= r.total) {
			// past the end: carry on in the direction of the last segment
			const dir = C.Cartesian3.subtract(r.at[last], r.at[last - 1], new C.Cartesian3());
			C.Cartesian3.normalize(dir, dir);
			return C.Cartesian3.add(
				r.at[last],
				C.Cartesian3.multiplyByScalar(dir, d - r.total, dir),
				out
			);
		}
		let lo = 0;
		let hi = last;
		while (hi - lo > 1) {
			const mid = (lo + hi) >> 1;
			if (r.along[mid] <= d) lo = mid;
			else hi = mid;
		}
		const t = (d - r.along[lo]) / Math.max(1e-6, r.along[hi] - r.along[lo]);
		return C.Cartesian3.lerp(r.at[lo], r.at[hi], t, out);
	}

	const scratchA = { pos: null as CesiumNS, ahead: null as CesiumNS };
	/** Camera direction and up vector at `d` metres along the route: ahead and a little down. */
	function lookAt(d: number): [CesiumNS, CesiumNS] {
		scratchA.pos = routeAt(d, scratchA.pos ?? new C.Cartesian3());
		scratchA.ahead = routeAt(d + LOOK_AHEAD, scratchA.ahead ?? new C.Cartesian3());
		const ahead = C.Cartographic.fromCartesian(scratchA.ahead);
		const lowered = C.Cartesian3.fromRadians(
			ahead.longitude,
			ahead.latitude,
			ahead.height - LOOK_DROP
		);
		const dir = C.Cartesian3.normalize(
			C.Cartesian3.subtract(lowered, scratchA.pos, new C.Cartesian3()),
			new C.Cartesian3()
		);
		const normal = C.Ellipsoid.WGS84.geodeticSurfaceNormal(scratchA.pos, new C.Cartesian3());
		const right = C.Cartesian3.normalize(
			C.Cartesian3.cross(dir, normal, new C.Cartesian3()),
			new C.Cartesian3()
		);
		const up = C.Cartesian3.cross(right, dir, new C.Cartesian3());
		return [dir, up];
	}

	/** One frame of the glide: speed up at the start, slow down near the end. */
	// Render fewer pixels when the frame rate drops (photo city plus towers is
	// heavy on a laptop GPU), and more again when there is room.
	let fpsFrames = 0;
	let fpsSince = 0;
	function fitResolution(now: number) {
		fpsFrames++;
		if (!fpsSince) fpsSince = now;
		if (now - fpsSince < 2000) return;
		const fps = (fpsFrames * 1000) / (now - fpsSince);
		fpsFrames = 0;
		fpsSince = now;
		if (document.hidden || !(touring || orbiting)) return;
		const scale = viewer.resolutionScale;
		if (fps < 20 && scale > 0.6) viewer.resolutionScale = Math.max(0.6, scale - 0.1);
		else if (fps > 40 && scale < 1) viewer.resolutionScale = Math.min(1, scale + 0.1);
	}

	function glideStep(dt: number) {
		if (!route || tourTime <= 0) return;
		tourTime += dt;
		const left = route.total - travelled;
		const ramp = Math.min(1, tourTime / 2.5, Math.max(0.12, left / (TOUR_SPEED * 1.6)));
		travelled += TOUR_SPEED * ramp * dt;
		speed = ramp;
		if (travelled >= route.total) {
			finishTour();
			return;
		}
		const [direction, up] = lookAt(travelled);
		viewer.camera.setView({ destination: scratchA.pos, orientation: { direction, up } });
		const i = Math.min(
			route.near.length - 1,
			Math.round((travelled / route.total) * (route.near.length - 1))
		);
		if (activeLandmark !== route.near[i]) activeLandmark = route.near[i];
	}

	/**
	 * Samples the route into a smooth glide path. With the streets loaded, the
	 * path follows the main roads themselves (shortest way between waypoints) at TOUR_STREET_ALTITUDE,
	 * rising TOUR_CLEARANCE over anything taller under it (a flyover, a roof
	 * where the snap missed). Without them: over the rooftops, or at
	 * TOUR_FALLBACK_ALTITUDE where roofs can't be read either.
	 */
	/** Builds `route`; returns the street surface height (m) measured on the 3D city, if any. */
	async function buildRoute(
		scene: CesiumNS,
		ground: number[],
		city: CesiumNS | null,
		roads: JejakRoad[]
	): Promise<number | null> {
		const n = ROUTE.length;
		const S = 360;
		let lonlat: [number, number][] = [];
		const groundAt: number[] = [];
		const groundFor = (f: number) => {
			const i = Math.min(n - 2, Math.max(0, Math.floor(f)));
			return (ground[i] ?? 0) + ((ground[i + 1] ?? 0) - (ground[i] ?? 0)) * (f - i);
		};
		// Follow the streets themselves between the via points
		const via = ROUTE.map((r, i) => ({ r, i })).filter(({ r }) => r.via);
		const onRoads =
			roads.length && via.length > 1
				? pathAlongRoads(
						via.map(({ r }) => r.point),
						roads
					)
				: null;
		let street = false;
		routeInfo = { roads: roads.length, via: via.length, onRoads: !!onRoads };
		if (onRoads) {
			street = true;
			const line = removeLoops(onRoads.path);
			lonlat = resample(line, S + 1);
			// the terrain height eases from one via point's sample to the next
			const viaGround = via.map(({ i }) => ground[i] ?? 0);
			for (let k = 0; k <= S; k++) {
				const f = (k / S) * (via.length - 1);
				const j = Math.min(via.length - 2, Math.floor(f));
				groundAt.push(viaGround[j] + (viaGround[j + 1] - viaGround[j]) * (f - j));
			}
			// soften the corners between road nodes, staying on the carriageway
			for (let pass = 0; pass < 2; pass++) {
				lonlat = lonlat.map((p, k) => {
					if (k === 0 || k === S) return p;
					let x = 0;
					let y = 0;
					let cnt = 0;
					for (let w = k - 2; w <= k + 2; w++) {
						const q = lonlat[w];
						if (!q) continue;
						x += q[0];
						y += q[1];
						cnt++;
					}
					return [x / cnt, y / cnt] as [number, number];
				});
			}
		} else {
			// no street data: a smooth curve through the waypoints
			const spline = new C.CatmullRomSpline({
				times: ROUTE.map((_, i) => i / (n - 1)),
				points: ROUTE.map((r) => C.Cartesian3.fromDegrees(r.point[0], r.point[1], 0))
			});
			for (let k = 0; k <= S; k++) {
				const t = k / S;
				const c = C.Cartographic.fromCartesian(spline.evaluate(t));
				lonlat.push([C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude)]);
				groundAt.push(groundFor(t * (n - 1)));
			}
		}

		// Heights of whatever stands under the path (road, flyover, roof)
		const STEP = 3;
		let tops: (number | undefined)[] | null = null;
		if (city && scene.sampleHeightSupported) {
			const probes = lonlat
				.filter((_, k) => k % STEP === 0)
				.map(([lon, lat]) => C.Cartographic.fromDegrees(lon, lat));
			const timeout = new Promise<null>((r) => setTimeout(() => r(null), 8000));
			const sampled = await Promise.race([
				scene
					.sampleHeightMostDetailed(probes, towers ? [towers] : [], street ? 14 : 30)
					.catch(() => null),
				timeout
			]);
			if (sampled) tops = (sampled as CesiumNS[]).map((c) => c?.height);
			// While the photo tiles are still coarse (the camera is high up as the
			// page opens) a probe can read a height hundreds of metres off. The
			// streets of Setiabudi lie within a few metres of the terrain model, so
			// drop any reading far from it.
			if (tops && worldTerrain) {
				const terrain = await C.sampleTerrainMostDetailed(
					worldTerrain,
					probes.map((p) => p.clone())
				).catch(() => null);
				if (terrain)
					tops = tops.map((h, i) => {
						const t = terrain[i]?.height;
						return h !== undefined && Number.isFinite(t) && Math.abs(h - t) > 25 ? undefined : h;
					});
			}
		}
		const known = (h: number | undefined): h is number => h !== undefined && Number.isFinite(h);
		routeInfo.street = street;
		routeInfo.tops = tops?.map((h) => (known(h) ? Math.round(h) : null));
		let alt = lonlat.map((_, k) => {
			const j = Math.round(k / STEP);
			let top = -Infinity;
			let low = Infinity;
			for (let w = j - 2; w <= j + 2; w++) {
				const h = tops?.[w];
				if (!known(h)) continue;
				if (Math.abs(w - j) <= 1) top = Math.max(top, h);
				low = Math.min(low, h);
			}
			// On the street: the road surface is the lowest point measured nearby
			// (the photo city's ground can differ from the terrain model by metres).
			const floor = street && Number.isFinite(low) ? low : groundAt[k];
			const base = floor + (street ? TOUR_STREET_ALTITUDE : 90);
			if (!tops) return street ? base : groundAt[k] + TOUR_FALLBACK_ALTITUDE;
			if (!Number.isFinite(top)) return street ? base : base + 200;
			return Math.max(base, top + (street ? TOUR_CLEARANCE : 45));
		});
		// Ease the heights so the camera rises before an obstacle and doesn't bob
		for (let pass = 0; pass < 3; pass++) {
			alt = alt.map((_, k) => {
				let sum = 0;
				let cnt = 0;
				for (let w = k - 6; w <= k + 6; w++) {
					if (w < 0 || w >= alt.length) continue;
					sum += alt[w];
					cnt++;
				}
				return Math.max(alt[k], sum / cnt);
			});
		}

		const at = lonlat.map(([lon, lat], k) => C.Cartesian3.fromDegrees(lon, lat, alt[k]));
		const along = [0];
		for (let k = 1; k < at.length; k++)
			along.push(along[k - 1] + C.Cartesian3.distance(at[k - 1], at[k]));
		const marks = ROUTE.flatMap((r) =>
			r.landmark ? [{ id: r.landmark, at: C.Cartesian3.fromDegrees(r.point[0], r.point[1]) }] : []
		);
		const near = lonlat.map(([lon, lat]) => {
			const flat = C.Cartesian3.fromDegrees(lon, lat, 0);
			const hit = marks.find((m) => C.Cartesian3.distance(m.at, flat) < 500);
			return hit ? hit.id : null;
		});
		route = { at, along, total: along[along.length - 1], near };
		const measured = (tops ?? []).filter(known).sort((a, b) => a - b);
		// a low percentile: the road surface, not the roofs beside it
		return measured.length ? measured[Math.floor(measured.length / 10)] : null;
	}

	/** True the first time this is asked in a browser session (then remembered). */
	function firstVisitThisSession() {
		try {
			if (sessionStorage.getItem(TOUR_SEEN_KEY)) return false;
			sessionStorage.setItem(TOUR_SEEN_KEY, '1');
			return true;
		} catch {
			return false;
		}
	}

	function scheduleResume() {
		clearTimeout(resumeTimer);
		if (reducedMotion()) return;
		resumeTimer = setTimeout(() => {
			if (placing || selectedId || activeLandmark) return;
			heading = viewer.camera.heading;
			orbiting = true;
		}, RESUME_AFTER_MS);
	}

	/** Fly to a point (a note or a place) and stop the orbit. */
	export function flyTo(lon: number, lat: number, range = 520) {
		if (!viewer) return;
		pauseOrbit();
		const centre = C.Cartesian3.fromDegrees(lon, lat, groundOffset);
		viewer.camera.flyToBoundingSphere(new C.BoundingSphere(centre, 60), {
			offset: new C.HeadingPitchRange(viewer.camera.heading, C.Math.toRadians(-35), range),
			duration: 1.4
		});
	}

	/**
	 * Picks the point under the middle of the map, so a note can be placed
	 * without a pointer (keyboard and screen reader users): fly to a place
	 * with its label button, then use the centre.
	 */
	export function pickCentre() {
		if (!viewer) return;
		const canvas = viewer.canvas as HTMLCanvasElement;
		const W = canvas.clientWidth;
		const H = canvas.clientHeight;
		// Middle of the part of the map not hidden by a tall panel (desktop side panel)
		let x0 = 0;
		let x1 = W;
		for (const [x, , w, h] of cover()) {
			if (h < H / 2) continue;
			if (x + w / 2 < W / 2) x0 = Math.max(x0, x + w);
			else x1 = Math.min(x1, x);
		}
		const x = x1 - x0 > 40 ? (x0 + x1) / 2 : W / 2;
		const at = pickLonLat(new C.Cartesian2(x, H / 2));
		if (at) onPick(at[0], at[1]);
	}

	function pickLonLat(position: CesiumNS): [number, number] | null {
		const scene = viewer.scene;
		let cartesian = scene.pickPositionSupported ? scene.pickPosition(position) : undefined;
		if (!cartesian) {
			const ray = viewer.camera.getPickRay(position);
			cartesian = ray && scene.globe.pick(ray, scene);
		}
		if (!cartesian) cartesian = viewer.camera.pickEllipsoid(position, scene.globe.ellipsoid);
		if (!cartesian) return null;
		const c = C.Cartographic.fromCartesian(cartesian);
		return [C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude)];
	}

	function syncNotes() {
		if (!ready) return;
		const primary = C.Color.fromCssColorString(css('--primary', '#2b4c80'));
		const route = C.Color.fromCssColorString(css('--route', '#e0662b'));
		const wanted = new Set(footprints.map((f) => `fp:${f.id}`));
		// Update in place: Cesium doesn't redraw an entity removed and re-added
		// under the same id within one batch.
		for (const e of [...notes.entities.values]) if (!wanted.has(e.id)) notes.entities.remove(e);
		for (const f of footprints) {
			const id = `fp:${f.id}`;
			const selected = f.id === selectedId;
			// A dot marks every note's point; its balloon (HTML, below) shows the text.
			// Both use the same world position, so the dot stays at the foot of the
			// balloon's stem. (Clamping the dot to the ground on its own put it on
			// buildings or on finer terrain than the balloon used, and they drifted apart.)
			const entity =
				notes.entities.getById(id) ??
				notes.entities.add({
					id,
					position: new C.CallbackProperty(() => noteAnchor(f), false),
					point: {
						outlineColor: C.Color.WHITE,
						outlineWidth: 2.5,
						disableDepthTestDistance: Number.POSITIVE_INFINITY
					}
				});
			entity.point.color = selected ? primary : route;
			entity.point.pixelSize = selected ? 12 : 9;
		}
		viewer.scene.requestRender();
	}

	function syncDraft() {
		if (!ready) return;
		if (draftEntity) {
			viewer.entities.remove(draftEntity);
			draftEntity = null;
		}
		if (draft) {
			draftEntity = viewer.entities.add({
				position: C.Cartesian3.fromDegrees(draft.lon, draft.lat, hasTerrain ? 0 : 1),
				billboard: {
					image: pinImage(css('--route', '#e0662b')),
					verticalOrigin: C.VerticalOrigin.BOTTOM,
					heightReference: hasTerrain ? C.HeightReference.CLAMP_TO_GROUND : C.HeightReference.NONE,
					disableDepthTestDistance: Number.POSITIVE_INFINITY,
					scale: 1.2
				}
			});
		}
		viewer.scene.requestRender();
	}

	$effect(() => {
		void footprints;
		void selectedId;
		syncNotes();
	});
	$effect(() => {
		void draft;
		syncDraft();
	});
	$effect(() => {
		if (!ready) return;
		const f = selectedId ? footprints.find((x) => x.id === selectedId) : null;
		if (f) flyTo(f.lon, f.lat);
	});
	$effect(() => {
		if (placing && ready) pauseOrbit();
	});

	function selectLandmark(i: number) {
		const c = C.Cartographic.fromCartesian(anchors[i]);
		flyTo(C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude)); // ends a flythrough
		activeLandmark = LANDMARKS[i].id;
	}

	/**
	 * Night grade for the whole frame (the photo tiles are daylight photos):
	 * dark blue-grey shadows, warm light kept in the brightest surfaces, a soft
	 * vignette, a light bloom, and a radial blur that grows with flying speed.
	 */
	function addNightLook(scene: CesiumNS) {
		scene.postProcessStages.add(
			new C.PostProcessStage({
				name: 'jejak_night',
				fragmentShader: `
					uniform sampler2D colorTexture;
					uniform float exposure;
					uniform vec3 tint;
					uniform float vignette;
					in vec2 v_textureCoordinates;
					void main() {
						vec4 c = texture(colorTexture, v_textureCoordinates);
						float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
						// night: blue tint, a little desaturated, bright roofs compressed
						// (tuned on the Setiabudi photo tiles, 24 Dec 2026)
						vec3 b = mix(vec3(l), c.rgb, 0.7) * tint * exposure;
						b = b / (1.0 + b * 1.4);
						vec3 n = pow(max(b, 0.0), vec3(1.05)) + vec3(0.008, 0.012, 0.028);
						float v = smoothstep(0.95, 0.35, length(v_textureCoordinates - 0.5));
						out_FragColor = vec4(n * mix(1.0 - vignette, 1.0, v), c.a);
					}`,
				uniforms: {
					exposure: 0.75,
					tint: new C.Cartesian3(0.55, 0.68, 1.0),
					vignette: 0.28
				}
			})
		);
		scene.postProcessStages.add(
			new C.PostProcessStage({
				name: 'jejak_speed',
				fragmentShader: `
					uniform sampler2D colorTexture;
					uniform float strength;
					in vec2 v_textureCoordinates;
					void main() {
						vec2 d = v_textureCoordinates - vec2(0.5);
						vec4 sum = vec4(0.0);
						for (int i = 0; i < 10; i++) {
							float t = float(i) / 9.0;
							sum += texture(colorTexture, v_textureCoordinates - d * strength * t);
						}
						out_FragColor = sum / 10.0;
					}`,
				uniforms: { strength: () => speed * MAX_SPEED_BLUR }
			})
		);
		const bloom = scene.postProcessStages.bloom;
		bloom.enabled = true;
		bloom.uniforms.glowOnly = false;
		bloom.uniforms.contrast = 119;
		bloom.uniforms.brightness = -0.55;
		bloom.uniforms.delta = 0.9;
		bloom.uniforms.sigma = 3.0;
		bloom.uniforms.stepSize = 1.0;
	}

	onMount(() => {
		let destroyed = false;
		let handler: CesiumNS;
		const roadsLoading: Promise<JejakRoad[]> = fetch('/api/jejak/roads')
			.then((r) => (r.ok ? r.json() : { roads: [] }))
			.then((j: { roads?: JejakRoad[] }) => (Array.isArray(j.roads) ? j.roads : []))
			.catch(() => []);
		(async () => {
			try {
				C = await loadCesium();
			} catch {
				onStatus('error');
				return;
			}
			if (destroyed) return;

			const hasIon = !!token;
			if (hasIon) C.Ion.defaultAccessToken = token;
			hasTerrain = hasIon;
			// Wait for the terrain itself: sampling heights before it is ready reads the bare ellipsoid (0 m).
			const terrainProvider = hasIon
				? await C.createWorldTerrainAsync().catch(() => undefined)
				: undefined;
			if (hasIon && !terrainProvider) hasTerrain = false;
			worldTerrain = terrainProvider ?? null;
			if (destroyed) return;
			// Night look in both site themes (the flythrough is a city at night):
			// Esri's dark canvas under the 3D city.
			const basemap = 'World_Dark_Gray_Base';
			try {
				viewer = new C.Viewer(container, {
					baseLayer: new C.ImageryLayer(
						new C.UrlTemplateImageryProvider({
							url: `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${basemap}/MapServer/tile/{z}/{y}/{x}`,
							maximumLevel: 16,
							credit: 'Esri, HERE, Garmin, © OpenStreetMap contributors'
						}),
						{ alpha: 0.85 }
					),
					terrainProvider,
					animation: false,
					timeline: false,
					baseLayerPicker: false,
					geocoder: false,
					homeButton: false,
					sceneModePicker: false,
					navigationHelpButton: false,
					fullscreenButton: false,
					infoBox: false,
					selectionIndicator: false,
					// Draw only when something changes (camera, tiles, entities), not
					// 60 times a second: saves GPU and battery while the map is idle.
					requestRenderMode: true,
					maximumRenderTimeChange: Infinity
				});
			} catch {
				onStatus('error');
				return;
			}

			viewer.clock.currentTime = C.JulianDate.fromIso8601('2026-09-01T03:30:00Z'); // midday WIB
			viewer.clock.shouldAnimate = false;
			const scene = viewer.scene;
			const bg = C.Color.fromCssColorString(NIGHT_BG);
			scene.backgroundColor = bg;
			scene.skyBox.show = false;
			scene.sun.show = false;
			scene.moon.show = false;
			scene.skyAtmosphere.show = false;
			scene.globe.showGroundAtmosphere = false;
			scene.globe.baseColor = bg;
			scene.globe.depthTestAgainstTerrain = hasIon;
			// Thicker night haze: hides the far city, and Cesium skips the tiles it hides
			scene.fog.density = 0.0007;
			scene.fog.screenSpaceErrorFactor = 4;
			scene.fog.minimumBrightness = 0.02;
			scene.highDynamicRange = false;
			scene.postProcessStages.fxaa.enabled = true;
			addNightLook(scene);

			const primary = C.Color.fromCssColorString(css('--primary', '#2b4c80'));
			// 3D city: Google's photo-textured tiles through Cesium ion, or Cesium
			// OSM Buildings (plain boxes) if those aren't available to the token.
			let city: CesiumNS = null;
			if (hasIon) {
				try {
					city = await C.createGooglePhotorealistic3DTileset(undefined, {
						showCreditsOnScreen: true,
						// Jakarta's photo tiles are flat ground, so coarser detail barely
						// shows and leaves a laptop far fewer tiles to load and draw
						maximumScreenSpaceError: 32,
						dynamicScreenSpaceError: true,
						// keep loading tiles while the camera glides (default: wait until it stops)
						cullRequestsWhileMoving: false,
						// Jump straight to the detail the view needs instead of loading every
						// level on the way down: about half the tiles before the street shows,
						// and each tile draws as soon as it arrives.
						skipLevelOfDetail: true,
						baseScreenSpaceError: 1024,
						skipScreenSpaceErrorFactor: 16,
						skipLevels: 1,
						immediatelyLoadDesiredLevelOfDetail: false,
						loadSiblings: false
					});
					// Google's tile host speaks HTTP/2-3, so it takes more than Cesium's
					// default 18 requests at a time.
					C.RequestScheduler.requestsByServer['tile.googleapis.com:443'] = 60;
					C.RequestScheduler.maximumRequests = 80;
					scene.primitives.add(city);
					// The photo tiles carry their own ground. Hide the globe: its surface
					// covered the coarse first tiles, so the city stayed black until the
					// street-level tiles arrived (about 35 s on a laptop).
					scene.terrainProvider = new C.EllipsoidTerrainProvider();
					scene.globe.depthTestAgainstTerrain = false;
					scene.globe.show = false;
					// On an AMD laptop (Chrome, D3D11) the photo tiles first draw as bare
					// edges until the scene's shaders are rebuilt; switching the log depth
					// buffer off for one frame and back on rebuilds them.
					const rebuildShaders = () => {
						if (viewer.isDestroyed()) return;
						scene.logarithmicDepthBuffer = false;
						const off = scene.postRender.addEventListener(() => {
							off();
							scene.logarithmicDepthBuffer = true;
							scene.requestRender();
						});
						scene.requestRender();
					};
					city.initialTilesLoaded.addEventListener(rebuildShaders);
					setTimeout(rebuildShaders, 4000);
					photoreal = true;
					// Google's photo tiles of Jakarta are flat (no tower is more than
					// about 15 m above the street), so the towers come from OpenStreetMap
					// footprints with their real heights, drawn as night blocks on top.
					try {
						towers = await C.createOsmBuildingsAsync({
							// plain blocks: a coarser level of detail costs nothing visible
							maximumScreenSpaceError: 24,
							style: new C.Cesium3DTileStyle({
								// the photo already shows the low houses
								show: "${feature['cesium#estimatedHeight']} > 12",
								color: {
									conditions: [
										["${feature['cesium#estimatedHeight']} > 120", "color('#61759f')"],
										["${feature['cesium#estimatedHeight']} > 60", "color('#4f6189')"],
										["${feature['cesium#estimatedHeight']} > 25", "color('#414f72')"],
										['true', "color('#36415e')"]
									]
								}
							})
						});
						scene.primitives.add(towers);
					} catch (error) {
						console.warn('Jejak: OSM towers unavailable', error);
					}
				} catch (error) {
					console.warn('Jejak: photorealistic tiles unavailable, using OSM buildings', error);
					city = null;
				}
				if (!city) {
					try {
						city = await C.createOsmBuildingsAsync({
							style: new C.Cesium3DTileStyle({
								color: {
									conditions: [
										["${feature['cesium#estimatedHeight']} > 90", "color('#33405e')"],
										['true', "color('#1c2333')"]
									]
								}
							})
						});
						scene.primitives.add(city);
					} catch (error) {
						console.error('Jejak: OSM buildings unavailable', error);
					}
				}
			}
			const buildings = !!city;
			cityTiles = city;
			if (destroyed) return;

			// Highlighted places: a dashed ring on the ground in the site's editing style
			// BOTH: on the terrain and on the 3D city (the photo tiles are the ground)
			const TERRAIN = C.ClassificationType.BOTH;
			const centres: [number, number][] = LANDMARKS.map((lm) => {
				const [lon, lat] = lm.point;
				const dLat = lm.radius / 111320;
				const dLon = lm.radius / (111320 * Math.cos(C.Math.toRadians(lat)));
				const circle: number[] = [];
				for (let k = 0; k <= 72; k++) {
					const a = (k / 72) * Math.PI * 2;
					circle.push(lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat);
				}
				viewer.entities.add({
					position: C.Cartesian3.fromDegrees(lon, lat),
					ellipse: {
						semiMajorAxis: lm.radius,
						semiMinorAxis: lm.radius,
						material: primary.withAlpha(0.1),
						classificationType: TERRAIN
					}
				});
				viewer.entities.add({
					polyline: {
						positions: C.Cartesian3.fromDegreesArray(circle),
						width: 2.5,
						clampToGround: true,
						material: new C.PolylineDashMaterialProperty({ color: primary, dashLength: 14 })
					}
				});
				return [lon, lat];
			});

			landmarkCentres = centres;
			const sampleAt: [number, number][] = [
				...centres,
				...ROUTE.map((r) => r.point),
				[JEJAK_CENTER.lon, JEJAK_CENTER.lat]
			];
			let heights: number[] = sampleAt.map(() => 0);
			if (hasIon) {
				const sampled = await C.sampleTerrainMostDetailed(
					terrainProvider,
					sampleAt.map(([lon, lat]) => C.Cartographic.fromDegrees(lon, lat))
				).catch(() => null);
				if (sampled) {
					heights = sampled.map((s: CesiumNS) => s.height ?? 0);
					groundOffset = heights[heights.length - 1] ?? 0;
				}
			}
			anchors = centres.map(([lon, lat], i) =>
				C.Cartesian3.fromDegrees(lon, lat, (heights[i] ?? 0) + 2)
			);
			const routeGround = ROUTE.map((_, i) => heights[centres.length + i] ?? groundOffset);
			// Built in the background: the roof heights need the city's tiles loaded.
			// Streets (OSM, cached by our API): snap the flythrough onto them and
			// generate the street life. The map works without them.
			// (the flythrough waits for them, so give a cold API time to answer)
			const roads = await Promise.race([
				roadsLoading,
				new Promise<JejakRoad[]>((r) => setTimeout(() => r([]), 20000))
			]);
			if (destroyed) return;
			routeReady = buildRoute(scene, routeGround, city, roads)
				.then((street) => {
					if (destroyed || !roads.length || !hasIon) return;
					// Street life on the street surface of the 3D city (or the terrain)
					const h = street ?? groundOffset;
					ecosystem = createEcosystem(C, scene, roads, h + 0.8, reducedMotion());
				})
				.catch((error) => {
					console.error('Jejak: flythrough route unavailable', error);
				});

			// Visitor notes: a dot per note; the text is shown in balloons (below)
			notes = new C.CustomDataSource('jejak');
			await viewer.dataSources.add(notes);

			// Labels for the highlighted places follow the camera. As in Cesium's
			// html-overlays example: placed in preRender (same frame as the globe,
			// no one-frame lag) from canvas coordinates.
			const toWindow = (s: CesiumNS, at: CesiumNS, out: CesiumNS) =>
				s.cartesianToCanvasCoordinates(at, out);
			const scratch = new C.Cartesian2();
			// Terrain arrives coarse first. Once every tile in view has loaded, read
			// the notes' ground height again so dot and balloon sit on the real ground.
			scene.globe.tileLoadProgressEvent.addEventListener((queued: number) => {
				if (queued === 0) noteAnchors.clear();
			});
			scene.preRender.addEventListener(() => {
				const camPos = viewer.camera.positionWC;
				const placeBoxes: [number, number, number, number][] = [];
				anchors.forEach((anchor, i) => {
					const el = labelEls[i];
					if (!el) return;
					const p = toWindow(scene, anchor, scratch);
					const d = C.Cartesian3.distance(camPos, anchor);
					// During the flythrough only the place being passed shows its label
					const passing = touring && LANDMARKS[i].id !== activeLandmark;
					if (!p || d > LABEL_FADE[1] || passing) {
						el.style.visibility = 'hidden';
						return;
					}
					const btn = el.querySelector('.lm-btn') as HTMLElement | null;
					if (btn) {
						const [w, h] = sizeOf(`lm:${i}`, btn);
						placeBoxes.push([p.x - 26, p.y - 30 - h, w, h + 30]);
					}
					const fade = Math.min(
						1,
						Math.max(0, (LABEL_FADE[1] - d) / (LABEL_FADE[1] - LABEL_FADE[0]))
					);
					el.style.visibility = 'visible';
					el.style.opacity = String(fade);
					el.style.transform = `translate3d(${Math.round(p.x)}px,${Math.round(p.y)}px,0)`;
					el.style.zIndex = String(Math.round(10000 - d / 10));
				});
				placeNoteBalloons(camPos, placeBoxes);
			});

			/**
			 * Every note shows its text in a balloon at its point. Balloons that
			 * would cover one already placed (newer notes and the selected one go
			 * first, place labels are respected) wait as dots until the camera
			 * gets close enough for them to fit.
			 */
			const canvas = viewer.canvas;
			const noteScratch = new C.Cartesian2();
			function placeNoteBalloons(camPos: CesiumNS, taken: [number, number, number, number][]) {
				const W = canvas.clientWidth;
				const H = canvas.clientHeight;
				taken.push(...cover());
				const order = selectedId
					? [
							...footprints.filter((f) => f.id === selectedId),
							...footprints.filter((f) => f.id !== selectedId)
						]
					: footprints;
				let shown = 0;
				for (const f of order) {
					const el = noteEls[f.id];
					if (!el) continue;
					const anchor = noteAnchor(f);
					const p = toWindow(scene, anchor, noteScratch);
					const d = C.Cartesian3.distance(camPos, anchor);
					const isSelected = f.id === selectedId;
					const hide = () => {
						el.style.visibility = 'hidden';
					};
					if (!p || p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) {
						hide();
						continue;
					}
					if (!isSelected && (d > NOTE_FADE[1] || shown >= MAX_NOTE_BALLOONS)) {
						hide();
						continue;
					}
					const btn = el.querySelector('.nt-btn') as HTMLElement | null;
					if (!btn) continue;
					const [w, h] = sizeOf(`fp:${f.id}`, btn);
					// The balloon sits above its point, to the right (see .nt-btn) or,
					// if that spot is taken, flipped to the left.
					const free = (box: [number, number, number, number]) =>
						box[0] >= 4 &&
						box[0] + box[2] <= W - 4 &&
						box[1] >= 0 &&
						!taken.some(
							([x, y, bw, bh]) =>
								// 6px of slack: touching edges are fine
								box[0] + 6 < x + bw &&
								box[0] + box[2] - 6 > x &&
								box[1] + 6 < y + bh &&
								box[1] + box[3] - 6 > y
						);
					const right: [number, number, number, number] = [p.x - 18, p.y - 30 - h, w, h + 30];
					const left: [number, number, number, number] = [p.x + 18 - w, p.y - 30 - h, w, h + 30];
					const box = free(right) ? right : free(left) ? left : isSelected ? right : null;
					if (!box) {
						hide();
						continue;
					}
					el.classList.toggle('flip', box === left);
					taken.push(box);
					shown++;
					const fade = isSelected
						? 1
						: Math.min(1, Math.max(0, (NOTE_FADE[1] - d) / (NOTE_FADE[1] - NOTE_FADE[0])));
					el.style.visibility = 'visible';
					el.style.opacity = String(fade);
					el.style.transform = `translate3d(${Math.round(p.x)}px,${Math.round(p.y)}px,0)`;
					el.style.zIndex = String(isSelected ? 20000 : 15000 - shown);
				}
			}

			// Slow orbit around the centre until the visitor takes over
			home = C.Cartesian3.fromDegrees(JEJAK_CENTER.lon, JEJAK_CENTER.lat, groundOffset);
			orbitHome();
			const pitch = orbitPitch;
			heading = C.Math.toRadians(20);
			const still = reducedMotion();
			if (still) {
				lock();
			} else {
				// Arrive like a survey flight: start high over the regency, then
				// descend into the orbit pose before the slow orbit takes over.
				viewer.camera.setView({
					destination: C.Cartesian3.fromDegrees(
						JEJAK_CENTER.lon,
						JEJAK_CENTER.lat - 0.05,
						groundOffset + 3500
					),
					orientation: { heading, pitch: C.Math.toRadians(-62), roll: 0 }
				});
				viewer.camera.flyToBoundingSphere(new C.BoundingSphere(target, 60), {
					offset: new C.HeadingPitchRange(heading, pitch, RANGE),
					duration: 2.8,
					easingFunction: C.EasingFunction.CUBIC_IN_OUT,
					complete: () => {
						if (destroyed || placing || selectedId || touring) return;
						lock();
						if (firstVisitThisSession()) startTour();
						else orbiting = true;
					}
					// cancelled by the visitor's own input: their pointer handler
					// pauses the orbit and schedules its resume
				});
			}
			orbiting = false;
			let last = performance.now();
			scene.preUpdate.addEventListener(() => {
				const t = performance.now();
				// up to 0.25 s a frame: on a slow laptop the glide keeps its pace
				const dt = Math.min((t - last) / 1000, 0.25);
				fitResolution(t);
				last = t;
				if (ecosystem && !document.hidden && (touring || orbiting)) {
					ecosystem.update(dt);
				}
				if (touring) {
					if (!document.hidden) glideStep(dt);
					return;
				}
				if (!orbiting || document.hidden) return;
				heading += C.Math.toRadians(ORBIT_DEG_PER_SEC) * dt;
				lock();
			});

			const ctrl = scene.screenSpaceCameraController;
			ctrl.minimumZoomDistance = 150;
			ctrl.maximumZoomDistance = 5000;
			const userTookOver = () => {
				pauseOrbit();
				scheduleResume();
			};
			for (const ev of ['pointerdown', 'wheel', 'touchstart'])
				viewer.canvas.addEventListener(ev, userTookOver, { passive: true });

			handler = new C.ScreenSpaceEventHandler(viewer.canvas);
			handler.setInputAction((click: CesiumNS) => {
				const picked = scene.pick(click.position);
				const entityId: unknown = picked?.id?.id;
				if (typeof entityId === 'string' && entityId.startsWith('fp:')) {
					onSelect(entityId.slice(3));
					return;
				}
				if (placing) {
					const at = pickLonLat(click.position);
					if (at) onPick(at[0], at[1]);
					return;
				}
				if (selectedId) onSelect(null);
				activeLandmark = null;
			}, C.ScreenSpaceEventType.LEFT_CLICK);

			// ?jejakdebug exposes the viewer to the console for tuning
			if (new URLSearchParams(location.search).has('jejakdebug'))
				(window as unknown as Record<string, unknown>).__jejak = {
					viewer,
					C,
					get route() {
						return route;
					},
					get routeInfo() {
						return routeInfo;
					}
				};
			ready = true;
			onStatus(buildings ? 'ready' : 'basic');
		})();

		return () => {
			destroyed = true;
			touring = false;
			clearTimeout(resumeTimer);
			handler?.destroy();
			ecosystem?.destroy();
			if (viewer && !viewer.isDestroyed()) viewer.destroy();
		};
	});
</script>

<div
	bind:this={container}
	role="application"
	aria-label={label}
	class="jejak-globe absolute inset-0 {placing ? 'cursor-crosshair' : ''}"
>
	<div class="pointer-events-none absolute inset-0 z-[2] overflow-hidden">
		{#each LANDMARKS as lm, i (lm.id)}
			{@const centre = landmarkCentres[i]}
			<div
				bind:this={labelEls[i]}
				class="lm absolute top-0 left-0"
				class:active={activeLandmark === lm.id}
				style="visibility: hidden"
			>
				<span class="lm-dot"></span>
				<span class="lm-stem" style="animation-delay: {0.3 + i * 0.15}s"></span>
				<button type="button" class="lm-btn" aria-label={lm.name} onclick={() => selectLandmark(i)}>
					<span class="lm-shard" style="animation-delay: {0.3 + i * 0.15}s">
						<span class="lm-tab">
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<!-- eslint-disable-next-line svelte/no-at-html-tags -- static icon markup -->
								{@html LANDMARK_ICONS[lm.icon]}
							</svg>
							<span class="lm-name">{lm.name}</span>
						</span>
						<span class="lm-body">
							<span class="lm-sub">{lm.sub[locale]}</span>
							{#if centre}
								<span class="lm-coord">{formatCoords(centre[1], centre[0])}</span>
							{/if}
						</span>
					</span>
				</button>
			</div>
		{/each}

		<!-- Visitor notes: each note's text at the point its writer chose -->
		{#each footprints as f (f.id)}
			<div
				bind:this={noteEls[f.id]}
				class="nt absolute top-0 left-0"
				class:selected={f.id === selectedId}
				style="visibility: hidden"
			>
				<span class="nt-stem"></span>
				<button
					type="button"
					class="nt-btn"
					aria-label={f.message}
					onclick={() => onSelect(f.id === selectedId ? null : f.id)}
				>
					<span class="nt-date">{dateFmt.format(new Date(f.createdAt))}</span>
					<span class="nt-msg">{f.message}</span>
				</button>
			</div>
		{/each}
	</div>
</div>

<style>
	.jejak-globe :global(.cesium-viewer-bottom) {
		/* keep the map credits (Google, Cesium, OSM) readable */
		opacity: 0.85;
		transform: scale(0.85);
		transform-origin: left bottom;
	}
	.jejak-globe :global(.cesium-widget canvas) {
		outline: none;
	}
	.cursor-crosshair :global(canvas) {
		cursor: crosshair;
	}
	/* Place labels: a small .shard (tab + body) on a stem, like the sample */
	.lm {
		will-change: transform, opacity;
	}
	.lm-dot {
		position: absolute;
		left: -6.5px;
		top: -6.5px;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: #fff;
		border: 2.5px solid var(--primary);
	}
	.lm.active .lm-dot {
		border-color: var(--route);
	}
	.lm-stem {
		position: absolute;
		left: -1px;
		bottom: 5px;
		width: 2px;
		height: 26px;
		background: var(--primary);
		transform-origin: bottom;
		animation: lm-grow 0.35s ease-out backwards;
	}
	.lm-btn {
		all: unset;
		position: absolute;
		left: -26px;
		bottom: 30px;
		display: block;
		cursor: pointer;
		pointer-events: auto;
	}
	.lm-shard {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		filter: drop-shadow(rgba(30, 32, 38, 0.12) 0 8px 18px)
			drop-shadow(rgba(30, 32, 38, 0.1) 0 1px 2px);
		animation: lm-in 0.45s cubic-bezier(0.3, 1.3, 0.5, 1) backwards;
	}
	.lm-tab {
		--pcol: var(--card);
		position: relative;
		z-index: 1;
		margin-bottom: -1px;
		height: 33px;
		padding: 0 13px;
		display: flex;
		align-items: center;
		gap: 7px;
		white-space: nowrap;
		background: var(--pcol);
		border-radius: 16px 16px 0 0;
		transition: background 0.2s;
	}
	.lm-tab::after {
		content: '';
		position: absolute;
		bottom: 0;
		left: 100%;
		width: 16px;
		height: 16px;
		background: radial-gradient(circle at 100% 0, transparent 15.5px, var(--pcol) 16px);
	}
	.lm-tab svg {
		flex: none;
		width: 15px;
		height: 15px;
		fill: none;
		stroke: var(--primary);
		stroke-width: 2.3;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.lm-name {
		font-size: 14px;
		font-weight: 900;
		letter-spacing: -0.01em;
		color: var(--foreground);
	}
	.lm-body {
		display: flex;
		flex-direction: column;
		min-width: calc(100% + 32px);
		box-sizing: border-box;
		background: var(--card);
		border-radius: 0 16px 16px 16px;
		padding: 8px 13px 12px;
		white-space: nowrap;
	}
	.lm-sub {
		font-size: 12px;
		font-weight: 600;
		color: var(--muted-foreground);
		line-height: 1.3;
	}
	.lm-coord {
		margin-top: 2px;
		font:
			500 10.5px var(--font-mono, ui-monospace),
			monospace;
		color: var(--primary);
	}
	.lm-btn:hover .lm-tab,
	.lm-btn:focus-visible .lm-tab,
	.lm.active .lm-tab {
		--pcol: var(--primary);
	}
	.lm-btn:hover .lm-tab svg,
	.lm-btn:focus-visible .lm-tab svg,
	.lm.active .lm-tab svg {
		stroke: #fff;
	}
	.lm-btn:hover .lm-name,
	.lm-btn:focus-visible .lm-name,
	.lm.active .lm-name {
		color: #fff;
	}
	.lm-btn:focus-visible .lm-body {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
	/* Visitor note balloons */
	.nt {
		will-change: transform, opacity;
	}
	.nt-stem {
		position: absolute;
		left: -1px;
		bottom: 6px;
		width: 2px;
		height: 24px;
		background: var(--route);
	}
	.nt.selected .nt-stem {
		background: var(--primary);
	}
	.nt-btn {
		all: unset;
		position: absolute;
		left: -18px;
		bottom: 30px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 2px;
		width: max-content;
		max-width: 220px;
		padding: 9px 13px 11px;
		background: var(--card);
		border-radius: 16px 16px 16px 4px;
		box-shadow:
			rgba(30, 32, 38, 0.14) 0 8px 18px,
			rgba(30, 32, 38, 0.1) 0 1px 2px;
		cursor: pointer;
		pointer-events: auto;
		font-family: inherit;
		animation: lm-in 0.4s cubic-bezier(0.3, 1.3, 0.5, 1) backwards;
	}
	.nt-btn:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
	.nt-date {
		font:
			600 10.5px var(--font-mono, ui-monospace),
			monospace;
		color: var(--route-ink);
		white-space: nowrap;
	}
	.nt-msg {
		font-size: 13px;
		font-weight: 600;
		line-height: 1.35;
		color: var(--foreground);
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.nt:global(.flip) .nt-btn {
		left: auto;
		right: -18px;
		border-radius: 16px 16px 4px 16px;
	}
	.nt.selected .nt-btn {
		max-width: 280px;
		background: var(--primary);
	}
	.nt.selected .nt-date {
		color: #fff;
		opacity: 0.8;
	}
	.nt.selected .nt-msg {
		color: #fff;
		-webkit-line-clamp: unset;
		line-clamp: unset;
		display: block;
	}

	/* Phones: names only, so nearby places don't pile up */
	@media (max-width: 639px) {
		.lm-body {
			display: none;
		}
		.lm-tab {
			border-radius: 14px;
			height: 30px;
			padding: 0 11px;
		}
		.lm-tab::after {
			display: none;
		}
		.lm-name {
			font-size: 12.5px;
		}
		.lm-btn {
			left: -18px;
		}
		.nt-btn {
			max-width: 180px;
			padding: 7px 11px 9px;
		}
		.nt-msg {
			font-size: 12px;
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
	}
	@keyframes lm-grow {
		from {
			transform: scaleY(0);
		}
	}
	@keyframes lm-in {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.lm * {
			animation: none !important;
			transition: none !important;
		}
	}
</style>
