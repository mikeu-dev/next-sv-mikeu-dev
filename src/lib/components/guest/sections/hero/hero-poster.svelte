<script lang="ts">
	/**
	 * The hero's first paint: the ground plan, inlined, and (on phones, where they
	 * are the largest thing on screen) the buildings. It is what the server sends;
	 * the live map or the full drawn one (hero-map.svelte) then takes its place,
	 * seen through the same camera.
	 */
	import basemapSvg from '#lib/assets/scenes/hero-basemap.svg?raw';
	import { v } from './hero-scene.json';

	let { buildings = false, focusX = 50 }: { buildings?: boolean; focusX?: number } = $props();

	const uid = $props.id();
	const basemap = basemapSvg
		.replace(/^<svg([^>]*?)\swidth="\d+"\sheight="\d+"/, '<svg$1')
		.replace('<svg ', '<svg preserveAspectRatio="xMidYMid slice" class="block size-full" ')
		.replaceAll('river3', `river3-${uid}`)
		.replaceAll('hero-haze', `hero-haze-${uid}`);
	const LAYERS = ['shadows', 'buildings-1', 'buildings-2', 'buildings-3', 'buildings-4'];
</script>

<div aria-hidden="true" class="map-mute pointer-events-none absolute inset-0">
	<div
		class="map-art absolute inset-y-0 aspect-[1440/900] h-full min-w-full"
		style="left: {focusX}%; transform: translateX(-{focusX}%)"
	>
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- static asset from the repo -->
		{@html basemap}
	</div>
	{#if buildings}
		{#each LAYERS as l (l)}
			<!-- desktops never show this copy, so they get an empty picture -->
			<picture>
				<source media="(min-width: 1024px)" srcset="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />
				<img
					src="/images/map/hero-{l}.svg?v={v}"
					alt=""
					decoding="async"
					fetchpriority="high"
					class="map-art absolute inset-0 block size-full object-cover object-center"
				/>
			</picture>
		{/each}
	{/if}
</div>
