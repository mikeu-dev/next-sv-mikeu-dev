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
			// One-shot entrances: what is already on screen plays right away (after a
			// client-side navigation the tiles are still clearing, hence the delay),
			// the rest waits for its ScrollTrigger. A trigger that is already active
			// when it is created can miss its first play, which left headlines
			// hidden after a navigation.
			const onView = (el: Element, start: string) => {
				const now = el.getBoundingClientRect().top < fold;
				return {
					delay: now ? 0.25 : 0,
					scrollTrigger: now ? undefined : { trigger: el, start, once: true }
				};
			};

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
			// Panels already on screen (only possible after a navigation) rise in
			// once the tiles clear; the rest are revealed by the scroll.
			const inView = reveals.filter((el) => el.getBoundingClientRect().top < fold);
			const below = reveals.filter((el) => !inView.includes(el));
			if (reveals.length) gsap.set(reveals, { opacity: 0, '--rise': '36px' });
			if (inView.length) gsap.delayedCall(0.25, () => show(inView));
			if (below.length) {
				ScrollTrigger.batch(below, {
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
							const tl = gsap.timeline(onView(el, 'clamp(top 90%)'));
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

			// Home hero camera (desktop). The cursor steers a slight parallax:
			// the city drifts against the pointer and the clouds, being nearer the
			// camera, drift further. Scrolling away pushes the camera in and lets the
			// city sink, while the clouds rush up past the lens.
			const hero = root.querySelector<HTMLElement>('[data-hero]');
			const cam = hero?.querySelector<HTMLElement>('[data-hero-cam]');
			const sky = hero?.querySelector<HTMLElement>('[data-hero-sky]');
			let offHero = () => {};
			if (hero && cam && hero.offsetWidth) {
				// Overscan so the edges never show while the layers move.
				gsap.set(cam, { scale: 1.04, transformOrigin: '50% 55%' });
				if (sky) gsap.set(sky, { scale: 1.12, transformOrigin: '50% 50%' });
				if (matchMedia('(pointer: fine)').matches) {
					const camX = gsap.quickTo(cam, 'x', { duration: 1.2, ease: 'power3.out' });
					const camY = gsap.quickTo(cam, 'y', { duration: 1.2, ease: 'power3.out' });
					const skyX = sky && gsap.quickTo(sky, 'x', { duration: 1.6, ease: 'power3.out' });
					const skyY = sky && gsap.quickTo(sky, 'y', { duration: 1.6, ease: 'power3.out' });
					const onMove = (e: PointerEvent) => {
						const r = hero.getBoundingClientRect();
						const dx = (e.clientX - r.left) / r.width - 0.5;
						const dy = (e.clientY - r.top) / r.height - 0.5;
						camX(dx * -22);
						camY(dy * -14);
						skyX?.(dx * -64);
						skyY?.(dy * -36);
					};
					const onLeave = () => {
						camX(0);
						camY(0);
						skyX?.(0);
						skyY?.(0);
					};
					hero.addEventListener('pointermove', onMove);
					hero.addEventListener('pointerleave', onLeave);
					offHero = () => {
						hero.removeEventListener('pointermove', onMove);
						hero.removeEventListener('pointerleave', onLeave);
					};
				}
				const out = gsap.timeline({
					scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: 0.6 }
				});
				out.to(cam, { scale: 1.2, yPercent: 14, ease: 'none' }, 0);
				if (sky) out.to(sky, { yPercent: -30, scale: 1.3, opacity: 0.4, ease: 'none' }, 0);
			}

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
								scrollTrigger: {
									trigger: ol,
									start: 'top 75%',
									end: 'clamp(bottom 65%)',
									scrub: 0.6
								}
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

			// GIS readouts: mono labels decode like a coordinate display settling.
			all('[data-scramble]')
				.filter(late)
				.forEach((el) => {
					const text = (el.textContent ?? '').trim();
					if (!text) return;
					gsap.to(el, {
						duration: Math.min(1.4, 0.5 + text.length * 0.03),
						ease: 'none',
						scrambleText: {
							text,
							chars: '0123456789/·°NSEW',
							revealDelay: 0.2,
							speed: 0.6
						},
						...onView(el, 'clamp(top 92%)')
					});
				});

			// Figures count up from zero, and their bars fill, as they scroll in.
			const counters: [HTMLElement, string][] = [];
			all('[data-count]')
				.filter(late)
				.forEach((el) => {
					const raw = el.textContent ?? '';
					const hit = raw.match(/\d+/);
					if (!hit || hit.index === undefined) return;
					const head = raw.slice(0, hit.index);
					const tail = raw.slice(hit.index + hit[0].length);
					const n = { v: 0 };
					counters.push([el, raw]);
					el.textContent = head + 0 + tail;
					gsap.to(n, {
						v: Number(hit[0]),
						duration: 1.4,
						ease: 'power2.out',
						snap: { v: 1 },
						onUpdate: () => (el.textContent = head + n.v + tail),
						...onView(el, 'clamp(top 90%)')
					});
				});
			all('[data-bar]')
				.filter(late)
				.forEach((bar) =>
					gsap.from(bar, {
						scaleX: 0,
						transformOrigin: '0% 50%',
						duration: 1.4,
						ease: 'power2.out',
						...onView(bar, 'clamp(top 90%)')
					})
				);

			// Pill buttons lean toward the cursor a little, like a pin pulled by a
			// magnet, and settle back when it leaves.
			const offMagnets: (() => void)[] = [];
			if (matchMedia('(pointer: fine)').matches) {
				all('.btn-pill-solid, .btn-pill-line').forEach((btn) => {
					const toX = gsap.quickTo(btn, 'x', { duration: 0.5, ease: 'power3.out' });
					const toY = gsap.quickTo(btn, 'y', { duration: 0.5, ease: 'power3.out' });
					const move = (e: PointerEvent) => {
						const r = btn.getBoundingClientRect();
						toX(gsap.utils.clamp(-8, 8, (e.clientX - r.left - r.width / 2) * 0.25));
						toY(gsap.utils.clamp(-6, 6, (e.clientY - r.top - r.height / 2) * 0.3));
					};
					const leave = () => {
						toX(0);
						toY(0);
					};
					btn.addEventListener('pointermove', move);
					btn.addEventListener('pointerleave', leave);
					offMagnets.push(() => {
						btn.removeEventListener('pointermove', move);
						btn.removeEventListener('pointerleave', leave);
					});
				});
			}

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
						// clamp(): the page can't scroll far enough for the wordmark's
						// bottom to meet the viewport's, so finish at the page end.
						end: 'clamp(bottom bottom)',
						scrub: 0.5
					}
				});

			return () => {
				offHero();
				counters.forEach(([el, raw]) => (el.textContent = raw));
				offMagnets.forEach((off) => off());
				root.removeEventListener('focusin', onFocus);
				tracks.forEach((track) => (track.style.animation = ''));
			};
		},
		root
	);

	return () => mm.revert();
}
