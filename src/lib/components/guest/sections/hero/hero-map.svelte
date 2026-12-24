<script module lang="ts">
	export type LayerKey = 'buildings' | 'route' | 'buffer' | 'poly';
</script>

<script lang="ts">
	import basemapSvg from '#lib/assets/scenes/hero-basemap.svg?raw';
	import scene from './hero-scene.json';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

	/**
	 * The home hero's city, seen from high between the towers at golden hour:
	 * basemap, vector tiles that load and fade, analysis layers (buffer rings,
	 * A→B route with a moving vehicle, a polygon being digitised), long cast
	 * shadows and 3D buildings rising in.
	 */
	let {
		layers,
		artScale = 1,
		fit = 'object-center',
		focusX = 50,
		rise = true
	}: {
		layers: Record<LayerKey, boolean>;
		artScale?: number;
		/** object-position utility for the raster layers */
		fit?: string;
		/** horizontal focus (%) of the cropped basemap, like object-position x */
		focusX?: number;
		/**
		 * Animate the 3D buildings rising in. Off for the phone hero: the
		 * buildings are the largest image there, so a delayed fade-in made them
		 * a late LCP.
		 */
		rise?: boolean;
	} = $props();

	// The basemap is inlined rather than an <img>: it then paints with the
	// HTML (no request, no image decode) and, not being an image, is no longer
	// the page's LCP element — on phones it was, with ~1.2 s of render delay.
	// Its ids get a per-instance suffix (the hero renders two maps).
	const uid = $props.id();
	const basemap = basemapSvg
		// size attributes of the root <svg> only; the inner rects keep theirs
		.replace(/^<svg([^>]*?)\swidth="\d+"\sheight="\d+"/, '<svg$1')
		.replace('<svg ', '<svg preserveAspectRatio="xMidYMid slice" class="block size-full" ')
		.replaceAll('river3', `river3-${uid}`)
		.replaceAll('hero-haze', `hero-haze-${uid}`);

	// Everything below is pre-projected through the hero's camera by
	// scripts/hero-scene/generate.py, which also draws the basemap, the cast
	// shadows and the four building layers. Re-run it after changing the scene.
	const { tiles, buffer, pins, park, polyScale } = scene;
	const { route: ROUTE, poly: POLY, routeScale: rs } = scene;
	const { traffic, river } = scene;
	const bk = river.boatScale;
	const BUILDINGS = [1, 2, 3, 4];
	// y and width in % of the frame; negative delays spread them out at load
	const CLOUDS = [
		{ y: 4, w: 38, dur: 80, delay: -30 },
		{ y: 30, w: 30, dur: 105, delay: -70 },
		{ y: 52, w: 44, dur: 125, delay: -15 },
		{ y: 70, w: 28, dur: 95, delay: -60 }
	];
	const FLOCKS = [
		{
			d: 'M-80 330C300 250 620 380 900 280S1300 170 1540 210',
			delay: 1,
			birds: [
				[0, 0, 1],
				[-16, -10, 0.8],
				[-18, 12, 0.85],
				[-34, -4, 0.7],
				[-30, 22, 0.7]
			]
		},
		{
			d: 'M1540 600C1200 520 980 610 760 520S300 450 -80 500',
			delay: 9,
			birds: [
				[0, 0, 0.75],
				[-14, 9, 0.65],
				[-12, -9, 0.6]
			]
		}
	];
	// Labels say what the two analysis layers mean. Monospace, so the chip's
	// width follows from the character count.
	const chip = (x: number, y: number, text: string, delay: number) => ({
		x,
		y,
		text,
		delay,
		w: text.length * 6.9 + 18
	});
	const [parkX, parkY] = park.at;
	const [pierX, pierY] = buffer.centre;
	const parkLabel = $derived(m.gis_hero_park({ ha: park.ha.toLocaleString(getLocale()) }));
	const labels = $derived([
		...(layers.poly ? [chip(parkX, parkY, parkLabel, 3.2)] : []),
		...(layers.buffer ? [chip(pierX, pierY - 6, m.gis_hero_pier(), 3.6)] : [])
	]);
	const crop = $derived(`left: ${focusX}%; transform: translateX(-${focusX}%)`);
</script>

<div
	aria-hidden="true"
	class="map-mute pointer-events-none absolute inset-0 transition-transform duration-700 ease-out"
	style="transform: scale({artScale}); transform-origin: 62% 55%"
>
	<!-- Cover-crop like object-fit: cover, focused at focusX%. -->
	<div class="map-art absolute inset-y-0 aspect-[1440/900] h-full min-w-full" style={crop}>
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- static asset from the repo -->
		{@html basemap}
	</div>
	{#if layers.buildings}
		<img
			src="/images/map/hero-shadows.svg?v={scene.v}"
			alt=""
			loading={rise ? 'lazy' : 'eager'}
			decoding="async"
			class="map-art {rise ? 'map-shade' : ''} absolute inset-0 block size-full object-cover {fit}"
		/>
	{/if}
	<!-- The overlays share the basemap's crop, so they stay on it on phones too. -->
	<div class="map-art absolute inset-y-0 aspect-[1440/900] h-full min-w-full" style={crop}>
		<svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" class="block size-full">
			<!-- City life on the ground: the current, boats, traffic. Buildings
			     in front hide them, as they would from up here. -->
			{#each river.flow as d, i (i)}
				<path
					class="hero-flow"
					style="animation-duration: {7 + i * 1.5}s"
					{d}
					fill="none"
					stroke="#fff"
					stroke-width="1.6"
					stroke-linecap="round"
					stroke-dasharray="14 34"
					opacity=".55"
				/>
			{/each}
			{#each river.boats as b, i (i)}
				<g
					class="hero-boat {b.back ? 'is-back' : ''}"
					style="offset-path: path('{b.d}'); animation-duration: {b.dur}s; animation-delay: {b.delay}s"
				>
					<path
						d="M{-10 * bk} 0L{-46 * bk} {-11 * bk}M{-10 * bk} 0L{-46 * bk} {11 * bk}"
						stroke="#fff"
						stroke-width={1.6 * bk}
						opacity=".7"
					/>
					<path
						d="M{-11 * bk} {-4 * bk}H{6 * bk}Q{13 * bk} 0 {6 * bk} {4 * bk}H{-11 * bk}Z"
						fill={b.c}
						stroke="#5B6570"
						stroke-width={0.6 * bk}
					/>
					<rect
						x={-7 * bk}
						y={-2.2 * bk}
						width={7 * bk}
						height={4.4 * bk}
						rx={bk}
						fill="#F7F6F2"
						stroke="#5B6570"
						stroke-width={0.5 * bk}
					/>
				</g>
			{/each}
			{#each traffic as car, i (i)}
				<rect
					class="hero-traffic"
					style="offset-path: path('{car.d}'); animation-duration: {car.dur}s; animation-delay: {car.delay}s"
					x={-car.w / 2}
					y={-car.h / 2}
					width={car.w}
					height={car.h}
					rx={car.h / 3}
					fill={car.c}
					stroke="#4A4F57"
					stroke-opacity=".45"
					stroke-width=".6"
				/>
			{/each}
			{#if layers.buffer}
				<!-- 100 m and 200 m on foot from the pier -->
				<g class="hero-reach">
					<path
						d={buffer.outer}
						fill="var(--primary)"
						fill-opacity=".08"
						stroke="var(--primary)"
						stroke-width="2"
					/>
					<path
						d={buffer.inner}
						fill="var(--primary)"
						fill-opacity=".08"
						stroke="var(--primary)"
						stroke-width="1.5"
						stroke-dasharray="7 6"
					/>
				</g>
				<path d={buffer.pier} fill="#9C7A55" stroke="#fff" stroke-width="1.2" />
			{/if}
			{#if layers.route}
				<path
					d={ROUTE}
					fill="none"
					stroke="#fff"
					stroke-width={22 * rs}
					stroke-linejoin="round"
					stroke-linecap="round"
				/>
				<path
					d={ROUTE}
					fill="none"
					stroke="var(--route)"
					stroke-width={12 * rs}
					stroke-linejoin="round"
					stroke-linecap="round"
				/>
				<path
					class="map-flow-dots"
					d={ROUTE}
					fill="none"
					stroke="#fff"
					stroke-width={4 * rs}
					stroke-linecap="round"
				/>
				<circle
					class="hero-car"
					r={15 * rs}
					fill="#D9733A"
					stroke="#fff"
					stroke-width={5 * rs}
					style="offset-path: path('{ROUTE}')"
				/>
			{/if}
			{#if layers.poly}
				<!-- Taman Kota's boundary, traced once -->
				<path class="hero-pfill" d={POLY} fill="var(--primary)" fill-opacity=".14" />
				<path
					class="hero-pline"
					pathLength="1"
					d={POLY}
					fill="none"
					stroke="var(--primary)"
					stroke-width={3.5 * polyScale}
					stroke-linejoin="round"
				/>
			{/if}
			{#each tiles as t (t.label)}
				<g class="hero-tile" style="animation-delay: {t.delay}s">
					<path d={t.d} fill="#F2EFE9" />
					<path d={t.inner} fill="none" stroke="#B9B0A0" stroke-dasharray="6 6" />
					<text
						transform="matrix({t.m})"
						font-family="JetBrains Mono, monospace"
						font-size="17"
						fill="#8A7F6C">{t.label}</text
					>
				</g>
			{/each}
		</svg>
	</div>
	<!-- Shadows of the clouds drifting below the camera, on the ground. -->
	<div class="absolute inset-0 overflow-hidden">
		{#each CLOUDS as c, i (i)}
			<div class="hero-drift" style="animation-duration: {c.dur}s; animation-delay: {c.delay}s">
				<div class="hero-cloud-shadow" style="top: {c.y + 14}%; width: {c.w}%"></div>
			</div>
		{/each}
	</div>
	{#if layers.buildings}
		{#each BUILDINGS as n (n)}
			<img
				src="/images/map/hero-buildings-{n}.svg?v={scene.v}"
				alt=""
				loading={rise ? 'lazy' : 'eager'}
				decoding="async"
				fetchpriority={rise ? 'low' : 'high'}
				class="map-art {rise ? 'map-rise' : ''} absolute inset-0 block size-full object-cover {fit}"
				style={rise ? `animation-delay: ${0.7 + n * 0.3}s` : undefined}
			/>
		{/each}
	{/if}
	<!-- Wind at our height: clouds and birds pass between the camera and the
	     city, which is what makes it read as a view from above. -->
	<div data-hero-sky class="absolute inset-0 overflow-hidden">
		{#each CLOUDS as c, i (i)}
			<div class="hero-drift" style="animation-duration: {c.dur}s; animation-delay: {c.delay}s">
				<div class="hero-cloud" style="top: {c.y}%; width: {c.w}%"></div>
			</div>
		{/each}
		<svg
			viewBox="0 0 1440 900"
			preserveAspectRatio="xMidYMid slice"
			class="absolute inset-0 block size-full"
		>
			{#each FLOCKS as f, i (i)}
				<g class="hero-flock" style="offset-path: path('{f.d}'); animation-delay: {f.delay}s">
					{#each f.birds as [bx, by, bs], j (j)}
						<path
							class="hero-bird"
							style="animation-delay: {j * 0.13}s"
							transform="translate({bx * 1.8} {by * 1.8}) scale({bs * 1.8})"
							d="M-7 0Q-3.5-4 0 0Q3.5-4 7 0"
							fill="none"
							stroke="#3F4148"
							stroke-width="2.2"
							stroke-linecap="round"
						/>
					{/each}
				</g>
			{/each}
		</svg>
	</div>
	<!-- Golden-hour air over the buildings: sun glow, far haze, vignette. -->
	<div class="hero-air absolute inset-0"></div>
	{#if layers.route}
		<div class="absolute inset-y-0 aspect-[1440/900] h-full min-w-full" style={crop}>
			<svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" class="block size-full">
				{#each labels as t (t.text)}
					<g class="map-drop" style="animation-delay: {t.delay}s">
						<g transform="translate({t.x} {t.y})">
							<rect
								x={-t.w / 2}
								y="-24"
								width={t.w}
								height="22"
								rx="7"
								fill="var(--card)"
								fill-opacity=".92"
								stroke="var(--border)"
							/>
							<text
								y="-9"
								text-anchor="middle"
								font-family="JetBrains Mono, monospace"
								font-size="11.5"
								fill="var(--foreground)">{t.text}</text
							>
							<circle r="3" fill="var(--primary)" stroke="#fff" stroke-width="1.5" />
						</g>
					</g>
				{/each}
				{#each pins as p, i (p.l)}
					<g
						transform="translate({p.at[0] - 17} {p.at[1] - 45})"
						fill={i ? 'var(--primary)' : 'var(--route)'}
					>
						<g class="map-drop" style="animation-delay: 2.4s">
							<path
								d="M17 1C8.2 1 1 7.9 1 16.6 1 28.2 17 45 17 45s16-16.8 16-28.4C33 7.9 25.8 1 17 1z"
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
						</g>
					</g>
				{/each}
			</svg>
		</div>
	{/if}
</div>

<style>
	.hero-air {
		background:
			radial-gradient(60% 55% at 8% 0%, rgb(255 196 128 / 0.32), transparent 70%),
			linear-gradient(to bottom, #ece6dc8c, #ece6dc1f 28%, transparent 46%),
			radial-gradient(120% 90% at 55% 55%, transparent 58%, rgb(60 48 36 / 0.16));
	}
	:global(.dark) .hero-air {
		background:
			radial-gradient(60% 55% at 8% 0%, rgb(240 145 92 / 0.16), transparent 70%),
			linear-gradient(to bottom, #11141799, #11141726 28%, transparent 46%),
			radial-gradient(120% 90% at 55% 55%, transparent 55%, rgb(0 0 0 / 0.35));
	}
	.hero-flow {
		animation: flow linear infinite;
	}
	.hero-boat,
	.hero-traffic {
		offset-rotate: auto;
		animation: travel linear infinite;
	}
	.hero-boat.is-back {
		offset-rotate: auto 180deg;
		animation-direction: reverse;
	}
	.hero-drift {
		position: absolute;
		inset: 0;
		animation: drift linear infinite;
	}
	.hero-cloud,
	.hero-cloud-shadow {
		position: absolute;
		left: 0;
		aspect-ratio: 5 / 2;
	}
	.hero-cloud {
		background:
			radial-gradient(35% 45% at 30% 60%, rgb(255 255 255 / 0.85), transparent 70%),
			radial-gradient(30% 50% at 55% 45%, rgb(255 255 255 / 0.9), transparent 70%),
			radial-gradient(28% 40% at 75% 62%, rgb(255 252 246 / 0.8), transparent 70%),
			radial-gradient(50% 35% at 50% 75%, rgb(255 244 228 / 0.55), transparent 75%);
		filter: blur(4px);
		opacity: 0.92;
	}
	.hero-cloud-shadow {
		background: radial-gradient(48% 42% at 52% 60%, rgb(70 58 44 / 0.24), transparent 72%);
		transform: translateX(14%);
	}
	:global(.dark) .hero-cloud {
		opacity: 0.18;
	}
	:global(.dark) .hero-cloud-shadow {
		opacity: 0.6;
	}
	.hero-flock {
		offset-rotate: 0deg;
		animation: travel 26s linear infinite;
	}
	.hero-bird {
		transform-box: fill-box;
		transform-origin: center;
		animation: flap 0.9s ease-in-out infinite alternate;
	}
	@keyframes flow {
		to {
			stroke-dashoffset: -96;
		}
	}
	@keyframes travel {
		from {
			offset-distance: 0%;
		}
		to {
			offset-distance: 100%;
		}
	}
	@keyframes drift {
		from {
			transform: translateX(-45%);
		}
		to {
			transform: translateX(105%);
		}
	}
	@keyframes flap {
		to {
			scale: 1 0.35;
		}
	}
	.map-shade {
		animation: shade-in 1.6s ease 1.2s both;
	}
	@keyframes shade-in {
		from {
			opacity: 0;
		}
	}
	.hero-tile {
		animation: tileout 0.7s ease both;
	}
	.hero-car {
		offset-rotate: 0deg;
		animation: car 10s ease-in-out infinite alternate;
	}
	.hero-pline {
		stroke-dasharray: 1;
		stroke-dashoffset: 1;
		animation: pline 2.4s ease-out 1.6s forwards;
	}
	.hero-pfill {
		animation: pfill 1s ease 3.6s both;
	}
	.hero-reach {
		transform-box: fill-box;
		transform-origin: center;
		animation: reach 1.4s cubic-bezier(0.2, 0.8, 0.3, 1) 2s both;
	}
	@keyframes tileout {
		0%,
		35% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			visibility: hidden;
		}
	}
	@keyframes car {
		from {
			offset-distance: 0%;
		}
		to {
			offset-distance: 100%;
		}
	}
	@keyframes pline {
		to {
			stroke-dashoffset: 0;
		}
	}
	@keyframes pfill {
		from {
			opacity: 0;
		}
	}
	@keyframes reach {
		from {
			transform: scale(0.2);
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.hero-tile {
			display: none;
		}
		.map-shade,
		.hero-flow,
		.hero-drift,
		.hero-bird {
			animation: none;
		}
		.hero-traffic,
		.hero-flock {
			display: none;
		}
		.hero-boat {
			animation: none;
			offset-distance: 40%;
		}
		.hero-car,
		.hero-pline,
		.hero-pfill,
		.hero-reach {
			animation: none;
		}
		.hero-car {
			offset-distance: 45%;
		}
		.hero-pline {
			stroke-dashoffset: 0;
		}
	}
</style>
