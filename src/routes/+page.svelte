<script lang="ts">
	import HeroSection from '#lib/components/guest/sections/hero/hero.svelte';
	import TechMarquee from '#lib/components/guest/sections/hero/tech-marquee.svelte';
	import SEO from '#lib/components/seo/seo.svelte';
	import WorkSection from '#lib/components/guest/sections/work/work.svelte';
	import Capabilities from '#lib/components/guest/sections/capabilities/capabilities.svelte';
	import JourneyRoute from '#lib/components/guest/sections/journey/journey-route.svelte';
	import LegendLabel from '#lib/components/guest/map/legend-label.svelte';
	import LatestBlogsSection from '#lib/components/guest/sections/blog/latest-blogs.svelte';
	import ContactSection from '#lib/components/guest/sections/contact/contact.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { JourneyItem } from '#lib/types.js';

	let { data } = $props();
	let journey = $derived(((data as { journey?: JourneyItem[] }).journey ?? []) as JourneyItem[]);
</script>

<SEO />

<HeroSection />

<TechMarquee skills={data.skills} />

<div id="work" class="scroll-mt-24">
	<WorkSection projects={data.projects} />
</div>

<Capabilities />

{#if journey.length}
	<section
		aria-labelledby="journey-h"
		class="mx-auto box-border max-w-[1440px] px-[clamp(16px,4vw,56px)] pb-[clamp(56px,6vw,88px)]"
	>
		<div class="flex flex-wrap items-start gap-x-14 gap-y-8">
			<div class="map-reveal flex flex-[1_1_320px] flex-col gap-5">
				<LegendLabel text={m.gis_journey_eyebrow()} />
				<h2 id="journey-h" class="display m-0 text-[clamp(38px,5vw,72px)]">
					{m.gis_journey_title()}
				</h2>
				<p class="m-0 text-[17px] leading-relaxed text-ink-soft">{m.gis_journey_lead()}</p>
				<blockquote
					class="shard mt-2 mb-0 rounded-[30px_12px_30px_12px] bg-card px-6 py-[22px] text-[17px] leading-[1.55] font-bold"
				>
					{m.gis_quote()}
				</blockquote>
			</div>
			<div class="map-reveal flex-[2_1_480px]">
				<JourneyRoute items={journey} />
			</div>
		</div>
	</section>
{/if}

<LatestBlogsSection posts={data.latestPosts} />

<div id="contact">
	<ContactSection />
</div>
