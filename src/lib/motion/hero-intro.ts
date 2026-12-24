/**
 * Home intro hand-over, choreographed in one GSAP timeline.
 *
 * The loading phase stays in CSS (app.html sets html.intro before first paint,
 * before GSAP exists). When it ends, this timeline plays the reveal as one
 * piece instead of separate CSS delays:
 *
 *   0.00  the loading pills' text fades (html.intro-out)
 *   0.26  pills morph into the three shards (CSS `d` / clip-path, staggered)
 *         while the camera settles with a small push-in and back
 *   0.36  header drops in, then the panels land one after another in the
 *         order of their --in delays
 *   +0.2  the headline's lines rise out of a mask and the route underline
 *         draws under the accent word
 *
 * Every inline style it sets is cleared at the end, so the panels' own CSS
 * transitions (open/close morphs) work as before.
 */
import type { Motion } from './motion.js';

const TEXT_OUT = 0.26;

export function playHeroIntro(
	{ gsap, SplitText }: Motion,
	hero: HTMLElement,
	onReveal: () => void
): () => void {
	const root = document.documentElement;
	const cam = hero.querySelector<HTMLElement>('.intro-cam');
	const header = document.querySelector<HTMLElement>('header.intro-hide');
	// Panels, in the order the design staggers them (their --in delay). The
	// cursor box and its readout are left to their own opacity.
	const panels = Array.from(
		hero.querySelectorAll<HTMLElement>('.intro-hide:not([aria-hidden="true"])')
	).sort((a, b) => inDelay(a) - inDelay(b));
	const heading = hero.querySelector<HTMLElement>('[role="heading"][aria-level="1"]');
	const marks = heading?.querySelectorAll<HTMLElement>('.mark-route') ?? [];
	let split: InstanceType<typeof SplitText> | null = null;
	const shown = [header, ...panels].filter(Boolean) as HTMLElement[];

	const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });

	// 1) Loading text out.
	tl.call(() => root.classList.add('intro-out'), [], 0);

	// 2) Hand over: from here the panels are ours until the timeline ends.
	tl.call(
		() => {
			// Hide everything we are about to bring in before html.intro stops
			// hiding it, in the same frame, so nothing flashes.
			if (header) gsap.set(header, { autoAlpha: 0, y: -18 });
			gsap.set(panels, { autoAlpha: 0, y: 26, scale: 0.97, filter: 'blur(8px)' });
			if (heading && heading.offsetParent) {
				split = SplitText.create(heading, { type: 'lines', mask: 'lines' });
				gsap.set(split.masks, {
					paddingTop: '0.08em',
					marginTop: '-0.08em',
					paddingBottom: '0.18em',
					marginBottom: '-0.18em'
				});
				gsap.set(split.lines, { yPercent: 115 });
				if (marks.length) gsap.set(marks, { backgroundSize: '0% 0.12em' });
			}
			root.classList.add('intro-gsap');
			root.classList.remove('intro', 'intro-out');
			onReveal();
		},
		[],
		TEXT_OUT
	);

	// 3) Camera: lands with a slight push-in that settles as the shards form.
	if (cam)
		tl.fromTo(
			cam,
			{ scale: 1, transformOrigin: '62% 55%', transition: 'none' },
			{ scale: 1.035, duration: 0.6, ease: 'power2.out', yoyo: true, repeat: 1 },
			TEXT_OUT
		);

	// 4) Header, then the panels one after another.
	if (header) tl.to(header, { autoAlpha: 1, y: 0, duration: 0.7 }, TEXT_OUT + 0.1);
	tl.to(
		panels,
		{
			autoAlpha: 1,
			y: 0,
			scale: 1,
			filter: 'blur(0px)',
			duration: 0.9,
			stagger: 0.07
		},
		TEXT_OUT + 0.18
	);

	// 5) Headline lines rise, then the route underline draws.
	tl.add(() => {
		if (!split) return;
		gsap.to(split.lines, { yPercent: 0, duration: 1, ease: 'power4.out', stagger: 0.09 });
		if (marks.length)
			gsap.to(marks, {
				backgroundSize: '100% 0.12em',
				duration: 0.7,
				ease: 'power2.inOut',
				delay: 0.55
			});
	}, TEXT_OUT + 0.32);

	// 6) Hand back to CSS once everything has landed.
	// Only the properties set here are cleared: Svelte owns the rest of each
	// element's inline style (panel widths, the camera's --cam).
	const finish = () => {
		split?.revert();
		split = null;
		gsap.set(shown, { clearProps: 'opacity,visibility,transform,filter' });
		if (cam) gsap.set(cam, { clearProps: 'transform,transformOrigin,transition' });
		if (marks.length) gsap.set(marks, { clearProps: 'backgroundSize' });
		root.classList.remove('intro-gsap');
	};
	tl.call(finish, [], '+=1.1');

	return () => {
		tl.kill();
		gsap.killTweensOf([cam, ...shown, ...marks, ...(split?.lines ?? [])].filter(Boolean));
		finish();
		root.classList.remove('intro', 'intro-out');
	};
}

function inDelay(el: HTMLElement): number {
	const v = getComputedStyle(el).getPropertyValue('--in').trim();
	const n = parseFloat(v);
	if (Number.isNaN(n)) return 0;
	return v.endsWith('ms') ? n : n * 1000;
}
