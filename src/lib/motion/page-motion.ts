/**
 * Scroll motion for the public pages, set up once per navigation by the root
 * layout and torn down before the next one.
 *
 * Hooks (all optional, any page can use them):
 *   .map-reveal          panel rises and fades in, staggered with its neighbours
 *   h2.display,
 *   [data-split]         headline lines slide up out of a mask; a .mark-route
 *                        underline inside it draws in afterwards
 *   [data-ph]            page header: [data-ph-scene] drifts with scroll,
 *                        [data-ph-in] items enter after a client-side navigation
 *   [data-route]         journey: [data-route-line] is drawn by the scroll,
 *                        [data-route-stop] pins drop in as the line reaches them
 *   [data-marquee]       loop that speeds up with scroll velocity, paused off screen
 *   [data-wordmark]      footer wordmark rises as the footer scrolls in
 *
 * First load never hides what is already on screen (no flash, no LCP delay):
 * only content below the fold is prepared. After a client-side navigation the
 * new page is still behind the view transition, so its header can enter.
 */
import type { Motion } from './motion.js';

export function setupPageMotion(
	{ gsap, ScrollTrigger, SplitText }: Motion,
	root: HTMLElement,
	{ entrance }: { entrance: boolean }
): () => void {
	const mm = gsap.matchMedia();

	mm.add(
		'(prefers-reduced-motion: no-preference)',
		() => {
			const fold = window.innerHeight * 0.9;
			// Elements safe to hide before they animate.
			const late = (el: Element) => {
				const r = el.getBoundingClientRect();
				return entrance ? r.bottom > 0 : r.top > fold;
			};
			const all = (sel: string, scope: ParentNode = root) =>
				Array.from(scope.querySelectorAll<HTMLElement>(sel));

			// Panels: one ScrollTrigger per panel, animated in batches so a row of
			// cards that enters together staggers left to right.
			const reveals = all('.map-reveal').filter(late);
			const shown = new WeakSet<Element>();
			const show = (els: Element[]) => {
				const todo = els.filter((el) => !shown.has(el));
				todo.forEach((el) => shown.add(el));
				if (!todo.length) return;
				gsap.to(todo, {
					opacity: 1,
					'--rise': '0px',
					duration: 0.9,
					stagger: 0.1,
					overwrite: true,
					clearProps: 'opacity'
				});
			};
			if (reveals.length) {
				gsap.set(reveals, { opacity: 0, '--rise': '36px' });
				ScrollTrigger.batch(reveals, {
					start: 'clamp(top 92%)',
					once: true,
					interval: 0.08,
					batchMax: 4,
					onEnter: (batch) => show(batch)
				});
			}
			// A keyboard user can tab into a panel before it has scrolled in.
			const onFocus = (e: FocusEvent) => {
				const panel = (e.target as Element | null)?.closest?.('.map-reveal');
				if (panel && reveals.includes(panel as HTMLElement)) show([panel]);
			};
			root.addEventListener('focusin', onFocus);

			// Headlines: lines rise out of a mask, then the route underline draws.
			all('h2.display, [data-split]')
				.filter(late)
				.forEach((el) => {
					SplitText.create(el, {
						type: 'lines',
						mask: 'lines',
						autoSplit: true,
						onSplit(self) {
							// Room inside each line's clip for descenders and the route
							// underline, without moving the layout.
							gsap.set(self.masks, {
								paddingTop: '0.08em',
								marginTop: '-0.08em',
								paddingBottom: '0.18em',
								marginBottom: '-0.18em'
							});
							const tl = gsap.timeline({
								scrollTrigger: { trigger: el, start: 'clamp(top 90%)', once: true }
							});
							tl.from(self.lines, {
								yPercent: 120,
								duration: 1,
								ease: 'power4.out',
								stagger: 0.09
							});
							const marks = el.querySelectorAll('.mark-route');
							if (marks.length)
								tl.from(
									marks,
									{ backgroundSize: '0% 0.12em', duration: 0.7, ease: 'power2.inOut' },
									'-=0.5'
								);
							return tl;
						}
					});
				});

			// Page header: the map scene sinks slower than the page (depth), and
			// after a client-side navigation the card enters over it.
			const ph = root.querySelector<HTMLElement>('[data-ph]');
			const scene = ph?.querySelector<HTMLElement>('[data-ph-scene]');
			if (ph && scene) {
				gsap.to(scene, {
					yPercent: 16,
					scale: 1.08,
					transformOrigin: '50% 0%',
					ease: 'none',
					scrollTrigger: { trigger: ph, start: 'top top', end: 'bottom top', scrub: 0.4 }
				});
			}
			if (ph && entrance) {
				const tl = gsap.timeline();
				const art = scene?.firstElementChild;
				if (art) tl.from(art, { scale: 1.12, opacity: 0, duration: 1.4, ease: 'power2.out' }, 0);
				tl.from(all('[data-ph-in]', ph), { opacity: 0, y: 28, duration: 0.8, stagger: 0.08 }, 0.1);
			}

			// Journey: the dashed route is drawn by the scroll, stops pin in as it arrives.
			all('[data-route]')
				.filter(late)
				.forEach((ol) => {
					const line = ol.querySelector('[data-route-line]');
					if (line)
						gsap.fromTo(
							line,
							{ scaleY: 0 },
							{
								scaleY: 1,
								transformOrigin: '50% 0%',
								ease: 'none',
								scrollTrigger: { trigger: ol, start: 'top 75%', end: 'bottom 65%', scrub: 0.6 }
							}
						);
					all('[data-route-stop]', ol).forEach((stop) =>
						gsap.from(stop, {
							scale: 0.4,
							rotation: -12,
							opacity: 0,
							duration: 0.6,
							ease: 'back.out(2.2)',
							scrollTrigger: {
								trigger: stop,
								start: 'clamp(top 72%)',
								toggleActions: 'play none none reverse'
							}
						})
					);
				});

			// Marquee: GSAP takes over the CSS loop so it can react to the scroll.
			const tracks = all('[data-marquee]');
			tracks.forEach((track) => {
				// Pick up where the CSS loop is, so the hand-over doesn't jump.
				const x = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
				const at = gsap.utils.clamp(0, 0.999, -x / (track.offsetWidth / 2) || 0);
				track.style.animation = 'none';
				const loop = gsap.to(track, { xPercent: -50, duration: 36, ease: 'none', repeat: -1 });
				// Start far into the loop so scrolling up can run it backwards.
				loop.totalTime(loop.duration() * (50 + at));
				ScrollTrigger.create({
					trigger: track,
					start: 'top bottom',
					end: 'bottom top',
					onToggle: (self) => (self.isActive ? loop.play() : loop.pause()),
					onUpdate: (self) => {
						const dir = self.direction;
						const speed = gsap.utils.clamp(1, 6, 1 + Math.abs(self.getVelocity()) / 250);
						gsap.to(loop, {
							timeScale: dir * speed,
							duration: 0.15,
							overwrite: true,
							onComplete: () => {
								gsap.to(loop, { timeScale: dir, duration: 0.9, ease: 'power2.out' });
							}
						});
					}
				});
			});

			// Footer wordmark rises onto its baseline as the footer scrolls in.
			const wordmark = root.querySelector('[data-wordmark]');
			if (wordmark && late(wordmark))
				gsap.from(wordmark, {
					yPercent: 40,
					opacity: 0.15,
					ease: 'none',
					scrollTrigger: {
						trigger: wordmark,
						start: 'top bottom',
						end: 'bottom bottom',
						scrub: 0.5
					}
				});

			return () => {
				root.removeEventListener('focusin', onFocus);
				tracks.forEach((track) => (track.style.animation = ''));
			};
		},
		root
	);

	return () => mm.revert();
}
