<script lang="ts">
	import type { Project } from '#lib/types.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import SectionHead from '../../map/section-head.svelte';
	import { toMapProjects } from '../../map/project-geo.js';
	import { loadMotion, prefersReducedMotion, scrollToY } from '#lib/motion/motion.js';

	let { projects = [] }: { projects?: Project[] } = $props();
	const locale = getLocale();

	let layerProjects = $derived.by(() => {
		const pinned = projects.filter((p) => p.pinned);
		return toMapProjects((pinned.length ? pinned : projects).slice(0, 6), locale, localizeHref);
	});

	let activeIndex = $state(0);
	let touring = $state(true);
	let active = $derived(layerProjects[Math.min(activeIndex, layerProjects.length - 1)]);

	const ZOOM = 1.6;
	// Fly to the active pin, clamped so the zoomed map never shows its edges.
	const clampPan = (v: number) => Math.min(0, Math.max(100 - 100 * ZOOM, v));
	let tx = $derived(active ? clampPan(50 - ZOOM * active.x) : 0);
	let ty = $derived(active ? clampPan(50 - ZOOM * active.y) : 0);
	const leaf = (i: number) => (i % 2 ? 'rounded-leaf-r' : 'rounded-leaf');
	const leafSm = (i: number) => (i % 2 ? 'rounded-leaf-sm-r' : 'rounded-leaf-sm');

	const dateFmt = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
		month: 'long',
		year: 'numeric'
	});

	let section = $state<HTMLElement>();
	let inView = false;
	// The timer tour waits while the pointer or the focus is on the panels, so a
	// layer never changes under someone who is reading it or about to click.
	let reading = false;

	// --- GSAP camera ---------------------------------------------------------
	// Once GSAP is in, the map flies between pins the way a map library's
	// flyTo does: it pulls out mid-flight, further for longer hops, then
	// settles back in. On a desktop screen the section also holds still while you
	// scroll, and the scroll steps through the layers one by one.
	type Gsap = Awaited<ReturnType<typeof loadMotion>>['gsap'];
	let gsapRef: Gsap | null = null;
	let flyEl = $state<HTMLElement>();
	let stage = $state<HTMLElement>();
	let flyReady = $state(false);
	let scrollTour = $state(false);
	let tourRange: { start: number; end: number } | null = null;
	// Same query as the fitted layout in <style>: from here up the whole stage
	// fits on screen whichever layer is active, so the section can be held.
	const FITS = '(min-width: 1024px) and (min-height: 600px)';
	// Every layer, the first and last included, gets this much scroll (% of the
	// window height). There is no snap: the stage doesn't move while it is held,
	// so any scroll position inside a layer's share looks the same.
	const LAYER_SCROLL = 55;
	// The layer a click or a page key is scrolling to. Until it arrives, the
	// layers passed on the way are not shown.
	let seeking: number | null = null;
	let seekTimer: ReturnType<typeof setTimeout> | undefined;
	// The play/pause button only makes sense while a timer runs the tour.
	let tourButton = $derived(layerProjects.length > 1 && !scrollTour);
	const cam = { cx: 50, cy: 50, s: ZOOM };
	let flight: { kill(): unknown } | null = null;
	const clampAt = (v: number, s: number) => Math.min(0, Math.max(100 - 100 * s, v));

	function place() {
		if (!flyEl) return;
		const x = clampAt(50 - cam.s * cam.cx, cam.s);
		const y = clampAt(50 - cam.s * cam.cy, cam.s);
		flyEl.style.transform = `translate(${x}%, ${y}%) scale(${cam.s})`;
	}

	function flyTo(x: number, y: number) {
		if (!gsapRef) return;
		flight?.kill();
		const from = { ...cam };
		const dist = Math.hypot(x - from.cx, y - from.cy);
		const low = Math.max(1.12, ZOOM - dist / 60);
		const p = { t: 0 };
		flight = gsapRef.to(p, {
			t: 1,
			duration: 0.9 + dist / 90,
			ease: 'power2.inOut',
			onUpdate: () => {
				cam.cx = from.cx + (x - from.cx) * p.t;
				cam.cy = from.cy + (y - from.cy) * p.t;
				cam.s = from.s + (ZOOM - from.s) * p.t - (ZOOM - low) * Math.sin(Math.PI * p.t);
				place();
			}
		});
	}

	$effect(() => {
		const a = active;
		if (flyReady && a) flyTo(a.x, a.y);
	});

	onMount(() => {
		if (prefersReducedMotion()) return;
		let mm: { revert(): void } | null = null;
		let gone = false;
		loadMotion()
			.then(({ gsap, ScrollTrigger }) => {
				if (gone) return;
				gsapRef = gsap;
				if (active) Object.assign(cam, { cx: active.x, cy: active.y, s: ZOOM });
				flyReady = true;
				const media = gsap.matchMedia();
				mm = media;
				media.add(FITS, () => {
					const n = layerProjects.length;
					if (!stage || n < 2) return;
					scrollTour = true;
					const layerAt = (progress: number) => Math.min(n - 1, Math.floor(progress * n));
					const st = ScrollTrigger.create({
						trigger: stage,
						start: 'center center',
						end: `+=${n * LAYER_SCROLL}%`,
						pin: true,
						anticipatePin: 1,
						refreshPriority: 1,
						onUpdate: (self) => {
							const i = layerAt(self.progress);
							if (seeking !== null && seeking !== i) return;
							seeking = null;
							activeIndex = i;
						},
						onRefresh: (self) => (tourRange = { start: self.start, end: self.end })
					});
					tourRange = { start: st.start, end: st.end };
					ScrollTrigger.refresh();

					// A visitor who takes over mid-way is followed from where they are.
					const letGo = () => (seeking = null);
					const onKey = (e: KeyboardEvent) => pageStep(e, n);
					window.addEventListener('wheel', letGo, { passive: true });
					window.addEventListener('touchstart', letGo, { passive: true });
					window.addEventListener('keydown', onKey);
					return () => {
						window.removeEventListener('wheel', letGo);
						window.removeEventListener('touchstart', letGo);
						window.removeEventListener('keydown', onKey);
						clearTimeout(seekTimer);
						seeking = null;
						scrollTour = false;
						tourRange = null;
					};
				});
			})
			.catch(() => {});
		return () => {
			gone = true;
			flight?.kill();
			clearTimeout(seekTimer);
			mm?.revert();
		};
	});

	onMount(() => {
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) touring = false;
		// Tour only while the section is on screen, so visitors arrive at layer 01
		// rather than wherever the timer got to while they read the hero.
		const io = new IntersectionObserver(([e]) => (inView = e.isIntersecting), {
			threshold: 0.25
		});
		if (section) io.observe(section);
		const id = setInterval(() => {
			if (touring && !reading && !scrollTour && inView && layerProjects.length > 1) {
				activeIndex = (activeIndex + 1) % layerProjects.length;
			}
		}, 4200);
		return () => {
			clearInterval(id);
			io.disconnect();
		};
	});

	function pick(i: number) {
		activeIndex = i;
		touring = false;
		// While the scroll drives the tour, picking a layer scrolls to it.
		const r = tourRange;
		const n = layerProjects.length;
		if (!scrollTour || !r || n < 2) return;
		seeking = i;
		clearTimeout(seekTimer);
		seekTimer = setTimeout(() => (seeking = null), 1500);
		scrollToY(r.start + ((r.end - r.start) * (i + 0.5)) / n);
	}

	// Page Down, Page Up and Space move nearly a full window, more than one layer's
	// share, so inside the held section they go one layer at a time instead.
	function pageStep(e: KeyboardEvent, n: number) {
		const r = tourRange;
		if (!r || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
		const el = e.target as Element | null;
		if (el?.closest?.('input, textarea, select, [contenteditable], dialog, [role="dialog"]')) return;
		const space = e.key === ' ';
		if (space && el?.closest?.('a, button, summary')) return;
		const down = e.key === 'PageDown' || (space && !e.shiftKey);
		if (!down && e.key !== 'PageUp' && !space) return;
		const y = window.scrollY;
		const page = window.innerHeight * 0.875;
		let i: number;
		if (down) {
			if (y >= r.end || y + page <= r.start) return;
			i = y < r.start ? 0 : activeIndex + 1;
		} else {
			if (y <= r.start || y - page >= r.end) return;
			i = y > r.end ? n - 1 : activeIndex - 1;
		}
		if (i < 0 || i >= n) return;
		e.preventDefault();
		pick(i);
	}
</script>

<section
	aria-labelledby="work-h"
	class="mx-auto box-border max-w-[1440px] px-[clamp(16px,4vw,56px)] py-[clamp(56px,7vw,100px)]"
	bind:this={section}
>
	<SectionHead id="work-h" eyebrow={m.gis_work_eyebrow()} title={m.gis_work_title()} />

	{#if !active}
		<p
			class="m-0 rounded-[30px] bg-card p-10 text-center text-lg font-extrabold text-muted-foreground"
		>
			{m.gis_work_empty()}
		</p>
	{:else}
		<!-- Pointer and focus only pause the timer tour; nothing here is a control. -->
		<div
			bind:this={stage}
			role="presentation"
			class="stage map-reveal flex flex-wrap items-start gap-2.5"
			onpointerenter={(e) => (reading = e.pointerType === 'mouse')}
			onpointerleave={() => (reading = false)}
			onfocusin={() => (reading = true)}
			onfocusout={() => (reading = false)}
		>
			<!-- Layer list -->
			<div class="shard flex min-w-0 flex-[1_1_330px] flex-col">
				<div class="tab tab-r flex h-[62px] items-center gap-3.5 self-start px-6">
					<span class="text-lg font-black">{m.gis_work_layers()}</span>
					<span class="font-mono text-[13px] text-muted-foreground">
						{String(activeIndex + 1).padStart(2, '0')} / {String(layerProjects.length).padStart(
							2,
							'0'
						)}
					</span>
				</div>
				<div
					role="group"
					aria-label={m.gis_work_layers()}
					class="layers flex flex-col gap-2 rounded-[0_30px_30px_30px] bg-card p-3"
				>
					{#each layerProjects as p, i (p.project.id)}
						{@const on = i === activeIndex}
						<button
							type="button"
							onclick={() => pick(i)}
							aria-pressed={on}
							class="layer ms flex min-h-[72px] items-center gap-3.5 px-3.5 py-3 text-left text-foreground {leaf(
								i
							)} {on
								? 'bg-white shadow-[0_6px_16px_rgba(30,32,38,.12),inset_0_0_0_1.5px_var(--primary)] dark:bg-white/10'
								: 'hover:bg-white/60 dark:hover:bg-white/5'}"
						>
							<span
								class="ms flex size-[42px] flex-none items-center justify-center {on
									? `${leafSm(i + 1)} bg-primary text-primary-foreground`
									: `${leafSm(i)} bg-well text-route-ink`}"
							>
								<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
									<path
										d={p.icon}
										fill="none"
										stroke="currentColor"
										stroke-width="2.2"
										stroke-linejoin="round"
										stroke-linecap="round"
									/>
								</svg>
							</span>
							<span class="flex min-w-0 flex-1 flex-col gap-0.5">
								<span class="layer-title text-[17px] font-extrabold">{p.title}</span>
								{#if p.category}
									<span class="truncate text-sm text-muted-foreground">{p.category}</span>
								{/if}
							</span>
							<span class="font-mono text-xs text-muted-foreground">{p.code}</span>
						</button>
					{/each}
				</div>
			</div>

			<!-- Map + detail -->
			<div class="shard relative flex min-w-0 flex-[999_1_560px] flex-col">
				<div
					class="tab tab-r flex h-[62px] min-w-0 items-center gap-2.5 px-4 {tourButton
						? 'mr-[230px] max-sm:mr-[150px]'
						: 'self-start'}"
				>
					<span
						class="flex-none rounded-leaf-xs bg-primary px-2.5 py-[5px] font-mono text-xs font-semibold text-primary-foreground"
						>{active.code}</span
					>
					<span class="truncate text-base font-black">{active.title}</span>
				</div>
				{#if tourButton}
					<button
						type="button"
						onclick={() => (touring = !touring)}
						class="absolute top-0 right-0 flex h-[52px] w-[220px] items-center justify-center gap-2.5 rounded-leaf-r bg-card text-base font-extrabold text-foreground max-sm:w-[140px]"
					>
						<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
							{#if touring}
								<rect x="3" y="2" width="3.5" height="12" rx="1.5" fill="var(--route)" />
								<rect x="9.5" y="2" width="3.5" height="12" rx="1.5" fill="var(--route)" />
							{:else}
								<path
									d="M4 2.5l9 5.5-9 5.5z"
									fill="var(--route)"
									stroke="var(--route)"
									stroke-width="1.5"
									stroke-linejoin="round"
								/>
							{/if}
						</svg>
						{touring ? m.gis_work_tour_pause() : m.gis_work_tour_play()}
					</button>
				{/if}
				<div class="panel flex flex-col rounded-[0_30px_30px_30px] bg-card p-2.5">
					<div
						role="img"
						aria-label={m.gis_work_map_label()}
						class="map relative aspect-[800/460] overflow-hidden rounded-[22px_12px_22px_12px] bg-secondary"
					>
						<div
							bind:this={flyEl}
							class="absolute inset-0 origin-top-left"
							class:fly={!flyReady}
							style={flyReady ? undefined : `transform: translate(${tx}%, ${ty}%) scale(${ZOOM})`}
						>
							<img
								src="/images/map/flat-basemap.svg"
								alt=""
								aria-hidden="true"
								loading="lazy"
								decoding="async"
								class="map-art map-mute absolute inset-0 block size-full object-cover"
							/>
							{#each layerProjects as p, i (p.project.id)}
								{@const on = i === activeIndex}
								{@const pw = on ? 22 : 16}
								<div class="absolute size-0" style="left: {p.x}%; top: {p.y}%">
									{#if on}<span class="map-ring"></span><span class="map-ring r2"></span>{/if}
									<svg
										width={pw}
										height={Math.round((pw * 4) / 3)}
										viewBox="0 0 30 40"
										aria-hidden="true"
										class="absolute transition-all duration-400"
										style="left: {-pw / 2}px; top: {-Math.round((pw * 4) / 3)}px"
									>
										<path
											d="M15 1C7.3 1 1 7 1 14.6 1 24.8 15 39 15 39s14-14.2 14-24.4C29 7 22.7 1 15 1z"
											fill={on ? 'var(--primary)' : 'var(--pin-idle)'}
											stroke="#FFFFFF"
											stroke-width="2"
										/>
										<circle cx="15" cy="14.5" r="5.5" fill="#FFFFFF" />
									</svg>
								</div>
							{/each}
						</div>
						{#if active.project.thumbnailUrl}
							<!-- Callout: the active layer's screenshot, framed like a map inset -->
							{#key active.code}
								<figure
									in:fade={{ duration: 280, delay: 380 }}
									out:fade={{ duration: 160 }}
									class="callout glass absolute bottom-3 left-3 m-0 hidden w-[clamp(180px,34%,320px)] flex-col gap-1.5 rounded-[18px_8px_18px_8px] p-1.5 sm:flex"
								>
									<img
										src={active.project.thumbnailUrl}
										alt=""
										loading="lazy"
										decoding="async"
										width="320"
										height="180"
										class="block aspect-video w-full rounded-[13px_5px_13px_5px] object-cover"
									/>
									<figcaption
										class="flex items-center justify-between gap-2 px-1.5 pb-0.5 font-mono text-[11px] text-ink-soft"
									>
										<span class="truncate">{active.title}</span>
										<span class="flex-none text-primary">{active.code}</span>
									</figcaption>
								</figure>
							{/key}
						{/if}
						<div
							class="glass absolute right-3 bottom-3 rounded-leaf-xs px-3 py-1.5 font-mono text-xs text-ink-soft"
						>
							2D · ZOOM {ZOOM.toFixed(1)}×
						</div>
					</div>
					<!-- All layers' details share one grid cell on desktop, so the panel keeps
					     the height of the longest one and the button never moves. -->
					<div class="details grid">
						{#each layerProjects as p, i (p.project.id)}
							{@const on = i === activeIndex}
							<div
								class="detail flex flex-wrap gap-x-9 gap-y-5 px-[18px] pt-6 pb-[18px]"
								class:off={!on}
								inert={!on}
							>
								<div class="flex min-w-0 flex-[2_1_320px] flex-col gap-2.5">
									<p class="m-0 font-mono text-[13px] font-semibold text-primary">
										{p.code}{p.category ? ` · ${p.category}` : ''}
									</p>
									<h3 class="detail-title display m-0 text-[clamp(28px,3vw,40px)] leading-[1.05]">
										{p.title}
									</h3>
									<p
										class="detail-text m-0 line-clamp-5 text-[17px] leading-relaxed text-ink-soft"
									>
										{p.description}
									</p>
								</div>
								<div class="detail-side flex flex-[1_1_220px] flex-col gap-3.5">
									<div class="tags flex flex-wrap gap-1.5">
										{#each p.tags.slice(0, 6) as t, j (t)}
											<span class="bg-well px-3.5 py-[7px] text-sm font-extrabold {leafSm(j + 1)}"
												>{t}</span
											>
										{/each}
									</div>
									{#if p.date}
										<p class="m-0 font-mono text-[13px] leading-[1.7] text-muted-foreground">
											{m.gis_work_released()}:
											<b class="text-foreground">{dateFmt.format(p.date)}</b>
										</p>
									{/if}
									<a href={p.href} class="group btn-pill-solid self-start text-base">
										{m.gis_work_detail()}
										<svg
											width="18"
											height="18"
											viewBox="0 0 18 18"
											aria-hidden="true"
											class="transition-transform group-hover:translate-x-1"
										>
											<path
												d="M4 9h10M10 5l4 4-4 4"
												fill="none"
												stroke="currentColor"
												stroke-width="2.2"
												stroke-linecap="round"
												stroke-linejoin="round"
											/>
										</svg>
									</a>
								</div>
							</div>
						{/each}
					</div>
				</div>
			</div>
		</div>
	{/if}
</section>

<style>
	.fly {
		transition: transform 1.5s cubic-bezier(0.65, 0, 0.2, 1);
	}
	.ms {
		transition:
			background-color 0.62s cubic-bezier(0.34, 1.3, 0.5, 1),
			box-shadow 0.62s cubic-bezier(0.34, 1.3, 0.5, 1),
			border-radius 0.62s cubic-bezier(0.34, 1.3, 0.5, 1);
	}
	.details {
		grid-template-columns: minmax(0, 1fr);
	}
	.detail {
		grid-area: 1 / 1;
	}
	.detail.off {
		display: none;
	}
	@media (min-width: 1024px) {
		.detail.off {
			display: flex;
			visibility: hidden;
		}
	}
	/* Fitted desktop stage (keep in step with FITS above): the panels fill the
	   window and the map takes whatever height the text leaves over. */
	@media (min-width: 1024px) and (min-height: 600px) {
		.stage {
			height: min(100svh - 32px, 960px);
			flex-wrap: nowrap;
			align-items: stretch;
		}
		.layers,
		.panel {
			flex: 1 1 0;
			min-height: 0;
		}
		.layer {
			flex: 1 1 auto;
		}
		.map {
			flex: 1 1 0;
			min-height: 0;
			aspect-ratio: auto;
		}
		.callout {
			width: min(clamp(180px, 34%, 320px), 44svh);
		}
		.detail {
			flex-wrap: nowrap;
			column-gap: clamp(20px, 2.5vw, 36px);
		}
		.detail-title {
			font-size: clamp(24px, min(3vw, 4.4svh), 40px);
		}
		.detail-side {
			flex: 1 1 190px;
		}
		.detail-side > a {
			margin-top: auto;
		}
		/* Two rows of tags at most. */
		.tags {
			max-height: 78px;
			overflow: hidden;
		}
	}
	/* Laptop heights: tighter list and text. */
	@media (min-width: 1024px) and (min-height: 600px) and (max-height: 859px) {
		.layer {
			min-height: 0;
			padding-block: 8px;
		}
		.layer-title {
			display: -webkit-box;
			overflow: hidden;
			line-height: 1.35;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
		.detail {
			padding-top: 16px;
			padding-bottom: 12px;
		}
		.detail-text {
			font-size: 16px;
			line-height: 1.5;
			-webkit-line-clamp: 4;
			line-clamp: 4;
		}
	}
	@media (min-width: 1024px) and (min-height: 600px) and (max-height: 699px) {
		.layer-title {
			-webkit-line-clamp: 1;
			line-clamp: 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.fly,
		.ms {
			transition: none;
		}
	}
</style>
