/**
 * Whether this visitor gets the live WebGL hero. Everyone else keeps the drawn
 * one, which needs no script to look right: people who asked for less motion or
 * less data, and devices without a real graphics chip (software WebGL would run
 * at a few frames per second).
 */
export function canRunLiveHero(): boolean {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
	const nav = navigator as Navigator & {
		connection?: { saveData?: boolean; effectiveType?: string };
		deviceMemory?: number;
	};
	if (nav.connection?.saveData || /2g/.test(nav.connection?.effectiveType ?? '')) return false;
	if ((nav.deviceMemory ?? 8) < 3) return false;
	try {
		const gl = document
			.createElement('canvas')
			.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
		gl?.getExtension('WEBGL_lose_context')?.loseContext();
		return !!gl;
	} catch {
		return false;
	}
}
