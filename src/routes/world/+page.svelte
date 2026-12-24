<script lang="ts">
	import { untrack } from 'svelte';
	import type { PageData } from './$types';
	import type { Footprint } from '#lib/types.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { PUBLIC_CESIUM_ION_TOKEN } from '$app/env/public';
	import SEO from '#lib/components/seo/seo.svelte';
	import TrakteerSupport from '#lib/components/guest/support/trakteer-support.svelte';
	import JejakGlobe, {
		type GlobeStatus
	} from '#lib/components/guest/sections/jejak/jejak-globe.svelte';
	import { formatCoords } from '#lib/components/guest/sections/jejak/landmarks.js';
	import { JEJAK_MESSAGE_MAX, inJejakBounds } from '#lib/config/jejak.js';

	let { data }: { data: PageData } = $props();

	const locale = getLocale() === 'en' ? 'en' : 'id';
	const dateFmt = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
		day: 'numeric',
		month: 'short',
		year: 'numeric'
	});

	// local copy: new notes are prepended without reloading the page
	let footprints = $state<Footprint[]>(untrack(() => data.footprints));
	let status = $state<GlobeStatus>('loading');
	let placing = $state(false);
	let draft = $state<{ lon: number; lat: number } | null>(null);
	let selectedId = $state<string | null>(null);
	let touring = $state(false);
	let globe = $state<ReturnType<typeof JejakGlobe>>();
	let selected = $derived(footprints.find((f) => f.id === selectedId) ?? null);

	let message = $state('');
	let website = $state(''); // honeypot
	let sending = $state(false);
	let feedback = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);

	const mapUsable = $derived(status === 'ready' || status === 'basic');

	let mapEl: HTMLDivElement;
	let panelEl: HTMLElement;

	/** Map areas hidden behind the side panel and the floating navbar (desktop). */
	let coverBoxes: [number, number, number, number][] = [];
	const cover = () => coverBoxes;
	function measureCover() {
		if (!panelEl || !mapEl || !window.matchMedia('(min-width: 1024px)').matches) {
			coverBoxes = [];
			return;
		}
		const m = mapEl.getBoundingClientRect();
		const p = panelEl.getBoundingClientRect();
		coverBoxes = [
			[p.left - m.left - 8, p.top - m.top - 8, p.width + 16, p.height + 16],
			[0, 0, m.width, 100]
		];
	}
	$effect(() => {
		if (!panelEl || !mapEl) return;
		const ro = new ResizeObserver(measureCover);
		ro.observe(panelEl);
		ro.observe(mapEl);
		measureCover();
		return () => ro.disconnect();
	});

	function startPlacing() {
		// On phones the map sits above the panel: bring it into view to pick a point.
		if (window.matchMedia('(max-width: 1023px)').matches)
			mapEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		placing = true;
		draft = null;
		selectedId = null;
		feedback = null;
	}

	function cancel() {
		placing = false;
		draft = null;
	}

	function onPick(lon: number, lat: number) {
		if (!inJejakBounds(lon, lat)) {
			feedback = { kind: 'error', text: m.jejak_error_bounds() };
			return;
		}
		feedback = null;
		draft = { lon, lat };
		placing = false;
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!draft || sending) return;
		if (message.trim().length < 2) {
			feedback = { kind: 'error', text: m.jejak_error_short() };
			return;
		}
		sending = true;
		feedback = null;
		try {
			const res = await fetch('/api/footprints', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ message, lon: draft.lon, lat: draft.lat, website })
			});
			if (res.status === 201) {
				const body = (await res.json()) as { footprint: Footprint; censored: number };
				footprints = [body.footprint, ...footprints];
				selectedId = body.footprint.id;
				draft = null;
				message = '';
				feedback = {
					kind: 'ok',
					text: body.censored ? `${m.jejak_success()} ${m.jejak_censored()}` : m.jejak_success()
				};
			} else if (res.status === 204) {
				draft = null;
				message = '';
			} else {
				const code =
					res.status === 429 ? 'rate' : ((await res.json().catch(() => ({}))).code ?? '');
				feedback = {
					kind: 'error',
					text:
						code === 'link'
							? m.jejak_error_link()
							: code === 'rate'
								? m.jejak_error_rate()
								: m.jejak_error_generic()
				};
			}
		} catch {
			feedback = { kind: 'error', text: m.jejak_error_generic() };
		} finally {
			sending = false;
		}
	}

	const field =
		'w-full rounded-leaf border-0 bg-well px-4 text-base font-semibold text-foreground outline-none placeholder:text-muted-foreground focus:shadow-[inset_0_0_0_1.5px_var(--primary)]';
</script>

<SEO title={m.jejak_seo_title()} description={m.jejak_seo_desc()} />

<section aria-labelledby="jejak-h" class="relative pt-[88px] lg:pt-0">
	<!-- Map -->
	<div
		bind:this={mapEl}
		data-lenis-prevent
		class="relative h-[62svh] min-h-[420px] scroll-mt-[88px] overflow-hidden bg-background lg:h-svh lg:min-h-[680px] lg:scroll-mt-0"
	>
		{#if status !== 'error'}
			<JejakGlobe
				bind:this={globe}
				{footprints}
				{locale}
				token={PUBLIC_CESIUM_ION_TOKEN}
				label={m.jejak_map_label()}
				{dateFmt}
				{cover}
				{placing}
				{draft}
				{selectedId}
				{onPick}
				onSelect={(id) => (selectedId = id)}
				onStatus={(s) => (status = s)}
				onTour={(t) => (touring = t)}
			/>
		{/if}

		{#if status === 'loading'}
			<p
				class="glass absolute top-1/2 left-1/2 m-0 -translate-x-1/2 -translate-y-1/2 rounded-leaf px-5 py-3 font-mono text-sm text-ink-soft"
			>
				{m.jejak_map_loading()}
			</p>
		{:else if status === 'error'}
			<p
				class="glass absolute top-1/2 left-1/2 m-0 w-[min(90%,420px)] -translate-x-1/2 -translate-y-1/2 rounded-leaf px-5 py-4 text-center text-sm font-semibold text-ink-soft"
			>
				{m.jejak_map_unavailable()}
			</p>
		{/if}

		{#if placing}
			<p
				role="status"
				class="absolute top-14 left-1/2 z-10 m-0 -translate-x-1/2 rounded-leaf bg-primary px-5 py-2.5 text-sm font-extrabold whitespace-nowrap text-primary-foreground shadow-lg lg:top-6"
			>
				{m.jejak_pick_hint()}
			</p>
		{/if}

		{#if status === 'basic'}
			<p
				class="glass absolute top-3 right-3 z-10 m-0 rounded-leaf-sm px-3 py-1.5 font-mono text-[11px] text-muted-foreground lg:top-auto lg:bottom-3"
			>
				{m.jejak_map_basic()}
			</p>
		{/if}
	</div>

	<!-- Panel: intro, leave a note, the selected note, latest notes -->
	<aside
		bind:this={panelEl}
		class="relative z-10 mx-3 -mt-8 flex flex-col gap-2.5 pb-10 sm:mx-4 lg:absolute lg:top-[106px] lg:bottom-4 lg:left-4 lg:mx-0 lg:mt-0 lg:w-[400px] lg:pb-0"
	>
		<div class="shard flex flex-col">
			<p class="tab tab-r eyebrow m-0 flex h-11 items-center self-start px-5 text-xs">
				{m.jejak_eyebrow()}
			</p>
			<div class="flex flex-col gap-3 rounded-[0_30px_30px_30px] bg-card p-5">
				<h1 id="jejak-h" class="m-0 text-[28px] leading-[1.1] font-black tracking-[-0.02em]">
					{m.jejak_title()}
				</h1>
				<p class="m-0 text-[15px] leading-relaxed text-ink-soft">{m.jejak_lead()}</p>
				<span
					class="self-start rounded-leaf-sm bg-well px-3 py-1 font-mono text-xs font-semibold text-ink-soft"
				>
					{m.jejak_count({ count: footprints.length })}
				</span>

				{#if draft}
					<form onsubmit={submit} class="flex flex-col gap-3">
						<div class="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
							<span class="text-primary"
								>{m.jejak_point_chosen({ coords: formatCoords(draft.lat, draft.lon) })}</span
							>
							<button
								type="button"
								onclick={startPlacing}
								class="font-extrabold text-ink-soft underline hover:text-foreground"
								>{m.jejak_change_point()}</button
							>
						</div>
						<label class="flex flex-col gap-1.5 text-sm font-extrabold">
							{m.jejak_message_label()}
							<textarea
								bind:value={message}
								required
								rows="3"
								maxlength={JEJAK_MESSAGE_MAX}
								placeholder={m.jejak_message_placeholder()}
								class="{field} resize-none py-3 leading-relaxed"
							></textarea>
							<span class="self-end font-mono text-[11px] font-semibold text-muted-foreground"
								>{message.length}/{JEJAK_MESSAGE_MAX}</span
							>
						</label>
						<!-- Honeypot: hidden from people, filled in by bots -->
						<input
							bind:value={website}
							name="website"
							tabindex="-1"
							autocomplete="off"
							aria-hidden="true"
							class="absolute -left-[9999px] h-px w-px opacity-0"
						/>
						<p class="m-0 text-xs leading-relaxed text-muted-foreground">{m.jejak_privacy()}</p>
						<div class="flex flex-wrap gap-2">
							<button
								type="submit"
								disabled={sending}
								class="btn-pill-solid min-h-12 px-6 text-[15px] disabled:opacity-60"
							>
								{sending ? m.jejak_sending() : m.jejak_submit()}
							</button>
							<button type="button" onclick={cancel} class="btn-pill-line min-h-12 px-5 text-[15px]"
								>{m.jejak_cancel()}</button
							>
						</div>
					</form>
				{:else if placing}
					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							onclick={() => globe?.pickCentre()}
							class="btn-pill-solid min-h-12 px-5 text-[15px]">{m.jejak_pick_centre()}</button
						>
						<button type="button" onclick={cancel} class="btn-pill-line min-h-12 px-5 text-[15px]"
							>{m.jejak_cancel()}</button
						>
					</div>
				{:else}
					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							onclick={startPlacing}
							disabled={!mapUsable}
							class="btn-pill-solid min-h-12 px-6 text-[15px] disabled:opacity-50"
						>
							{m.jejak_leave()}
						</button>
						<button
							type="button"
							onclick={() => (touring ? globe?.stopTour() : globe?.startTour())}
							disabled={!mapUsable}
							aria-pressed={touring}
							class="btn-pill-line min-h-12 px-5 text-[15px] disabled:opacity-50"
						>
							{touring ? m.jejak_tour_stop() : m.jejak_tour_start()}
						</button>
					</div>
				{/if}

				{#if feedback}
					<p
						role={feedback.kind === 'error' ? 'alert' : 'status'}
						class="m-0 rounded-leaf-sm px-4 py-2.5 text-sm font-bold {feedback.kind === 'ok'
							? 'bg-primary/12 text-primary'
							: 'bg-route/15 text-foreground'}"
					>
						{feedback.text}
					</p>
					{#if feedback.kind === 'ok'}
						<TrakteerSupport description={m.support_jejak_desc()} />
					{/if}
				{/if}
			</div>
		</div>

		{#if selected}
			<article class="shard flex flex-col" aria-live="polite">
				<div class="flex flex-col gap-2 rounded-[30px_12px_30px_30px] bg-card p-5">
					<div class="flex items-start justify-between gap-3">
						<div class="flex flex-col">
							<span class="font-mono text-[11px] text-muted-foreground"
								>{dateFmt.format(new Date(selected.createdAt))} · {formatCoords(
									selected.lat,
									selected.lon
								)}</span
							>
						</div>
						<button
							type="button"
							onclick={() => (selectedId = null)}
							class="rounded-leaf-sm bg-well px-3 py-1 text-xs font-extrabold text-ink-soft hover:text-foreground"
							>{m.jejak_close()}</button
						>
					</div>
					<p class="m-0 text-[15px] leading-relaxed break-words">{selected.message}</p>
				</div>
			</article>
		{/if}

		<section aria-labelledby="jejak-recent" class="shard flex min-h-0 flex-col lg:flex-1">
			<h2
				id="jejak-recent"
				class="tab tab-r m-0 flex h-11 items-center self-start px-5 font-mono text-xs font-semibold text-ink-soft"
			>
				{m.jejak_recent()}
			</h2>
			<div
				class="flex min-h-0 flex-col gap-1.5 overflow-y-auto rounded-[0_30px_30px_30px] bg-card p-3 lg:flex-1"
				data-lenis-prevent
			>
				{#each footprints as f (f.id)}
					<button
						type="button"
						onclick={() => (selectedId = f.id)}
						aria-pressed={f.id === selectedId}
						class="flex flex-col gap-0.5 rounded-leaf px-4 py-3 text-left transition-colors {f.id ===
						selectedId
							? 'bg-primary/10'
							: 'hover:bg-well'}"
					>
						<span class="line-clamp-2 text-sm leading-snug font-semibold break-words"
							>{f.message}</span
						>
						<span class="font-mono text-[11px] text-muted-foreground"
							>{dateFmt.format(new Date(f.createdAt))}</span
						>
					</button>
				{:else}
					<p class="m-0 px-3 py-6 text-center text-sm font-semibold text-muted-foreground">
						{m.jejak_empty()}
					</p>
				{/each}
			</div>
		</section>
	</aside>
</section>
