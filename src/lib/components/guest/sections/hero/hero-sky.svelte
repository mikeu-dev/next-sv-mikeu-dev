<script lang="ts">
	import { CLOUDS } from './clouds.js';

	/** What passes between the hero's camera and its city, for the drawn and the live map. */
	let {
		/** the live map flies its own birds */
		birds = true
	}: { birds?: boolean } = $props();

	const FLOCKS = [
		{
			d: 'M-80 330C300 250 620 380 900 280S1300 170 1540 210',
			delay: 1,
			birds: [
				[0, 0, 1],
				[-16, -10, 0.8],
				[-18, 12, 0.85],
				[-34, -4, 0.7],
				[-30, 22, 0.7]
			]
		},
		{
			d: 'M1540 600C1200 520 980 610 760 520S300 450 -80 500',
			delay: 9,
			birds: [
				[0, 0, 0.75],
				[-14, 9, 0.65],
				[-12, -9, 0.6]
			]
		}
	];
</script>

<!-- Wind at our height: clouds and birds pass between the camera and the
     city, which is what makes it read as a view from above. -->
<div data-hero-sky class="pointer-events-none absolute inset-0 overflow-hidden">
	{#each CLOUDS as c, i (i)}
		<div class="hero-drift" style="animation-duration: {c.dur}s; animation-delay: {c.delay}s">
			<div class="hero-cloud" style="top: {c.y}%; width: {c.w}%"></div>
		</div>
	{/each}
	{#if birds}
		<svg
			viewBox="0 0 1440 900"
			preserveAspectRatio="xMidYMid slice"
			class="absolute inset-0 block size-full"
		>
			{#each FLOCKS as f, i (i)}
				<g class="hero-flock" style="offset-path: path('{f.d}'); animation-delay: {f.delay}s">
					{#each f.birds as [bx, by, bs], j (j)}
						<path
							class="hero-bird"
							style="animation-delay: {j * 0.13}s"
							transform="translate({bx * 1.8} {by * 1.8}) scale({bs * 1.8})"
							d="M-7 0Q-3.5-4 0 0Q3.5-4 7 0"
							fill="none"
							stroke="#3F4148"
							stroke-width="2.2"
							stroke-linecap="round"
						/>
					{/each}
				</g>
			{/each}
		</svg>
	{/if}
</div>
<!-- Golden-hour air over the buildings: sun glow, far haze, vignette. -->
<div class="hero-air pointer-events-none absolute inset-0"></div>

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
	.hero-drift {
		position: absolute;
		inset: 0;
		animation: drift linear infinite;
	}
	.hero-cloud {
		position: absolute;
		left: 0;
		aspect-ratio: 5 / 2;
		background:
			radial-gradient(35% 45% at 30% 60%, rgb(255 255 255 / 0.85), transparent 70%),
			radial-gradient(30% 50% at 55% 45%, rgb(255 255 255 / 0.9), transparent 70%),
			radial-gradient(28% 40% at 75% 62%, rgb(255 252 246 / 0.8), transparent 70%),
			radial-gradient(50% 35% at 50% 75%, rgb(255 244 228 / 0.55), transparent 75%);
		filter: blur(4px);
		opacity: 0.92;
	}
	:global(.dark) .hero-cloud {
		opacity: 0.18;
	}
	.hero-flock {
		offset-rotate: 0deg;
		animation: travel 26s linear infinite;
	}
	.hero-bird {
		transform-box: fill-box;
		transform-origin: center;
		animation: flap 0.9s ease-in-out infinite alternate;
	}
	@keyframes travel {
		from {
			offset-distance: 0%;
		}
		to {
			offset-distance: 100%;
		}
	}
	@keyframes drift {
		from {
			transform: translateX(-45%);
		}
		to {
			transform: translateX(105%);
		}
	}
	@keyframes flap {
		to {
			scale: 1 0.35;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.hero-drift,
		.hero-bird {
			animation: none;
		}
		.hero-flock {
			display: none;
		}
	}
</style>
