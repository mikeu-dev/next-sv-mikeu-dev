<script lang="ts">
	/**
	 * A section eyebrow drawn as a map legend: "01 · Proyek" becomes an index
	 * chip ("01") and a label, followed by a hairline to the column edge.
	 */
	let { text, class: klass = '' }: { text: string; class?: string } = $props();

	let parts = $derived.by(() => {
		const hit = text.match(/^\s*(\d{1,3})\s*[·•.-]\s*(.+)$/);
		return hit ? { index: hit[1], label: hit[2] } : { index: '', label: text };
	});
</script>

<p class="legend {klass}">
	{#if parts.index}<span class="legend-index">{parts.index}</span>{/if}
	<span data-scramble>{parts.label}</span>
</p>
