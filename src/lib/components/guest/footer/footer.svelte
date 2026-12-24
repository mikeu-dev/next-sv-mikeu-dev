<script lang="ts">
	import { onMount } from 'svelte';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { SocialLink } from '#lib/types.js';
	import TrakteerSupport from '#lib/components/guest/support/trakteer-support.svelte';

	let {
		socials = [],
		visitorStats = { total: 0, today: 0 }
	}: {
		socials?: unknown[];
		visitorStats?: { total: number; today: number };
	} = $props();

	// Purwakarta is UTC+7 (WIB). Rendered client-side only so SSR and
	// hydration never disagree about the second.
	let clock = $state('');
	onMount(() => {
		const tick = () => {
			clock = new Date(Date.now() + 7 * 3600_000).toISOString().slice(11, 19);
		};
		tick();
		const id = setInterval(tick, 1000);
		return () => clearInterval(id);
	});

	let links = $derived(
		(socials as Partial<SocialLink>[]).filter(
			(l): l is SocialLink => typeof l?.href === 'string' && typeof l?.label === 'string'
		)
	);

	const legal = [
		{ href: '/privacy-policy', label: 'Privacy' },
		{ href: '/terms-of-service', label: 'Terms' },
		{ href: '/disclaimer', label: 'Disclaimer' }
	];
</script>

<footer class="shard m-3 sm:m-4">
	<div
		class="flex flex-wrap items-start justify-between gap-x-8 gap-y-5 rounded-[30px] bg-card px-6 py-6 sm:px-7"
	>
		<div class="flex max-w-xl flex-col gap-1.5">
			<span class="display text-[22px]">mikeu<span class="text-primary">.gis</span></span>
			<span class="text-sm text-ink-soft">{m.gis_footer_blurb()}</span>
			<TrakteerSupport
				variant="link"
				cta={m.support_footer_cta()}
				class="mt-1 self-start text-sm font-extrabold"
			/>
			<span class="mt-3 font-mono text-[13px] text-muted-foreground">
				© {new Date().getFullYear()} Riki Ruswandi · {m.gis_footer_clock()}
				<b class="text-foreground tabular-nums">{clock || '--:--:--'}</b> WIB
			</span>
			{#if visitorStats.total > 0}
				<span class="font-mono text-xs text-muted-foreground">
					{m.gis_footer_visitors({
						total: visitorStats.total.toLocaleString(),
						today: visitorStats.today.toLocaleString()
					})}
				</span>
			{/if}
		</div>
		<nav aria-label="Footer" class="flex flex-wrap gap-x-[18px] font-mono text-[13px]">
			{#each links as link (link.href)}
				<a
					href={link.href}
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex min-h-11 items-center text-ink-soft underline decoration-hairline underline-offset-4 hover:text-foreground hover:decoration-route"
					>{link.label}</a
				>
			{/each}
			{#each legal as link (link.href)}
				<a
					href={localizeHref(link.href)}
					class="inline-flex min-h-11 items-center text-ink-soft underline decoration-hairline underline-offset-4 hover:text-foreground hover:decoration-route"
					>{link.label}</a
				>
			{/each}
		</nav>
		<!-- Oversized wordmark sitting on a survey baseline -->
		<div aria-hidden="true" class="relative w-full basis-full overflow-hidden pt-4">
			<div
				class="flex items-center justify-between border-t border-hairline pt-3 font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase"
			>
				<span>6.5569° S · 107.4431° E</span>
				<span>EPSG:4326</span>
			</div>
			<p
				data-wordmark
				class="display m-0 -mb-[0.18em] text-[clamp(64px,22vw,340px)] leading-[0.9] whitespace-nowrap text-foreground/[0.07]"
			>
				mikeu<span class="text-primary/[0.14]">.gis</span>
			</p>
		</div>
	</div>
</footer>
