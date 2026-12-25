<script lang="ts">
	/**
	 * The home page's loading screen on a first desktop visit: a blank map sheet
	 * on which the hero's own city is mapped. Points, then lines, then polygons,
	 * and at last the sheet tilts into the hero's camera and hands over to the
	 * real map, whose buildings rise from the plots just drawn (plan-scene.ts).
	 *
	 * The server sends the sheet, its border and the first word, shown only while
	 * html.intro is set (app.html). The drawing starts once its script is here,
	 * and waits, fully mapped, for as long as the map underneath needs.
	 */
	import { onMount } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PlanSteps } from './plan-scene.js';

	let {
		ready,
		leaving,
		onMapTime,
		onDone
	}: {
		/** the map underneath can be shown */
		ready: boolean;
		/** handed over: fade away */
		leaving: boolean;
		/** the lines are drawn; building the map now disturbs the drawing least */
		onMapTime: () => void;
		onDone: () => void;
	} = $props();

	/** Seconds into the drawing at which each step starts, and how long it takes. */
	const PLAN = { points: [0, 0.65], lines: [0.5, 1.15], areas: [1.5, 0.8], tilt: [2.3, 0.95] };
	/** The map gets this long from the start; then the page opens without it. */
	const PATIENCE = 6;

	let canvas: HTMLCanvasElement;
	let drawn = $state(false);
	let steps = $state<PlanSteps>({ points: 0, lines: 0, areas: 0, tilt: 0 });
	let counts = $state<{ points: number; km: number; areas: number; buildings: number }>();
	let now = $derived(steps.tilt > 0 ? 3 : steps.areas > 0 ? 2 : steps.lines > 0 ? 1 : 0);

	const num = (n: number) => Math.round(n).toLocaleString(getLocale());
	const STEPS = [
		{
			word: m.gis_intro_points,
			at: () => steps.points,
			note: () => m.gis_intro_points_note({ n: num((counts?.points ?? 0) * steps.points) })
		},
		{
			word: m.gis_intro_lines,
			at: () => steps.lines,
			note: () => m.gis_intro_lines_note({ n: num((counts?.km ?? 0) * steps.lines) })
		},
		{
			word: m.gis_intro_areas,
			at: () => steps.areas,
			note: () => m.gis_intro_areas_note({ n: num((counts?.areas ?? 0) * steps.areas) })
		},
		{
			word: m.gis_intro_city,
			at: () => steps.tilt,
			note: () => m.gis_intro_city_note({ n: num(counts?.buildings ?? 0) })
		}
	];

	onMount(() => {
		const root = document.documentElement;
		if (!root.classList.contains('intro')) return;
		let raf = 0;
		let scene: typeof import('./plan-scene.js') | null = null;
		let given = false; // the drawing's script failed: keep time without it
		import('./plan-scene.js').then(
			(s) => {
				scene = s;
				counts = s.COUNTS;
			},
			() => (given = true)
		);
		const ctx = canvas.getContext('2d', { alpha: false });
		const css = (name: string, fallback: string) =>
			getComputedStyle(root).getPropertyValue(name).trim() || fallback;
		const lookFor = (dark: boolean) => ({
			dark,
			accents: { primary: css('--primary', '#2b4c80'), route: css('--route', '#a34a17') }
		});
		let look = lookFor(root.classList.contains('dark'));
		const start = performance.now();
		let last = start;
		let t = 0;
		let tilt = 0;
		let asked = false;
		const finish = () => {
			cancelAnimationFrame(raf);
			onDone();
		};
		const frame = (at: number) => {
			raf = requestAnimationFrame(frame);
			const waited = (at - start) / 1000;
			const late = waited > PATIENCE;
			// A busy moment pauses the drawing instead of making it skip
			const dt = Math.min(late ? 1 : 0.1, Math.max(0, at - last) / 1000);
			last = at;
			if (waited > PATIENCE + 1.5) return finish();
			if (!scene && !given && !late) return;
			t += dt;
			if (!asked && t >= PLAN.areas[0]) {
				asked = true;
				onMapTime();
			}
			if (t >= PLAN.tilt[0] && (ready || late)) tilt = Math.min(1, tilt + dt / PLAN.tilt[1]);
			const at01 = ([from, long]: number[]) => Math.min(1, Math.max(0, (t - from) / long));
			steps = {
				points: at01(PLAN.points),
				lines: at01(PLAN.lines),
				areas: at01(PLAN.areas),
				tilt
			};
			const [W, H] = [canvas.clientWidth, canvas.clientHeight];
			const dark = root.classList.contains('dark');
			if (dark !== look.dark) look = lookFor(dark);
			if (scene && ctx && W) {
				const ratio = Math.min(devicePixelRatio, 1.5);
				if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
					canvas.width = Math.round(W * ratio);
					canvas.height = Math.round(H * ratio);
				}
				ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
				scene.drawPlan(ctx, W, H, steps, look);
				drawn = true;
			}
			if (tilt === 1) finish();
		};
		raf = requestAnimationFrame(frame);
		return () => cancelAnimationFrame(raf);
	});
</script>

<div class="sheet absolute inset-0 overflow-hidden" class:leaving aria-hidden="true">
	<canvas
		bind:this={canvas}
		class="absolute inset-0 size-full transition-opacity duration-300 {drawn
			? 'opacity-100'
			: 'opacity-0'}"
	></canvas>
	<!-- The sheet's border: the black and white bars printed around a map -->
	<div class="neat"><i></i><i></i><i></i><i></i></div>

	<div class="words">
		<p class="note font-mono">{counts ? STEPS[now].note() : m.gis_intro_loading()}</p>
		<div class="roll display">
			{#each STEPS as s, i (i)}
				<span class="word" class:past={i < now} class:next={i > now}>{s.word()}.</span>
			{/each}
		</div>
	</div>
</div>

<div class="bar" class:leaving>
	<div class="flex flex-1 items-center gap-2" aria-hidden="true">
		{#each STEPS as s, i (i)}
			<div class="flex flex-1 flex-col gap-1.5">
				<span
					class="font-mono text-[11px] leading-none font-semibold {i <= now
						? 'text-foreground'
						: 'text-muted-foreground'}">{i + 1} {s.word()}</span
				>
				<span class="relative h-1.5 overflow-hidden rounded-full bg-well">
					<span
						class="absolute inset-0 origin-left rounded-full {i === 3 ? 'bg-route' : 'bg-primary'}"
						class:wait={i === 0 && !drawn}
						style="transform: scaleX({s.at().toFixed(3)})"
					></span>
				</span>
			</div>
		{/each}
	</div>
	<button
		type="button"
		onclick={onDone}
		class="-mr-2 min-h-9 rounded-leaf-sm px-3 text-sm font-extrabold text-primary hover:bg-white/70"
		>{m.gis_intro_skip()}</button
	>
</div>

<style>
	.sheet,
	.bar {
		/* the hero is 900px tall; most laptops show less of it */
		--seen: min(100svh, 900px);
		/* the drawing's ground colour (plan-scene.ts), so it fades in unseen */
		--sheet: #f4f2ed;
		display: none;
	}
	:global(html.intro) .sheet,
	.sheet.leaving {
		display: block;
	}
	:global(.dark) .sheet {
		--sheet: #2e2d2a;
	}
	.sheet {
		background: var(--sheet);
	}
	.sheet.leaving {
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.55s cubic-bezier(0.4, 0, 0.2, 1);
	}
	:global(html.intro) .bar {
		display: flex;
	}
	.bar {
		position: absolute;
		z-index: 5;
		right: 32px;
		left: 32px;
		top: calc(var(--seen) - 78px);
		height: 46px;
		align-items: center;
		gap: 16px;
		padding: 0 20px;
	}
	.bar.leaving {
		opacity: 0;
		transition: opacity 0.24s ease;
	}
	.wait {
		transform: scaleX(1) !important;
		animation: wait 1.1s cubic-bezier(0.65, 0, 0.35, 1) infinite;
	}
	@keyframes wait {
		from {
			translate: -100% 0;
		}
		to {
			translate: 100% 0;
		}
	}

	.neat {
		position: absolute;
		inset: 10px 10px auto;
		height: calc(var(--seen) - 20px);
		transition:
			transform 0.6s cubic-bezier(0.65, 0, 0.25, 1),
			opacity 0.4s;
	}
	.leaving .neat {
		transform: scale(1.04);
		opacity: 0;
	}
	.neat i {
		--ink: var(--foreground);
		position: absolute;
		border: 1px solid var(--ink);
		background: repeating-linear-gradient(var(--way), var(--ink) 0 72px, var(--card) 72px 144px);
		animation: unroll 0.7s cubic-bezier(0.65, 0, 0.25, 1) both;
	}
	.neat i:nth-child(-n + 2) {
		--way: 90deg;
		right: 0;
		left: 0;
		height: 8px;
		--from: scaleX(0);
	}
	.neat i:nth-child(n + 3) {
		--way: 180deg;
		top: 0;
		bottom: 0;
		width: 8px;
		--from: scaleY(0);
	}
	.neat i:nth-child(1) {
		top: 0;
		transform-origin: left;
	}
	.neat i:nth-child(2) {
		bottom: 0;
		transform-origin: right;
	}
	.neat i:nth-child(3) {
		left: 0;
		transform-origin: bottom;
	}
	.neat i:nth-child(4) {
		right: 0;
		transform-origin: top;
	}
	@keyframes unroll {
		from {
			transform: var(--from);
		}
	}

	.words {
		position: absolute;
		left: 44px;
		top: calc(var(--seen) - 96px);
		transform: translateY(-100%);
	}
	.note {
		display: inline-block;
		margin: 0 0 4px 6px;
		padding: 5px 10px;
		border-radius: 12px 6px 12px 6px;
		background: var(--ink-chip);
		color: var(--ink-chip-foreground);
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	.roll {
		position: relative;
		height: 1.22em;
		width: 5.4em;
		overflow: hidden;
		font-size: clamp(104px, 13vw, 196px);
		line-height: 1.16;
	}
	/* letters with a paper edge, the way maps keep labels readable over lines */
	.word {
		position: absolute;
		left: 0.05em;
		top: 0;
		color: var(--foreground);
		-webkit-text-stroke: 0.09em var(--sheet);
		paint-order: stroke fill;
		transition: transform 0.6s cubic-bezier(0.7, 0, 0.15, 1);
	}
	.word.past {
		transform: translateY(-112%);
	}
	.word.next {
		transform: translateY(112%);
	}
	.word:first-child {
		animation: rise-in 0.7s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	@keyframes rise-in {
		from {
			translate: 0 112%;
		}
	}
</style>
