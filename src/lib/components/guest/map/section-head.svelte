<script lang="ts">
	import type { Snippet } from 'svelte';
	import LegendLabel from './legend-label.svelte';

	let {
		id,
		eyebrow,
		title,
		lead,
		children
	}: {
		id: string;
		eyebrow?: string;
		title: string;
		lead?: string;
		/** right-hand action (button / link) */
		children?: Snippet;
	} = $props();
</script>

<div class="map-reveal mb-12 flex flex-wrap items-end justify-between gap-x-8 gap-y-6">
	<div class="flex max-w-[820px] min-w-0 flex-[1_1_480px] flex-col gap-5">
		{#if eyebrow}<LegendLabel text={eyebrow} />{/if}
		<h2 {id} class="display m-0 text-[clamp(38px,5vw,72px)]">
			{title}
		</h2>
		{#if lead}<p class="m-0 max-w-[60ch] text-lg leading-relaxed text-ink-soft">{lead}</p>{/if}
	</div>
	{@render children?.()}
</div>
