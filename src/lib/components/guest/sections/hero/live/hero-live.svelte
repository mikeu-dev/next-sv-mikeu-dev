<script module lang="ts">
	export type LiveStatus = 'ready' | 'failed';
	export interface LiveView {
		lat: number;
		lon: number;
	}
</script>

<script lang="ts">
	/**
	 * The home hero as a live MapLibre map: the city plan as vector layers, the
	 * buildings, traffic, boats and trees as custom WebGL layers on top of it
	 * (city-layers.ts). It opens with exactly the camera of the drawn hero
	 * (hero-map.svelte), which stays up until the first frame here is on screen.
	 *
	 * One loop drives it: camera, labels and drawing happen in the same frame,
	 * and the loop stops while the hero is scrolled away.
	 */
	import { onMount } from 'svelte';
	import type { Map as MlMap } from 'maplibre-gl';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { LayerKey } from '../hero-map.svelte';
	import plan from './plan.json';
	import {
		PAN_LIMIT,
		VIEW,
		heroCamera,
		scaleBar,
		toLonLat,
		type CameraState,
		type HeroCamera,
		type Pt
	} from './camera.js';
	import { createCityLayers, type CityState } from './city-layers.js';
	import { FIRST_OVERLAY, SWITCHED, heroStyle, themePaint, zoneTrace } from './style.js';
	import { tone } from './tone.js';

	let {
		layers,
		zoom = 16,
		bearing = VIEW.bearing,
		focusX = 50,
		shift = 0,
		rise = true,
		draggable = false,
		clearTop = 0,
		hold = false,
		onStatus,
		onScale
	}: {
		layers: Record<LayerKey, boolean>;
		zoom?: number;
		bearing?: number;
		/** which part of the scene a narrow screen shows, like object-position x (%) */
		focusX?: number;
		/** pixels the view is moved to the right (the phone's sideways drag) */
		shift?: number;
		/** buildings grow out of the ground at the start; off where the drawn hero already shows them */
		rise?: boolean;
		/** the map can be dragged with the mouse */
		draggable?: boolean;
		/** labels this close to the top (px) would slip under the page's buttons: leave them out */
		clearTop?: number;
		/** drawn but not started: nothing rises or moves yet (under the loading sheet) */
		hold?: boolean;
		onStatus: (s: LiveStatus) => void;
		/** the scale bar's distance and width changed */
		onScale?: (bar: { metres: number; width: number }) => void;
	} = $props();

	let box: HTMLDivElement;
	let map: MlMap | null = null;
	let shown = $state(false);
	let grabbing = $state(false);
	/** where the camera is and where it is going: metres right and ahead */
	const pan = { x: 0, y: 0 };
	const goal = { x: 0, y: 0 };

	const zone = plan.parks[plan.park];
	const zoneCentre: Pt = [0, 1].map((k) => {
		const v = zone.filter((_, i) => i % 2 === k);
		return v.reduce((a, b) => a + b, 0) / v.length;
	}) as Pt;
	const river = plan.river;
	const riverAt = Math.floor(river.length / 4 - 20) * 2;

	/** Labels pinned to places on the map. */
	const tags = $derived([
		{
			id: 'park',
			at: zoneCentre,
			show: layers.route && layers.poly,
			text: m.gis_hero_park({ ha: plan.parkHa.toLocaleString(getLocale()) }),
			delay: 1.6
		},
		{
			id: 'pier',
			at: plan.pier.at as Pt,
			show: layers.route && layers.buffer,
			text: m.gis_hero_pier(),
			delay: 1.9
		}
	]);
	const PINS = [
		{ l: 'A', at: plan.route.slice(0, 2) as Pt, fill: 'var(--route)' },
		{ l: 'B', at: plan.route.slice(-2) as Pt, fill: 'var(--primary)' }
	];
	const els: Record<string, HTMLElement | undefined> = $state({});

	/** The place under a point of the hero (0..1 across and down). */
	export function lonLatAt(x: number, y: number): LiveView | null {
		if (!map) return null;
		const p = map.unproject([x * box.clientWidth, y * box.clientHeight]);
		return { lat: p.lat, lon: p.lng };
	}

	const clampTo = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v));
	let drag: { id: number; x: number; y: number; gx: number; gy: number } | null = null;
	let view: HeroCamera | null = null;
	function dragStart(e: PointerEvent) {
		if (!draggable || !e.isPrimary || e.button) return;
		drag = { id: e.pointerId, x: e.clientX, y: e.clientY, gx: goal.x, gy: goal.y };
		box.setPointerCapture(e.pointerId);
		grabbing = true;
	}
	function dragMove(e: PointerEvent) {
		if (!drag || !view || e.pointerId !== drag.id) return;
		// the ground follows the pointer; up the screen it is foreshortened
		goal.x = clampTo(drag.gx - (e.clientX - drag.x) * view.mpp, PAN_LIMIT.x);
		goal.y = clampTo(
			drag.gy + ((e.clientY - drag.y) * view.mpp) / Math.cos((VIEW.pitch * Math.PI) / 180),
			PAN_LIMIT.y
		);
	}
	function dragEnd(e: PointerEvent) {
		if (drag?.id !== e.pointerId) return;
		drag = null;
		grabbing = false;
	}

	onMount(() => {
		let raf = 0;
		let gone = false;
		let failed = false;
		let visible = true;
		const cleanups: (() => void)[] = [];
		const fail = (e: unknown) => {
			if (failed || gone) return;
			failed = true;
			cancelAnimationFrame(raf);
			console.warn('Live hero map unavailable, keeping the drawn one.', e);
			onStatus('failed');
		};

		const root = document.documentElement;
		const isDark = () => root.classList.contains('dark');
		const css = (name: string, fallback: string) =>
			getComputedStyle(root).getPropertyValue(name).trim() || fallback;
		const accents = () => ({
			primary: css('--primary', '#2b4c80'),
			route: css('--route', '#a34a17')
		});

		const city: CityState = {
			time: 0,
			rise: rise ? 0 : 99,
			buildings: layers.buildings ? 1 : 0,
			route: layers.route ? 1 : 0,
			clear: 0,
			target: [0, 0],
			eye: [0, 0, 1],
			dark: isDark(),
			tone: tone(isDark())
		};

		async function start() {
			const ml = await import('maplibre-gl');
			if (gone) return;
			const dark = isDark();
			let colours = accents();
			const mlMap = new ml.Map({
				container: box,
				style: heroStyle(plan, dark, colours),
				interactive: false,
				attributionControl: false,
				fadeDuration: 0,
				renderWorldCopies: false,
				maxPitch: 60,
				maxZoom: 22,
				pixelRatio: Math.min(devicePixelRatio, 2),
				canvasContextAttributes: {
					contextType: 'webgl2',
					antialias: true,
					powerPreference: 'high-performance'
				}
			});
			map = mlMap;
			cleanups.push(() => {
				map = null;
				mlMap.remove();
			});
			// It is a picture with controls of its own; keep it out of the tab order.
			mlMap.getCanvas().tabIndex = -1;
			mlMap.on('error', (e) => console.warn('Hero map:', e.error));
			mlMap.on('webglcontextlost', () => fail(new Error('WebGL context lost')));

			// ---- camera
			const cam: CameraState = { zoom, bearing, pan, focusX };
			let applied = '';
			const place = () => {
				const W = box.clientWidth;
				const H = box.clientHeight;
				if (!W || !H) return false;
				cam.focusX = focusX;
				const key = [W, H, cam.zoom, cam.bearing, pan.x, pan.y, focusX].join();
				if (key === applied) return false;
				applied = key;
				const v = heroCamera(W, H, cam);
				if (!view || view.mpp !== v.mpp) onScale?.(scaleBar(v.mpp));
				view = v;
				mlMap.setVerticalFieldOfView(v.fov);
				mlMap.jumpTo({
					center: v.center,
					zoom: v.zoom,
					bearing: v.bearing,
					pitch: v.pitch,
					roll: v.roll,
					padding: v.padding
				});
				city.target = v.target;
				city.eye = v.eye;
				const turned = Math.abs(((cam.bearing - VIEW.bearing + 540) % 360) - 180);
				city.clear = Math.min(1, Math.max(turned / 25, Math.hypot(pan.x, pan.y) / 160));
				return true;
			};
			place();

			await new Promise<void>((done) => mlMap.once('load', () => done()));
			if (gone || failed) return;
			const made = createCityLayers(plan, city, () => mlMap.getZoom(), fail);
			mlMap.addLayer(made.ground, FIRST_OVERLAY);
			mlMap.addLayer(made.city);

			// ---- layer switches
			const on: Record<string, boolean> = {};
			const syncLayers = () => {
				for (const [key, ids] of Object.entries(SWITCHED)) {
					const want = layers[key as LayerKey];
					if (on[key] === want) continue;
					on[key] = want;
					for (const id of ids)
						mlMap.setLayoutProperty(id, 'visibility', want ? 'visible' : 'none');
				}
			};

			// ---- theme
			const themed = new MutationObserver(() => {
				const d = isDark();
				if (d === city.dark) return;
				city.dark = d;
				city.tone = tone(d);
				colours = accents();
				for (const [id, props] of Object.entries(themePaint(d, colours)))
					for (const [k, v] of Object.entries(props)) mlMap.setPaintProperty(id, k, v);
				mlMap.setPaintProperty('zone', 'line-gradient', zoneTrace(traced, colours.primary));
			});
			themed.observe(root, { attributes: true, attributeFilter: ['class'] });
			cleanups.push(() => themed.disconnect());

			// ---- the loop
			let last = performance.now();
			let traced = 0;
			let slow = 0;
			let frames = 0;
			let ratio = mlMap.getPixelRatio();
			const ease = (from: number, to: number, dt: number, rate: number) => {
				const next = from + (to - from) * (1 - Math.exp(-dt * rate));
				return Math.abs(to - next) < 0.0005 ? to : next;
			};
			const pin = (id: string, at: Pt, turn = '') => {
				const el = els[id];
				if (!el) return;
				const p = mlMap.project(toLonLat(at));
				el.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0)${turn}`;
				el.style.visibility = p.y < clearTop ? 'hidden' : '';
			};
			const label = () => {
				for (const t of tags) pin(t.id, t.at);
				for (const p of PINS) pin(p.l, p.at);
				const [a, b] = [riverAt - 6, riverAt + 6].map((i) =>
					mlMap.project(toLonLat([river[i], river[i + 1]]))
				);
				let deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
				if (Math.abs(deg) > 90) deg += 180;
				pin('river', [river[riverAt], river[riverAt + 1]], ` rotate(${deg.toFixed(1)}deg)`);
			};
			const frame = (now: number) => {
				if (gone || failed) return;
				raf = 0;
				const step = now - last;
				const dt = hold ? 0 : Math.min(0.1, step / 1000);
				last = now;
				city.time += dt;
				city.rise += dt;
				city.buildings = ease(city.buildings, layers.buildings ? 1 : 0, dt, 5);
				city.route = ease(city.route, layers.route ? 1 : 0, dt, 9);
				cam.zoom = ease(cam.zoom, zoom, dt, 5);
				cam.bearing = ease(cam.bearing, bearing, dt, 3.5);
				goal.x = draggable ? goal.x : shift * (view?.mpp ?? 1);
				pan.x = ease(pan.x, goal.x, dt, draggable ? 9 : 30);
				pan.y = ease(pan.y, goal.y, dt, 9);
				syncLayers();
				if (traced < 1) {
					traced = Math.min(1, Math.max(0, (city.time - 0.9) / 1.8));
					mlMap.setPaintProperty(
						'zone',
						'line-gradient',
						zoneTrace(1 - (1 - traced) ** 2, colours.primary)
					);
				}
				place();
				label();
				mlMap.redraw();
				if (failed) return;
				if (!shown) {
					shown = true;
					onStatus('ready');
				}
				// Too slow for this screen: draw fewer pixels, down to 0.75 per CSS pixel
				if (!hold && ++frames > 90 && step < 250) {
					slow += step;
					if (frames >= 150) {
						if (slow / 60 > 24 && ratio > 0.75) {
							ratio = Math.max(0.75, ratio * 0.8);
							mlMap.setPixelRatio(ratio);
						}
						frames = 90;
						slow = 0;
					}
				}
				if (visible) raf = requestAnimationFrame(frame);
			};
			const watch = new IntersectionObserver(([e]) => {
				visible = e.isIntersecting;
				if (visible && !raf && !gone && !failed) {
					last = performance.now();
					raf = requestAnimationFrame(frame);
				}
			});
			watch.observe(box);
			cleanups.push(() => watch.disconnect());
			raf = requestAnimationFrame(frame);
		}
		start().catch(fail);

		return () => {
			gone = true;
			cancelAnimationFrame(raf);
			for (const c of cleanups.reverse()) c();
		};
	});
</script>

<div
	aria-hidden="true"
	class="hero-live absolute inset-0 touch-pan-y select-none {draggable
		? grabbing
			? 'cursor-grabbing'
			: 'cursor-grab'
		: 'pointer-events-none'}"
	onpointerdown={dragStart}
	onpointermove={dragMove}
	onpointerup={dragEnd}
	onpointercancel={dragEnd}
>
	<div
		bind:this={box}
		class="absolute inset-0 transition-opacity duration-500 {shown ? 'opacity-100' : 'opacity-0'}"
	></div>
</div>
<!-- Labels and pins, over the clouds that hero.svelte draws above the map. -->
<div aria-hidden="true" class="pointer-events-none absolute inset-0 z-[2] overflow-hidden">
	{#if shown && !hold}
		<span bind:this={els.river} class="tag">
			<span class="river">Sungai</span>
		</span>
		{#each tags as t (t.id)}
			<div bind:this={els[t.id]} class="tag" hidden={!t.show}>
				<div class="map-drop" style="animation-delay: {t.delay}s">
					<span class="chip">{t.text}</span>
					<span class="dot"></span>
				</div>
			</div>
		{/each}
		{#each PINS as p (p.l)}
			<div bind:this={els[p.l]} class="tag" hidden={!layers.route}>
				<svg
					class="map-drop absolute -top-[45px] -left-[17px] overflow-visible"
					style="animation-delay: 1.2s"
					width="34"
					height="46"
					viewBox="0 0 34 46"
				>
					<path
						d="M17 1C8.2 1 1 7.9 1 16.6 1 28.2 17 45 17 45s16-16.8 16-28.4C33 7.9 25.8 1 17 1z"
						fill={p.fill}
						stroke="#fff"
						stroke-width="2.5"
					/>
					<text
						x="17"
						y="22"
						text-anchor="middle"
						font-family="Figtree, sans-serif"
						font-size="15"
						font-weight="900"
						fill="#fff">{p.l}</text
					>
				</svg>
			</div>
		{/each}
	{/if}
</div>

<style>
	/* The few rules of maplibre-gl.css a map without controls needs. */
	.hero-live :global(.maplibregl-canvas) {
		position: absolute;
		top: 0;
		left: 0;
	}
	.hero-live :global(.maplibregl-map) {
		position: absolute;
		overflow: hidden;
	}
	.hero-live :global(.maplibregl-canary) {
		background-color: salmon;
	}
	.hero-live :global(.maplibregl-control-container) {
		display: none;
	}
	.tag {
		position: absolute;
		top: 0;
		left: 0;
		will-change: transform;
	}
	.chip {
		position: absolute;
		bottom: 2px;
		left: 0;
		translate: -50% 0;
		padding: 3px 9px;
		border: 1px solid var(--border);
		border-radius: 7px;
		background: color-mix(in srgb, var(--card) 92%, transparent);
		color: var(--foreground);
		font:
			11.5px/1.3 'JetBrains Mono',
			monospace;
		white-space: nowrap;
	}
	.dot {
		position: absolute;
		top: -3.75px;
		left: -3.75px;
		width: 7.5px;
		height: 7.5px;
		border: 1.5px solid #fff;
		border-radius: 50%;
		background: var(--primary);
	}
	.river {
		position: absolute;
		translate: -50% -50%;
		color: #4a8baa;
		font:
			italic 600 15px Figtree,
			sans-serif;
		letter-spacing: 3px;
	}
</style>
