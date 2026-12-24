/**
 * Lazy GSAP for the public pages.
 *
 * GSAP is not part of any page's first script: the home page stays light and
 * the animation chunk is fetched once the page is idle (or on the first
 * client-side navigation). Everything here is a no-op for visitors who ask
 * for reduced motion; the callers wrap their work in gsap.matchMedia().
 */
import type Lenis from 'lenis';

type Gsap = typeof import('gsap').gsap;
type ScrollTriggerT = typeof import('gsap/ScrollTrigger').ScrollTrigger;
type SplitTextT = typeof import('gsap/SplitText').SplitText;
type ScrambleT = typeof import('gsap/ScrambleTextPlugin').ScrambleTextPlugin;
type FlipT = typeof import('gsap/Flip').Flip;

export interface Motion {
	gsap: Gsap;
	ScrollTrigger: ScrollTriggerT;
	SplitText: SplitTextT;
	ScrambleText: ScrambleT;
}

let loading: Promise<Motion> | null = null;
let ready: Motion | null = null;
let lenis: Lenis | undefined;
let lenisSynced = false;

export const NO_MOTION = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
	return typeof matchMedia === 'function' && matchMedia(NO_MOTION).matches;
}

function syncLenis() {
	// Lenis moves the page itself; tell ScrollTrigger on every Lenis frame so
	// scrubbed effects never lag one frame behind the smooth scroll.
	if (!ready || !lenis || lenisSynced) return;
	lenis.on('scroll', ready.ScrollTrigger.update);
	lenisSynced = true;
}

/** Called by the root layout with its Lenis instance (or undefined when it has none). */
export function connectLenis(instance: Lenis | undefined) {
	lenis = instance;
	lenisSynced = false;
	syncLenis();
}

/** Smooth-scroll to a page offset, through Lenis when it runs the page. */
export function scrollToY(y: number) {
	if (lenis) lenis.scrollTo(y, { duration: 1.1 });
	else window.scrollTo({ top: y, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

/** The loaded GSAP kit, or null while it is still loading (for code that can't wait). */
export function motionReady(): Motion | null {
	return ready;
}

/** GSAP core + ScrollTrigger + SplitText + ScrambleText, loaded and registered once. */
export function loadMotion(): Promise<Motion> {
	loading ??= Promise.all([
		import('gsap'),
		import('gsap/ScrollTrigger'),
		import('gsap/SplitText'),
		import('gsap/ScrambleTextPlugin')
	]).then(([core, st, split, scramble]) => {
		const gsap = core.gsap;
		gsap.registerPlugin(st.ScrollTrigger, split.SplitText, scramble.ScrambleTextPlugin);
		gsap.defaults({ ease: 'power3.out', duration: 0.8 });
		ready = {
			gsap,
			ScrollTrigger: st.ScrollTrigger,
			SplitText: split.SplitText,
			ScrambleText: scramble.ScrambleTextPlugin
		};
		syncLenis();
		return ready;
	});
	return loading;
}

let flipLoading: Promise<FlipT> | null = null;

/** Flip is only used by the project archive, so it has its own lazy load. */
export function loadFlip(): Promise<Motion & { Flip: FlipT }> {
	flipLoading ??= Promise.all([loadMotion(), import('gsap/Flip')]).then(([{ gsap }, mod]) => {
		gsap.registerPlugin(mod.Flip);
		return mod.Flip;
	});
	return Promise.all([loadMotion(), flipLoading]).then(([motion, Flip]) => ({ ...motion, Flip }));
}

/** Run once the browser is idle, so the animation chunk never competes with first paint. */
export function whenIdle(fn: () => void): () => void {
	if (typeof requestIdleCallback === 'function') {
		const id = requestIdleCallback(fn, { timeout: 1500 });
		return () => cancelIdleCallback(id);
	}
	const id = setTimeout(fn, 300);
	return () => clearTimeout(id);
}
