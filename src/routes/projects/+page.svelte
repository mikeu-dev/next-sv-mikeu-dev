<script lang="ts">
	import type { PageData } from './$types';
	import type { Project } from '#lib/types.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import SEO from '#lib/components/seo/seo.svelte';
	import PageHeader from '#lib/components/guest/map/page-header.svelte';
	import MapThumb from '#lib/components/guest/map/map-thumb.svelte';
	import { optimizeImage } from '#lib/utils/image.util.js';
	import { toMapProjects } from '#lib/components/guest/map/project-geo.js';
	import plotsScene from '#lib/assets/scenes/projects-plots.svg?raw';
	import { onMount } from 'svelte';
	import { loadFlip, prefersReducedMotion } from '#lib/motion/motion.js';

	let { data }: { data: PageData } = $props();
	const locale = getLocale();

	let initial = $derived(
		((data.projects as Record<string, Project[]>)[locale] ||
			(data.projects as Record<string, Project[]>)['id'] ||
			[]) as Project[]
	);

	// All projects are loaded up front so search, tag filters and the map cover the whole catalog.
	let all = $derived(toMapProjects(initial, locale, localizeHref));

	// Filters
	const ALL = '__all__';
	let q = $state('');
	let tag = $state(ALL);
	let sort = $state<'date' | 'az'>('date');
	let view = $state<'grid' | 'map'>('grid');
	let selectedId = $state<string | null>(null);

	let allTags = $derived([...new Set(all.flatMap((p) => p.tags))]);
	let list = $derived.by(() => {
		const query = q.trim().toLowerCase();
		const out = all.filter(
			(p) =>
				(tag === ALL || p.tags.includes(tag)) &&
				(!query || `${p.title} ${p.description} ${p.tags.join(' ')}`.toLowerCase().includes(query))
		);
		return sort === 'az'
			? [...out].sort((a, b) => a.title.localeCompare(b.title))
			: [...out].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
	});
	let selected = $derived(list.find((p) => p.project.id === selectedId) ?? list[0]);

	// Filtering, sorting and searching glide the cards to their new places (GSAP
	// Flip) instead of letting the grid jump. Loaded lazily, skipped for reduced motion.
	type FlipKit = Awaited<ReturnType<typeof loadFlip>>;
	let flipKit: FlipKit | null = null;
	let grid = $state<HTMLElement>();
	let flipState: ReturnType<FlipKit['Flip']['getState']> | null = null;
	let flipTween: ReturnType<FlipKit['Flip']['from']> | null = null;

	onMount(() => {
		if (prefersReducedMotion()) return;
		loadFlip()
			.then((kit) => (flipKit = kit))
			.catch(() => {});
		return () => flipTween?.kill();
	});

	// Before the grid re-renders: remember where every card is.
	// (Reading `list` makes this run ahead of every change to the cards.)
	$effect.pre(() => {
		if (list && flipKit && grid && !prefersReducedMotion())
			flipState = flipKit.Flip.getState(grid.children);
	});

	// After it re-renders: animate from the remembered places to the new ones.
	$effect(() => {
		const state = list && flipState;
		flipState = null;
		if (!state || !flipKit || !grid) return;
		const { gsap, Flip, ScrollTrigger } = flipKit;
		const el = grid;
		const cards = Array.from(el.children);
		flipTween?.kill();
		el.classList.add('is-flipping');
		flipTween = Flip.from(state, {
			targets: cards,
			duration: 0.55,
			ease: 'power3.inOut',
			stagger: 0.02,
			onEnter: (entering) =>
				gsap.fromTo(
					entering,
					{ opacity: 0, scale: 0.94 },
					{ opacity: 1, scale: 1, duration: 0.45, delay: 0.15, ease: 'power2.out' }
				),
			onComplete: () => {
				el.classList.remove('is-flipping');
				gsap.set(cards, { clearProps: 'transform' });
				// Cards moved: let the scroll reveals measure them again.
				ScrollTrigger.refresh();
			}
		});
	});

	function reset() {
		q = '';
		tag = ALL;
	}

	const segBtn = (on: boolean, i: number) =>
		`flex min-h-11 items-center gap-2 px-4 text-[15px] font-extrabold transition-colors ${i % 2 ? 'rounded-leaf-sm-r' : 'rounded-leaf-sm'} ${on ? 'bg-white text-[#25272b] shadow-[0_4px_10px_rgba(30,32,38,.1)]' : 'text-muted-foreground hover:text-foreground'}`;
	const chip = (on: boolean, i: number) =>
		`min-h-11 px-4 text-[15px] font-extrabold transition-colors ${i % 2 ? 'rounded-leaf-r' : 'rounded-leaf'} ${on ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground hover:bg-white dark:hover:bg-white/10'}`;
</script>

<SEO title={m.projects_title()} description={m.projects_subtitle()} />

<PageHeader
	eyebrow={m.gis_projects_eyebrow({ count: String(all.length).padStart(2, '0') })}
	title={m.gis_projects_title()}
	lead={m.gis_projects_lead()}
	scene={plotsScene}
/>

<div
	class="mx-auto box-border flex max-w-[1440px] flex-col gap-6 px-[clamp(16px,4vw,56px)] pt-10 pb-24"
>
	<div class="shard flex flex-wrap items-center gap-2.5 rounded-[30px] bg-card p-3">
		<label
			class="flex min-h-[52px] flex-[1_1_320px] items-center gap-2.5 rounded-leaf bg-well px-[18px]"
		>
			<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
				<circle cx="9" cy="9" r="6" fill="none" stroke="var(--muted-foreground)" stroke-width="2" />
				<path
					d="M14 14l4 4"
					stroke="var(--muted-foreground)"
					stroke-width="2"
					stroke-linecap="round"
				/>
			</svg>
			<span class="sr-only">{m.gis_search_projects()}</span>
			<input
				type="search"
				bind:value={q}
				placeholder={m.gis_search_projects()}
				class="min-w-0 flex-1 border-0 bg-transparent text-base font-semibold text-foreground outline-none placeholder:text-muted-foreground"
			/>
		</label>
		<div role="group" aria-label={m.gis_sort_label()} class="flex gap-1 rounded-leaf bg-well p-1">
			<button
				type="button"
				aria-pressed={sort === 'date'}
				onclick={() => (sort = 'date')}
				class={segBtn(sort === 'date', 0)}>{m.gis_sort_latest()}</button
			>
			<button
				type="button"
				aria-pressed={sort === 'az'}
				onclick={() => (sort = 'az')}
				class={segBtn(sort === 'az', 1)}>{m.gis_sort_az()}</button
			>
		</div>
		<div role="group" aria-label={m.gis_view_label()} class="flex gap-1 rounded-leaf bg-well p-1">
			<button
				type="button"
				aria-pressed={view === 'grid'}
				onclick={() => (view = 'grid')}
				class={segBtn(view === 'grid', 0)}
			>
				<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
					<path
						d="M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linejoin="round"
					/>
				</svg>
				{m.gis_view_list()}
			</button>
			<button
				type="button"
				aria-pressed={view === 'map'}
				onclick={() => (view = 'map')}
				class={segBtn(view === 'map', 1)}
			>
				<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
					<path
						d="M1 3l4.5-1.5 5 1.5L15 1.5V13l-4.5 1.5-5-1.5L1 14.5zM5.5 1.5V13M10.5 3v11.5"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linejoin="round"
					/>
				</svg>
				{m.gis_view_map()}
			</button>
		</div>
	</div>

	{#if allTags.length}
		<div role="group" aria-label={m.gis_filter_tech()} class="flex flex-wrap gap-2">
			<button
				type="button"
				aria-pressed={tag === ALL}
				onclick={() => (tag = ALL)}
				class={chip(tag === ALL, 0)}>{m.gis_all()}</button
			>
			{#each allTags as t, i (t)}
				<button
					type="button"
					aria-pressed={tag === t}
					onclick={() => (tag = t)}
					class={chip(tag === t, i + 1)}>{t}</button
				>
			{/each}
		</div>
	{/if}

	<p aria-live="polite" class="m-0 font-mono text-sm text-muted-foreground">
		{m.gis_count({ shown: list.length, total: all.length })}{tag !== ALL ? ` · ${tag}` : ''}
	</p>

	{#if list.length === 0}
		<div
			class="flex flex-col items-center gap-3 rounded-[30px] border-[1.5px] border-dashed border-line-strong bg-card px-6 py-14 text-center"
		>
			<svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
				<circle
					cx="24"
					cy="24"
					r="18"
					fill="none"
					stroke="var(--line-strong)"
					stroke-width="3"
					stroke-dasharray="6 6"
				/>
				<path
					d="M17 31l14-14M31 31L17 17"
					stroke="var(--line-strong)"
					stroke-width="3"
					stroke-linecap="round"
				/>
			</svg>
			<span class="text-xl font-black">{m.gis_empty_area()}</span>
			<button type="button" onclick={reset} class="btn-pill-line text-[15px]"
				>{m.gis_reset()}</button
			>
		</div>
	{:else if view === 'grid'}
		<div
			bind:this={grid}
			class="grid grid-cols-[repeat(auto-fill,minmax(min(340px,100%),1fr))] items-start gap-x-2.5 gap-y-5"
		>
			{#each list as p, i (p.project.id)}
				{@const right = i % 2 === 1}
				<a
					href={p.href}
					data-flip-id={p.project.id}
					class="map-reveal shard lift flex min-w-0 flex-col text-foreground no-underline"
				>
					<span
						class="tab flex h-11 max-w-[calc(100%-30px)] items-center gap-2 px-5 font-mono text-xs font-semibold text-primary {right
							? 'tab-l self-end'
							: 'tab-r self-start'}"
					>
						<svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true" class="flex-none">
							<path
								d="M4 7l6-4 6 4-2 9H6z"
								fill="none"
								stroke="var(--route)"
								stroke-width="2"
								stroke-linejoin="round"
							/>
						</svg>
						<span class="truncate">{p.code}{p.category ? ` · ${p.category}` : ''}</span>
					</span>
					<span
						class="flex flex-1 flex-col gap-4 bg-card p-3 pb-[22px] {right
							? 'rounded-[30px_0_30px_30px]'
							: 'rounded-[0_30px_30px_30px]'}"
					>
						<span
							class="relative block aspect-video overflow-hidden bg-secondary {right
								? 'rounded-[12px_22px_12px_22px]'
								: 'rounded-[22px_12px_22px_12px]'}"
						>
							{#if p.project.thumbnailUrl}
								<img
									src={optimizeImage(p.project.thumbnailUrl, { width: 800 })}
									alt={p.title}
									width="1600"
									height="900"
									loading="lazy"
									decoding="async"
									class="absolute inset-0 size-full object-cover object-top-left"
								/>
							{:else}
								<MapThumb x={p.x} y={p.y} />
							{/if}
						</span>
						<span class="flex flex-col gap-2 px-2">
							<span class="text-[22px] font-black tracking-[-0.01em]">{p.title}</span>
							<span class="line-clamp-3 text-base leading-normal text-ink-soft"
								>{p.description}</span
							>
							<span class="mt-1 flex flex-wrap gap-1.5">
								{#each p.tags.slice(0, 5) as t, j (t)}
									<span
										class="bg-well px-[11px] py-[5px] text-[13px] font-extrabold {j % 2
											? 'rounded-leaf-sm-r'
											: 'rounded-leaf-sm'}">{t}</span
									>
								{/each}
							</span>
						</span>
					</span>
				</a>
			{/each}
		</div>
	{:else}
		<div class="flex flex-wrap items-start gap-2.5">
			<div
				class="shard relative aspect-[800/520] min-w-0 flex-[999_1_560px] overflow-hidden rounded-[30px] bg-secondary"
			>
				<img
					src="/images/map/flat-basemap.svg"
					alt=""
					aria-hidden="true"
					class="map-art map-mute absolute inset-0 block size-full"
				/>
				{#each list as p (p.project.id)}
					{@const on = selected?.project.id === p.project.id}
					<button
						type="button"
						onclick={() => (selectedId = p.project.id)}
						aria-label={p.title}
						aria-pressed={on}
						class="absolute -mt-[52px] -ml-[22px] h-[52px] w-11 border-0 bg-transparent p-0"
						style="left: {p.x}%; top: {p.y}%"
					>
						{#if on}<span class="map-ring"></span>{/if}
						<svg
							width={on ? 32 : 24}
							height={on ? 43 : 32}
							viewBox="0 0 30 40"
							aria-hidden="true"
							class="absolute bottom-0 left-1/2 -translate-x-1/2"
						>
							<path
								d="M15 1C7.3 1 1 7 1 14.6 1 24.8 15 39 15 39s14-14.2 14-24.4C29 7 22.7 1 15 1z"
								fill={on ? 'var(--primary)' : 'var(--pin-idle)'}
								stroke="#FFFFFF"
								stroke-width="2"
							/>
							<circle cx="15" cy="14.5" r="5.5" fill="#FFFFFF" />
						</svg>
					</button>
				{/each}
				<div
					class="glass absolute bottom-4 left-4 rounded-leaf-xs px-3 py-1.5 font-mono text-xs text-ink-soft"
				>
					{m.gis_map_hint()}
				</div>
			</div>
			{#if selected}
				<a
					href={selected.href}
					class="shard lift flex flex-[1_1_320px] flex-col gap-2.5 rounded-[30px_12px_30px_12px] bg-card p-[26px] text-foreground no-underline shadow-[inset_0_0_0_1.5px_var(--primary)]"
				>
					<span class="font-mono text-[13px] font-semibold text-primary"
						>{selected.code}{selected.category ? ` · ${selected.category}` : ''}</span
					>
					<span class="text-[26px] font-black">{selected.title}</span>
					<span class="line-clamp-5 text-base leading-normal text-ink-soft"
						>{selected.description}</span
					>
					<span class="font-extrabold text-primary">{m.gis_work_detail()} →</span>
				</a>
			{/if}
		</div>
	{/if}
</div>
