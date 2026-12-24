/**
 * Page change as a map redraw: a grid of map tiles (each labelled with its
 * z/x/y, like the hero's tile grid) fills the screen from the point you
 * clicked, the next page is drawn underneath, and the tiles clear from the
 * centre outwards. Used by the root layout's onNavigate once GSAP is loaded;
 * until then (and for reduced motion) the plain view-transition fade runs.
 */
import type { Motion } from './motion.js';

let px = 0.5;
let py = 0.5;

/** Remember where the visitor last pressed, so the tiles start there. */
export function trackPress(): () => void {
	const onDown = (e: PointerEvent) => {
		px = e.clientX / window.innerWidth;
		py = e.clientY / window.innerHeight;
	};
	window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
	return () => window.removeEventListener('pointerdown', onDown, { capture: true });
}

/**
 * Cover the screen with tiles. Resolves once covered, with a function that
 * clears them again (call it after the new page has rendered).
 */
export function coverWithTiles({ gsap }: Motion): Promise<() => void> {
	const cols = window.innerWidth >= 768 ? 8 : 4;
	const rows = Math.max(3, Math.ceil((cols * window.innerHeight) / window.innerWidth));
	const grid = document.createElement('div');
	grid.className = 'route-tiles';
	grid.setAttribute('aria-hidden', 'true');
	grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
	grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const tile = document.createElement('span');
			tile.textContent = `16/${52326 + c}/${33966 + r}`;
			grid.append(tile);
		}
	}
	document.body.append(grid);
	const tiles = Array.from(grid.children);
	const origin: [number, number] = [px, py];

	return new Promise((resolve) => {
		gsap.fromTo(
			tiles,
			{ scale: 0.2, opacity: 0 },
			{
				scale: 1.02,
				opacity: 1,
				duration: 0.26,
				ease: 'power2.in',
				stagger: { grid: [rows, cols], from: origin, amount: 0.18 },
				onComplete: () =>
					resolve(() => {
						gsap.to(tiles, {
							scale: 0.2,
							opacity: 0,
							duration: 0.36,
							ease: 'power2.out',
							stagger: { grid: [rows, cols], from: 'center', amount: 0.24 },
							onComplete: () => grid.remove()
						});
					})
			}
		);
	});
}
