<script module lang="ts">
	export type GlobeStatus = 'loading' | 'ready' | 'basic' | 'error';
</script>

<script lang="ts">
	/**
	 * Night map of Setiabudi for the Jejak guestbook, drawn with MapLibre GL:
	 * OpenFreeMap vector tiles (OpenStreetMap data) with the buildings extruded
	 * to their mapped heights, glowing main roads with moving traffic light,
	 * highlighted places, visitor notes as dots with balloons that make room for
	 * each other (see placeNoteBalloons), picking a point for a new note, and a
	 * low flythrough along Sudirman, Gatot Subroto and Rasuna Said.
	 *
	 * It replaced a Cesium globe: Google's photo 3D tiles of Jakarta are flat,
	 * and terrain plus 3D tiles were slow to load on a laptop. Vector tiles
	 * load in seconds and the buildings stand on the same flat ground as the
	 * streets. Nothing here reads the visitor's location.
	 */
	import { onMount } from 'svelte';
	import type { Footprint, JejakBuilding, JejakFeatures, JejakRoad } from '#lib/types.js';
	import { JEJAK_BOUNDS } from '#lib/config/jejak.js';
	import { pathAlongRoads, removeLoops, resample, metres } from './road-path.js';
	import { createTraffic, createTrafficLayer, type Traffic } from './traffic.js';
	import {
		LANDMARKS,
		LANDMARK_ICONS,
		JEJAK_CENTER,
		ROUTE,
		TOUR_SPEED,
		formatCoords
	} from './landmarks.js';
	import type {
		Map as MlMap,
		GeoJSONSource,
		LngLatLike,
		ExpressionSpecification,
		CustomLayerInterface
	} from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';

	let {
		footprints,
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

	const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
	/** resting view: the slow orbit around the centre */
	const HOME_ZOOM = 15.6;
	const HOME_PITCH = 62;
	const ORBIT_DEG_PER_SEC = 2;
	const RESUME_AFTER_MS = 6000;
	/** labels and balloons fade out as the view zooms out (zoom levels) */
	const LABEL_FADE = [13.6, 14.4] as const;
	const NOTE_FADE = [13.2, 14] as const;
	/** at most this many note balloons at once; the rest show as dots until you zoom in */
	const MAX_NOTE_BALLOONS = 40;
	/** flythrough camera: close to the street, tilted up towards the skyline */
	const TOUR_ZOOM = 17.7;
	const TOUR_PITCH = 76;
	/** the camera turns towards the path this far ahead (m) */
	const LOOK_AHEAD = 160;
	/** the flythrough plays by itself once per browser session */
	const TOUR_SEEN_KEY = 'jejak-tour-seen';
	/** main roads: the ones that glow and carry traffic light */
	const MAIN = ['motorway', 'trunk', 'primary', 'secondary'];

	let container: HTMLDivElement;
	let labelEls: HTMLDivElement[] = $state([]);
	/** note balloons by footprint id */
	let noteEls: Record<string, HTMLDivElement> = $state({});

	/**
	 * Notes out of view (most were left in Purwakarta before the guestbook moved
	 * to Setiabudi) get a marker on the edge of the map pointing towards them,
	 * with how far they are. Notes within 10 km of each other share one marker.
	 */
	interface NoteGroup {
		id: string;
		lon: number;
		lat: number;
		ids: string[];
		km: number;
	}
	const noteGroups = $derived.by(() => {
		const groups: NoteGroup[] = [];
		const sorted = [...footprints].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
		for (const f of sorted) {
			const g = groups.find((x) => metres([x.lon, x.lat], [f.lon, f.lat]) < 10000);
			if (g) g.ids.push(f.id);
			else
				groups.push({
					id: f.id,
					lon: f.lon,
					lat: f.lat,
					ids: [f.id],
					km: metres([JEJAK_CENTER.lon, JEJAK_CENTER.lat], [f.lon, f.lat]) / 1000
				});
		}
		return groups;
	});
	let edgeEls: Record<string, HTMLButtonElement> = $state({});
	let ready = $state(false);
	let activeLandmark = $state<string | null>(null);
	/** [lon, lat] of each highlighted place, for its label */
	const landmarkCentres: [number, number][] = LANDMARKS.map((l) => l.point);

	let map: MlMap | null = null;
	let ml: typeof import('maplibre-gl') | null = null;
	let draftMarker: import('maplibre-gl').Marker | null = null;
	let orbiting = false;
	let resumeTimer: ReturnType<typeof setTimeout> | undefined;
	let raf = 0;

	type Route = { pts: [number, number][]; along: number[]; total: number; near: (string | null)[] };
	let route: Route | null = null;
	let routeReady: Promise<void> | null = null;
	let touring = false;
	let travelled = 0;
	let tourTime = 0;
	let roadsLoading: Promise<JejakRoad[]> = Promise.resolve([]);
	/** the planned 3D street life, for ?jejakdebug */
	let debugEco: unknown = null;

	const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	const css = (name: string, fallback: string) =>
		getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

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

	function pauseOrbit() {
		if (!map) return;
		if (touring) endTour();
		orbiting = false;
		clearTimeout(resumeTimer);
	}

	function scheduleResume() {
		clearTimeout(resumeTimer);
		if (reducedMotion()) return;
		resumeTimer = setTimeout(() => {
			if (placing || selectedId || activeLandmark || touring) return;
			orbiting = true;
		}, RESUME_AFTER_MS);
	}

	function endTour() {
		if (!touring) return;
		touring = false;
		activeLandmark = null;
		onTour?.(false);
	}

	/**
	 * Flythrough: the camera glides low along the main roads (Sudirman,
	 * Semanggi, Gatot Subroto, Kuningan, Rasuna Said), turning with the road,
	 * then returns to the centre and its slow orbit. Any input from the visitor
	 * (drag, zoom, a click on a note) ends it.
	 */
	export function startTour() {
		if (!map || !routeReady) return;
		pauseOrbit();
		if (selectedId) onSelect(null);
		touring = true;
		onTour?.(true);
		void routeReady.then(() => {
			if (!touring || !map) return;
			if (!route || reducedMotion()) {
				finishTour();
				return;
			}
			travelled = 0;
			tourTime = 0;
			const [lon, lat] = route.pts[0];
			map.flyTo({
				center: [lon, lat],
				zoom: TOUR_ZOOM,
				pitch: TOUR_PITCH,
				bearing: bearingAt(0),
				duration: 2600,
				essential: false
			});
			map.once('moveend', () => {
				if (touring) tourTime = 0.0001; // start gliding
			});
		});
	}

	export function stopTour() {
		if (!touring) return;
		pauseOrbit();
		scheduleResume();
	}

	function finishTour() {
		endTour();
		if (!map) return;
		const still = reducedMotion();
		map.flyTo({
			center: [JEJAK_CENTER.lon, JEJAK_CENTER.lat],
			zoom: HOME_ZOOM,
			pitch: HOME_PITCH,
			duration: still ? 0 : 3500
		});
		map.once('moveend', () => {
			if (!touring && !placing && !selectedId && !still) orbiting = true;
		});
	}

	/** Position on the route `d` metres from its start (clamped). */
	function pointAt(d: number): [number, number] {
		if (!route) return [JEJAK_CENTER.lon, JEJAK_CENTER.lat];
		const { pts, along } = route;
		const s = Math.max(0, Math.min(route.total, d));
		let lo = 0;
		let hi = pts.length - 1;
		while (hi - lo > 1) {
			const mid = (lo + hi) >> 1;
			if (along[mid] <= s) lo = mid;
			else hi = mid;
		}
		const t = (s - along[lo]) / Math.max(1e-6, along[hi] - along[lo]);
		return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
	}

	/** Compass bearing (degrees) from the camera's point to the point LOOK_AHEAD further on. */
	function bearingAt(d: number) {
		const a = pointAt(d);
		const b = pointAt(d + LOOK_AHEAD);
		const kx = Math.cos((a[1] * Math.PI) / 180);
		return (Math.atan2((b[0] - a[0]) * kx, b[1] - a[1]) * 180) / Math.PI;
	}

	/** Shortest turn from one bearing to another, degrees in (-180, 180]. */
	const turn = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

	function glideStep(dt: number) {
		if (!map || !route || tourTime <= 0) return;
		tourTime += dt;
		const left = route.total - travelled;
		const ramp = Math.min(1, tourTime / 2.5, Math.max(0.12, left / (TOUR_SPEED * 1.6)));
		travelled += TOUR_SPEED * ramp * dt;
		if (travelled >= route.total) {
			finishTour();
			return;
		}
		const [lon, lat] = pointAt(travelled);
		const now = map.getBearing();
		// ease the heading so corners read as a turn, not a jump
		const bearing = now + turn(now, bearingAt(travelled)) * Math.min(1, dt * 2.2);
		map.jumpTo({ center: [lon, lat], bearing, zoom: TOUR_ZOOM, pitch: TOUR_PITCH });
		const i = Math.min(
			route.near.length - 1,
			Math.round((travelled / route.total) * (route.near.length - 1))
		);
		if (activeLandmark !== route.near[i]) activeLandmark = route.near[i];
	}

	/** The glide path: the shortest way along the main roads between the via points. */
	function buildRoute(roads: JejakRoad[]) {
		const via = ROUTE.filter((r) => r.via).map((r) => r.point);
		const onRoads = roads.length && via.length > 1 ? pathAlongRoads(via, roads) : null;
		const line: [number, number][] = onRoads
			? removeLoops(onRoads.path)
			: ROUTE.map((r) => r.point);
		let pts = resample(line, 600);
		// soften the corners between road nodes, staying on the carriageway
		for (let pass = 0; pass < 2; pass++) {
			pts = pts.map((p, k) => {
				if (k === 0 || k === pts.length - 1) return p;
				let x = 0;
				let y = 0;
				let n = 0;
				for (let w = k - 2; w <= k + 2; w++) {
					const q = pts[w];
					if (!q) continue;
					x += q[0];
					y += q[1];
					n++;
				}
				return [x / n, y / n] as [number, number];
			});
		}
		const along = [0];
		for (let k = 1; k < pts.length; k++) along.push(along[k - 1] + metres(pts[k - 1], pts[k]));
		const marks = ROUTE.flatMap((r) => (r.landmark ? [{ id: r.landmark, at: r.point }] : []));
		const near = pts.map((p) => marks.find((m) => metres(m.at, p) < 500)?.id ?? null);
		route = { pts, along, total: along[along.length - 1], near };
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

	/** The map normally stays over Setiabudi; these are its limits. */
	const AREA_PAD = 0.06;
	const AREA_MIN_ZOOM = 11.5;
	const areaBounds = (): [[number, number], [number, number]] => [
		[JEJAK_BOUNDS.west - AREA_PAD, JEJAK_BOUNDS.south - AREA_PAD],
		[JEJAK_BOUNDS.east + AREA_PAD, JEJAK_BOUNDS.north + AREA_PAD]
	];
	const inArea = (lon: number, lat: number) => {
		const [[w, s], [e, n]] = areaBounds();
		return lon >= w && lon <= e && lat >= s && lat <= n;
	};
	/** true while the map is let out of Setiabudi to show a note left elsewhere */
	let leftArea = false;

	/** Fly to a point (a note or a place) and stop the orbit. */
	export function flyTo(lon: number, lat: number, range = 520) {
		if (!map) return;
		pauseOrbit();
		// a range in metres, as the old globe took it, to a zoom level
		const zoom = Math.max(14, Math.min(18, 16.6 - Math.log2(range / 520)));
		// Notes left before the guestbook moved to Setiabudi can be anywhere (most are
		// in Purwakarta): lift the area's limits so the camera can reach them.
		const far = !inArea(lon, lat);
		if (far && !leftArea) {
			map.setMaxBounds(null);
			map.setMinZoom(4);
			leftArea = true;
		}
		map.flyTo({
			center: [lon, lat],
			zoom,
			pitch: 55,
			duration: far ? 4000 : 1400,
			essential: true
		});
	}

	/** Back over Setiabudi after showing a note elsewhere, with the limits put back. */
	function returnToArea() {
		if (!map || !leftArea) return;
		const m = map;
		m.flyTo({
			center: [JEJAK_CENTER.lon, JEJAK_CENTER.lat],
			zoom: HOME_ZOOM,
			pitch: HOME_PITCH,
			duration: reducedMotion() ? 0 : 4000,
			essential: true
		});
		m.once('moveend', () => {
			if (!leftArea || selectedId) return;
			m.setMinZoom(AREA_MIN_ZOOM);
			m.setMaxBounds(areaBounds());
			leftArea = false;
			scheduleResume();
		});
	}

	/**
	 * Picks the point under the middle of the map, so a note can be placed
	 * without a pointer (keyboard and screen reader users): fly to a place
	 * with its label button, then use the centre.
	 */
	export function pickCentre() {
		if (!map) return;
		const W = container.clientWidth;
		const H = container.clientHeight;
		// Middle of the part of the map not hidden by a tall panel (desktop side panel)
		let x0 = 0;
		let x1 = W;
		for (const [x, , w, h] of cover()) {
			if (h < H / 2) continue;
			if (x + w / 2 < W / 2) x0 = Math.max(x0, x + w);
			else x1 = Math.min(x1, x);
		}
		const x = x1 - x0 > 40 ? (x0 + x1) / 2 : W / 2;
		const at = map.unproject([x, H / 2]);
		onPick(at.lng, at.lat);
	}

	/** A ring of `radius` metres around a point, as a GeoJSON polygon ring. */
	function circle([lon, lat]: [number, number], radius: number): [number, number][] {
		const dLat = radius / 111320;
		const dLon = radius / (111320 * Math.cos((lat * Math.PI) / 180));
		const ring: [number, number][] = [];
		for (let k = 0; k <= 72; k++) {
			const a = (k / 72) * Math.PI * 2;
			ring.push([lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
		}
		return ring;
	}

	function syncNotes() {
		if (!ready || !map) return;
		const src = map.getSource('notes') as GeoJSONSource | undefined;
		src?.setData({
			type: 'FeatureCollection',
			features: footprints.map((f) => ({
				type: 'Feature',
				properties: { id: f.id, selected: f.id === selectedId },
				geometry: { type: 'Point', coordinates: [f.lon, f.lat] }
			}))
		});
		map.triggerRepaint();
	}

	function syncDraft() {
		if (!ready || !map || !ml) return;
		draftMarker?.remove();
		draftMarker = null;
		if (draft) {
			const el = document.createElement('div');
			el.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="48" viewBox="0 0 30 40"><path d="M15 1C7.3 1 1 7.1 1 14.7 1 25 15 39 15 39s14-14 14-24.3C29 7.1 22.7 1 15 1z" fill="${css('--route', '#e0662b')}" stroke="#fff" stroke-width="2.5"/><circle cx="15" cy="15" r="5" fill="#fff"/></svg>`;
			draftMarker = new ml.Marker({ element: el, anchor: 'bottom' })
				.setLngLat([draft.lon, draft.lat])
				.addTo(map);
		}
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
		else if (leftArea && !placing) returnToArea();
	});
	$effect(() => {
		if (placing && ready) pauseOrbit();
	});

	function selectLandmark(i: number) {
		const [lon, lat] = LANDMARKS[i].point;
		flyTo(lon, lat); // ends a flythrough
		activeLandmark = LANDMARKS[i].id;
	}

	/** Labels for the places and balloons for the notes, placed from map coordinates each frame. */
	function placeOverlays() {
		if (!map) return;
		const W = container.clientWidth;
		const H = container.clientHeight;
		const zoom = map.getZoom();
		const taken: [number, number, number, number][] = [];
		const fadeOf = (range: readonly [number, number]) =>
			Math.min(1, Math.max(0, (zoom - range[0]) / (range[1] - range[0])));
		const labelFade = fadeOf(LABEL_FADE);
		LANDMARKS.forEach((lm, i) => {
			const el = labelEls[i];
			if (!el) return;
			// while flying, only the place being passed is labelled
			const passing = touring && lm.id !== activeLandmark;
			const p = map!.project(lm.point as LngLatLike);
			if (passing || labelFade <= 0 || p.x < -60 || p.y < -60 || p.x > W + 60 || p.y > H + 60) {
				el.style.visibility = 'hidden';
				return;
			}
			const btn = el.querySelector('.lm-btn') as HTMLElement | null;
			if (btn) {
				const [w, h] = sizeOf(`lm:${lm.id}`, btn);
				taken.push([p.x - 26, p.y - 30 - h, w, h + 30]);
			}
			el.style.visibility = 'visible';
			el.style.opacity = String(labelFade);
			el.style.transform = `translate3d(${Math.round(p.x)}px,${Math.round(p.y)}px,0)`;
			el.style.zIndex = String(Math.round(10000 - p.y));
		});
		placeNoteBalloons(W, H, fadeOf(NOTE_FADE), taken);
		placeEdgeMarkers(W, H);
	}

	/** Puts each out-of-view note group's marker on the map's edge, towards the notes. */
	function placeEdgeMarkers(W: number, H: number) {
		if (!map) return;
		// the free part of the map, beside the side panel and under the navbar
		let x0 = 0;
		let x1 = W;
		for (const [x, , w, h] of cover()) {
			if (h < H / 2) continue;
			if (x + w / 2 < W / 2) x0 = Math.max(x0, x + w);
			else x1 = Math.min(x1, x);
		}
		const inset = 16;
		const left = x0 + inset;
		const right = x1 - inset;
		const top = 96;
		const bottom = H - 48;
		const cx = (left + right) / 2;
		const cy = (top + bottom) / 2;
		const c = map.getCenter();
		const bearing = (map.getBearing() * Math.PI) / 180;
		for (const g of noteGroups) {
			const el = edgeEls[g.id];
			if (!el) continue;
			const p = map.project([g.lon, g.lat]);
			const inView =
				p.x > x0 && p.x < x1 && p.y > 60 && p.y < H && map.getBounds().contains([g.lon, g.lat]);
			if (touring || placing || inView || right - left < 120) {
				el.style.visibility = 'hidden';
				continue;
			}
			// direction on the ground from the map's centre, turned with the map
			const kx = Math.cos((c.lat * Math.PI) / 180);
			const east = (g.lon - c.lng) * kx;
			const north = g.lat - c.lat;
			const a = Math.atan2(east, north) - bearing;
			const dx = Math.sin(a);
			const dy = -Math.cos(a);
			// where that ray from the centre meets the inset edge
			const tx = dx > 0 ? (right - cx) / dx : dx < 0 ? (left - cx) / dx : Infinity;
			const ty = dy > 0 ? (bottom - cy) / dy : dy < 0 ? (top - cy) / dy : Infinity;
			const t = Math.min(tx, ty);
			// keep the whole marker inside the free area
			const [w, h] = sizeOf(`edge:${g.id}`, el);
			const x = Math.min(right - w / 2, Math.max(left + w / 2, cx + dx * t));
			const y = Math.min(bottom - h / 2, Math.max(top + h / 2, cy + dy * t));
			el.style.visibility = 'visible';
			el.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0) translate(-50%,-50%)`;
			el.style.setProperty('--dir', `${a}rad`);
		}
	}

	/** A click on an edge marker: open its newest note (the camera flies there). */
	function openGroup(g: NoteGroup) {
		onSelect(g.ids[0]);
	}

	/**
	 * Every note shows its text in a balloon at its point. Balloons that would
	 * cover one already placed (newer notes and the selected one go first,
	 * place labels are respected) wait as dots until the view zooms in enough
	 * for them to fit.
	 */
	function placeNoteBalloons(
		W: number,
		H: number,
		noteFade: number,
		taken: [number, number, number, number][]
	) {
		if (!map) return;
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
			const p = map.project([f.lon, f.lat]);
			const isSelected = f.id === selectedId;
			const hide = () => {
				el.style.visibility = 'hidden';
			};
			if (touring || p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) {
				hide();
				continue;
			}
			if (!isSelected && (noteFade <= 0 || shown >= MAX_NOTE_BALLOONS)) {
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
			el.style.visibility = 'visible';
			el.style.opacity = String(isSelected ? 1 : noteFade);
			el.style.transform = `translate3d(${Math.round(p.x)}px,${Math.round(p.y)}px,0)`;
			el.style.zIndex = String(isSelected ? 20000 : 15000 - shown);
		}
	}

	/** Night city on top of the dark base style: extruded buildings, glowing roads, traffic light. */
	function addCity(m: MlMap) {
		// Base layers that only add clutter at night over one district (road names would
		// float over the 3D blocks; the landmark labels name the places instead)
		for (const l of m.getStyle().layers)
			if (
				/^(aeroway|boundary|road_oneway|highway_name|place_(country|state)|landcover_(ice|glacier))/.test(
					l.id
				)
			)
				m.removeLayer(l.id);
		const firstSymbol = labelsStart(m);
		// The base style's flat building footprints give way to 3D blocks
		if (m.getLayer('building')) m.removeLayer('building');
		m.setPaintProperty('background', 'background-color', '#070b14');
		m.addLayer(
			{
				id: 'city-3d',
				type: 'fill-extrusion',
				source: 'openmaptiles',
				'source-layer': 'building',
				minzoom: 13,
				// the towers come from our own OSM extract (the tiles drop most of them)
				filter: [
					'all',
					['!', ['has', 'hide_3d']],
					['<', ['coalesce', ['get', 'render_height'], 6], 10]
				],
				paint: {
					'fill-extrusion-color': [
						'interpolate',
						['linear'],
						['coalesce', ['get', 'render_height'], 6],
						0,
						'#1a2233',
						25,
						'#2a3756',
						80,
						'#3d4f7a',
						180,
						'#5a72a6'
					],
					'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
					'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
					'fill-extrusion-opacity': 0.94,
					'fill-extrusion-vertical-gradient': true
				}
			},
			firstSymbol
		);
		const main: ExpressionSpecification = ['in', ['get', 'class'], ['literal', MAIN]];
		// warm glow under the main roads, a thin bright core on top
		m.addLayer(
			{
				id: 'road-glow',
				type: 'line',
				source: 'openmaptiles',
				'source-layer': 'transportation',
				filter: main,
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: {
					'line-color': '#ff9a3c',
					// dims up close, where the car lights carry the road
					'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.45, 17, 0.2],
					'line-blur': 8,
					'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 3, 18, 34]
				}
			},
			'city-3d'
		);
		m.addLayer(
			{
				id: 'road-core',
				type: 'line',
				source: 'openmaptiles',
				'source-layer': 'transportation',
				filter: main,
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: {
					'line-color': ['interpolate', ['linear'], ['zoom'], 14, '#ffd29a', 17, '#c27a3e'],
					'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.85, 17, 0.4],
					'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 0.6, 18, 5]
				}
			},
			'city-3d'
		);
		// Highlighted places: a dashed ring on the ground in the site's editing style
		const primary = css('--primary', '#2b4c80');
		m.addSource('places', {
			type: 'geojson',
			data: {
				type: 'FeatureCollection',
				features: LANDMARKS.map((lm) => ({
					type: 'Feature',
					properties: { id: lm.id },
					geometry: { type: 'Polygon', coordinates: [circle(lm.point, lm.radius)] }
				}))
			}
		});
		m.addLayer(
			{
				id: 'places-fill',
				type: 'fill',
				source: 'places',
				paint: { 'fill-color': primary, 'fill-opacity': 0.12 }
			},
			'city-3d'
		);
		m.addLayer(
			{
				id: 'places-ring',
				type: 'line',
				source: 'places',
				paint: { 'line-color': primary, 'line-width': 2.5, 'line-dasharray': [3, 2] }
			},
			'city-3d'
		);
		// Visitor notes: a dot per note; the text is shown in balloons (HTML)
		m.addSource('notes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
		m.addLayer({
			id: 'notes-dot',
			type: 'circle',
			source: 'notes',
			paint: {
				'circle-radius': ['case', ['get', 'selected'], 8, 6.5],
				'circle-color': ['case', ['get', 'selected'], primary, css('--route', '#e0662b')],
				'circle-stroke-color': '#ffffff',
				'circle-stroke-width': 2.5,
				'circle-pitch-alignment': 'viewport'
			}
		});
		// Night haze towards the horizon when the camera tilts up
		m.setSky({
			'sky-color': '#070b14',
			'horizon-color': '#1a2440',
			'fog-color': '#0b1220',
			'sky-horizon-blend': 0.6,
			'horizon-fog-blend': 0.7,
			'fog-ground-blend': 0.6,
			'atmosphere-blend': 0
		});
	}

	/** Towers from our OSM extract, extruded to their mapped heights. */
	function addTowers(m: MlMap, buildings: JejakBuilding[]) {
		if (!buildings.length || m.getSource('towers')) return;
		m.addSource('towers', {
			type: 'geojson',
			data: {
				type: 'FeatureCollection',
				features: buildings.map((b) => ({
					type: 'Feature',
					properties: { h: b.h, m: b.m ?? 0 },
					geometry: { type: 'Polygon', coordinates: [b.g] }
				}))
			}
		});
		m.addLayer(
			{
				id: 'towers-3d',
				type: 'fill-extrusion',
				source: 'towers',
				paint: {
					'fill-extrusion-color': [
						'interpolate',
						['linear'],
						['get', 'h'],
						10,
						'#2a3756',
						60,
						'#3d4f7a',
						150,
						'#5a72a6',
						250,
						'#7088bd'
					],
					'fill-extrusion-height': ['get', 'h'],
					'fill-extrusion-base': ['get', 'm'],
					'fill-extrusion-opacity': 0.95,
					'fill-extrusion-vertical-gradient': true
				}
			},
			// with the other 3D blocks, under the labels
			labelsStart(m)
		);
	}

	/**
	 * The first label layer after the base style's road lines. The 3D blocks go
	 * right under it: a flat layer drawn after them would paint over the
	 * buildings (roads showing through towers).
	 */
	function labelsStart(m: MlMap): string | undefined {
		const layers = m.getStyle().layers;
		let lastLine = -1;
		layers.forEach((l, i) => {
			if (l.type === 'line' && !/^(road-|places-)/.test(l.id)) lastLine = i;
		});
		return layers.slice(lastLine + 1).find((l) => l.type === 'symbol' || l.type === 'circle')?.id;
	}

	/** Car lights on the main roads, drawn on the GPU (see traffic.ts). */
	function addTraffic(m: MlMap, traffic: Traffic) {
		if (m.getLayer('traffic')) return;
		const still = reducedMotion();
		m.addLayer(
			createTrafficLayer('traffic', traffic, [JEJAK_CENTER.lon, JEJAK_CENTER.lat], {
				still: () => still || document.hidden,
				minZoom: 14
			}) as unknown as CustomLayerInterface,
			'city-3d'
		);
	}

	/**
	 * Trees, street lamps and car bodies in real 3D (three.js, see
	 * city3d-layer.ts), above the extruded buildings so they hide behind them.
	 * three.js is only downloaded once the map is up.
	 */
	async function addCity3d(
		m: MlMap,
		roads: JejakRoad[],
		buildings: JejakBuilding[],
		features: JejakFeatures,
		traffic: Traffic | null
	) {
		if (!roads.length || m.getLayer('city-3d-objects')) return;
		const centre: [number, number] = [JEJAK_CENTER.lon, JEJAK_CENTER.lat];
		const [{ planEcosystem }, { createCity3dLayer }] = await Promise.all([
			import('./ecosystem3d.js'),
			import('./city3d-layer.js')
		]);
		if (map !== m || m.getLayer('city-3d-objects')) return;
		const eco = planEcosystem(roads, buildings, centre, features);
		debugEco = eco;
		m.addLayer(
			createCity3dLayer('city-3d-objects', eco, traffic, centre, {
				minZoom: 14
			}) as unknown as CustomLayerInterface,
			labelsStart(m)
		);
	}

	/** Parks and railways: the copy baked into the build first, then the live endpoint. */
	async function loadFeatures(): Promise<JejakFeatures> {
		const empty: JejakFeatures = { parks: [], rails: [] };
		const get = async (url: string): Promise<JejakFeatures> => {
			try {
				const r = await fetch(url);
				if (!r.ok) return empty;
				const d = (await r.json()) as Partial<JejakFeatures>;
				return { parks: d.parks ?? [], rails: d.rails ?? [] };
			} catch {
				return empty;
			}
		};
		const baked = await get('/api/jejak/features.json');
		return baked.parks.length || baked.rails.length ? baked : get('/api/jejak/features');
	}

	/**
	 * Roads or buildings: the copy baked into the build first (a static file,
	 * quick), then the live endpoint if that copy is empty or missing.
	 */
	async function loadList<T>(name: 'roads' | 'buildings'): Promise<T[]> {
		const get = async (url: string): Promise<T[]> => {
			try {
				const r = await fetch(url);
				if (!r.ok) return [];
				const d = (await r.json()) as Record<string, T[] | undefined>;
				return d[name] ?? [];
			} catch {
				return [];
			}
		};
		const baked = await get(`/api/jejak/${name}.json`);
		return baked.length ? baked : get(`/api/jejak/${name}`);
	}

	onMount(() => {
		let destroyed = false;
		roadsLoading = loadList<JejakRoad>('roads');
		routeReady = roadsLoading.then((roads) => {
			if (destroyed) return;
			buildRoute(roads);
		});
		const buildingsLoading = loadList<JejakBuilding>('buildings');
		const featuresLoading = loadFeatures();

		void (async () => {
			try {
				ml = await import('maplibre-gl');
			} catch {
				onStatus('error');
				return;
			}
			if (destroyed) return;
			const still = reducedMotion();
			try {
				map = new ml.Map({
					container,
					style: STYLE_URL,
					center: [JEJAK_CENTER.lon, JEJAK_CENTER.lat - (still ? 0 : 0.03)],
					zoom: still ? HOME_ZOOM : 12.6,
					pitch: still ? HOME_PITCH : 30,
					bearing: 20,
					maxPitch: 80,
					minZoom: AREA_MIN_ZOOM,
					maxZoom: 19,
					maxBounds: areaBounds(),
					attributionControl: { compact: true },
					canvasContextAttributes: { antialias: true },
					fadeDuration: 0
				});
			} catch {
				onStatus('error');
				return;
			}
			const m = map;
			m.on('error', (e) => console.warn('Jejak map:', e.error?.message ?? e));
			await new Promise<void>((resolve) => m.once('load', () => resolve()));
			if (destroyed) return;
			addCity(m);
			void buildingsLoading.then((b) => {
				if (!destroyed && map === m) addTowers(m, b);
			});
			void Promise.all([roadsLoading, buildingsLoading, featuresLoading]).then(([r, b, f]) => {
				if (destroyed || map !== m || !r.length) return;
				const traffic = createTraffic(r, [JEJAK_CENTER.lon, JEJAK_CENTER.lat]);
				addTraffic(m, traffic);
				void addCity3d(m, r, b, f, traffic).catch((e) => console.warn('Jejak 3D:', e));
			});
			ready = true;
			syncNotes();
			syncDraft();
			onStatus('ready');

			// Arrive like a survey flight, then the slow orbit (or the flythrough once per session)
			if (!still) {
				m.flyTo({
					center: [JEJAK_CENTER.lon, JEJAK_CENTER.lat],
					zoom: HOME_ZOOM,
					pitch: HOME_PITCH,
					bearing: 20,
					duration: 3200,
					curve: 1.2
				});
				m.once('moveend', () => {
					if (destroyed || placing || selectedId || touring) return;
					if (firstVisitThisSession()) startTour();
					else orbiting = true;
				});
			}

			const userTookOver = (e: { originalEvent?: Event }) => {
				if (!e.originalEvent) return; // our own camera moves
				pauseOrbit();
				scheduleResume();
			};
			m.on('mousedown', userTookOver);
			m.on('touchstart', userTookOver);
			m.on('wheel', userTookOver);
			m.on('dragstart', userTookOver);

			m.on('click', (e) => {
				const hit = m.queryRenderedFeatures(e.point, { layers: ['notes-dot'] })[0];
				const id = hit?.properties?.id;
				if (typeof id === 'string') {
					onSelect(id);
					return;
				}
				if (placing) {
					onPick(e.lngLat.lng, e.lngLat.lat);
					return;
				}
				if (selectedId) onSelect(null);
				activeLandmark = null;
			});
			m.on('render', placeOverlays);

			let last = performance.now();
			const frame = (t: number) => {
				raf = requestAnimationFrame(frame);
				const dt = Math.min((t - last) / 1000, 0.25);
				last = t;
				if (document.hidden || destroyed) return;
				if (touring) {
					glideStep(dt);
					return;
				}
				if (orbiting && !m.isMoving()) {
					m.jumpTo({ bearing: m.getBearing() + ORBIT_DEG_PER_SEC * dt });
				}
			};
			raf = requestAnimationFrame(frame);

			// ?jejakdebug exposes the map to the console for tuning
			if (new URLSearchParams(location.search).has('jejakdebug'))
				(window as unknown as Record<string, unknown>).__jejak = {
					map: m,
					get route() {
						return route;
					},
					get ecosystem() {
						return debugEco;
					}
				};
		})();

		return () => {
			destroyed = true;
			touring = false;
			cancelAnimationFrame(raf);
			clearTimeout(resumeTimer);
			draftMarker?.remove();
			map?.remove();
			map = null;
		};
	});
</script>

<!-- position inline: maplibre-gl.css sets its map container to relative, which would collapse it -->
<div
	bind:this={container}
	role="application"
	aria-label={label}
	class="jejak-map absolute inset-0 {placing ? 'cursor-crosshair' : ''}"
	style="position: absolute"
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

		<!-- Markers on the edge of the map for notes out of view -->
		{#each noteGroups as g (g.id)}
			<button
				bind:this={edgeEls[g.id]}
				type="button"
				class="edge absolute top-0 left-0"
				style="visibility: hidden"
				aria-label={locale === 'id'
					? `${g.ids.length} jejak, ${Math.round(g.km)} km dari sini`
					: `${g.ids.length} ${g.ids.length > 1 ? 'notes' : 'note'}, ${Math.round(g.km)} km away`}
				onclick={() => openGroup(g)}
			>
				<span class="edge-pin" aria-hidden="true">
					<svg viewBox="0 0 30 40" width="18" height="24"
						><path
							d="M15 1C7.3 1 1 7.1 1 14.7 1 25 15 39 15 39s14-14 14-24.3C29 7.1 22.7 1 15 1z"
						/><circle cx="15" cy="15" r="5" fill="#fff" /></svg
					>
				</span>
				<span class="edge-text">
					<strong
						>{g.ids.length}
						{locale === 'id' ? 'jejak' : g.ids.length > 1 ? 'notes' : 'note'}</strong
					>
					<span>{Math.round(g.km)} km</span>
				</span>
				<span class="edge-arrow" aria-hidden="true">
					<svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 3l6 8h-4v10h-4V11H6z" /></svg
					>
				</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.jejak-map :global(.maplibregl-canvas) {
		outline: none;
	}
	.jejak-map :global(.maplibregl-ctrl-attrib) {
		/* keep the map credits (OpenFreeMap, OpenMapTiles, OSM) readable */
		opacity: 0.8;
		font-size: 10px;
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
	/* Edge markers: a pin, the count and distance, and an arrow towards the notes */
	.edge {
		all: unset;
		position: absolute;
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 6px 10px 6px 8px;
		background: var(--card);
		color: var(--card-foreground);
		border-radius: 999px;
		box-shadow:
			rgba(30, 32, 38, 0.22) 0 8px 18px,
			rgba(30, 32, 38, 0.12) 0 1px 2px;
		cursor: pointer;
		pointer-events: auto;
		font-family: inherit;
		white-space: nowrap;
		will-change: transform;
	}
	.edge:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
	.edge-pin {
		display: flex;
		fill: var(--route, #e0662b);
		filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.25));
	}
	.edge-text {
		display: flex;
		flex-direction: column;
		line-height: 1.15;
		font-size: 12px;
	}
	.edge-text span {
		font-size: 10.5px;
		opacity: 0.7;
		font-variant-numeric: tabular-nums;
	}
	.edge-arrow {
		display: flex;
		fill: var(--primary);
		transform: rotate(var(--dir, 0rad));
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
