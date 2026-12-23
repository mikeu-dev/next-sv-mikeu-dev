<script module lang="ts">
	export type LayerKey = 'buildings' | 'route' | 'buffer' | 'poly';
</script>

<script lang="ts">
	import basemapSvg from '#lib/assets/scenes/hero-basemap.svg?raw';
	import scene from './hero-scene.json';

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
	const { tiles, buffer, pins, polyVerts, polyScale } = scene;
	const { route: ROUTE, poly: POLY, routeScale: rs } = scene;
	const BUILDINGS = [1, 2, 3, 4];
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
			{#if layers.buffer}
				{#each [0, 1, 2] as i (i)}
					<path
						class="map-buf"
						style="animation-delay: {i}s"
						d={buffer.outer}
						fill="var(--primary)"
						fill-opacity=".10"
						stroke="var(--primary)"
						stroke-width="2"
					/>
				{/each}
				<path
					d={buffer.inner}
					fill="none"
					stroke="var(--primary)"
					stroke-width="2"
					stroke-dasharray="7 6"
				/>
				<path d={buffer.ring} fill="var(--primary)" stroke="#fff" stroke-width="3.5" />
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
				<path class="hero-pfill" d={POLY} fill="var(--primary)" fill-opacity=".18" />
				<path
					class="hero-pline"
					pathLength="1"
					d={POLY}
					fill="none"
					stroke="var(--primary)"
					stroke-width={5 * polyScale}
					stroke-linejoin="round"
				/>
				{#each polyVerts as [cx, cy], i (i)}
					<circle
						class="hero-vtx"
						style="animation-delay: {i * 0.5}s"
						{cx}
						{cy}
						r={11 * polyScale}
						fill="#fff"
						stroke="var(--primary)"
						stroke-width={5 * polyScale}
					/>
				{/each}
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
	<!-- Golden-hour air over the buildings: sun glow, far haze, vignette. -->
	<div class="hero-air absolute inset-0"></div>
	{#if layers.route}
		<div class="absolute inset-y-0 aspect-[1440/900] h-full min-w-full" style={crop}>
			<svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" class="block size-full">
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
		animation: pline 7s ease infinite;
	}
	.hero-pfill {
		animation: pfill 7s ease infinite;
	}
	.hero-vtx {
		transform-box: fill-box;
		transform-origin: center;
		animation: vtx 7s ease infinite both;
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
		0% {
			stroke-dashoffset: 1;
			opacity: 1;
		}
		40%,
		88% {
			stroke-dashoffset: 0;
			opacity: 1;
		}
		100% {
			stroke-dashoffset: 0;
			opacity: 0;
		}
	}
	@keyframes pfill {
		0%,
		40% {
			opacity: 0;
		}
		52%,
		88% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}
	@keyframes vtx {
		0% {
			transform: scale(0);
		}
		6%,
		88% {
			transform: scale(1);
		}
		100% {
			transform: scale(0);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.hero-tile {
			display: none;
		}
		.map-shade {
			animation: none;
		}
		.hero-car,
		.hero-pline,
		.hero-pfill,
		.hero-vtx {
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
