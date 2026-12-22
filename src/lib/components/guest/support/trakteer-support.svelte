<script lang="ts">
	import { PUBLIC_TRAKTEER_URL } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';

	// One support box for every page that asks for a Trakteer tip. Renders nothing
	// when PUBLIC_TRAKTEER_URL is unset, so a missing env var never leaves an empty box.
	//  - panel:  small inset box (blog sidebar, Jejak after a note is left)
	//  - banner: full-width card with the shard shadow (project detail, About)
	//  - link:   a plain text link (footer)
	let {
		variant = 'panel',
		title,
		description,
		cta = m.blog_support_cta(),
		class: className = ''
	}: {
		variant?: 'panel' | 'banner' | 'link';
		title?: string;
		description?: string;
		cta?: string;
		class?: string;
	} = $props();
</script>

{#snippet cup()}
	<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" class="flex-none">
		<path
			d="M3.5 7h10v4.5a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4zM13.5 8.5h1.2a2 2 0 0 1 0 4h-1.4M6.5 2.8v1.6M9.5 2.8v1.6"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	</svg>
{/snippet}

{#if PUBLIC_TRAKTEER_URL}
	{#if variant === 'link'}
		<a
			href={PUBLIC_TRAKTEER_URL}
			target="_blank"
			rel="noopener noreferrer"
			class="inline-flex items-center gap-1.5 text-ink-soft underline hover:text-foreground {className}"
			>{@render cup()}{cta}</a
		>
	{:else if variant === 'banner'}
		<aside
			class="shard flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-[12px_30px_12px_30px] bg-card p-[clamp(20px,3vw,32px)] {className}"
		>
			<div class="flex max-w-[640px] flex-col gap-1.5">
				{#if title}
					<span class="text-[clamp(20px,2.2vw,26px)] leading-[1.15] font-black">{title}</span>
				{/if}
				{#if description}
					<span class="text-base leading-normal text-ink-soft">{description}</span>
				{/if}
			</div>
			<a
				href={PUBLIC_TRAKTEER_URL}
				target="_blank"
				rel="noopener noreferrer"
				class="btn-pill-solid min-h-12 text-[15px]">{@render cup()}{cta}</a
			>
		</aside>
	{:else}
		<div class="flex flex-col gap-3 rounded-leaf-r bg-well p-4 {className}">
			{#if title}
				<span class="text-base font-black">{title}</span>
			{/if}
			{#if description}
				<span class="text-sm leading-normal text-ink-soft">{description}</span>
			{/if}
			<a
				href={PUBLIC_TRAKTEER_URL}
				target="_blank"
				rel="noopener noreferrer"
				class="btn-pill-solid min-h-11 text-[15px]">{@render cup()}{cta}</a
			>
		</div>
	{/if}
{/if}
