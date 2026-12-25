/**
 * The look app.css gives the drawn hero with CSS filters (.map-mute, and
 * .dark .map-art, which turns the day map into a night one), as one colour
 * matrix. The live map applies it to its own colours, so it matches the picture
 * it replaces and the browser does not have to filter a moving canvas.
 */

/** Column-major 4x4 for GLSL: rgb' = M * vec4(rgb, 1). */
export type Tone = Float32Array;
type M3 = [number, number, number, number, number, number, number, number, number];
interface Affine {
	m: M3;
	o: [number, number, number];
}

const saturate = (s: number): Affine => ({
	m: [
		0.213 + 0.787 * s,
		0.715 - 0.715 * s,
		0.072 - 0.072 * s,
		0.213 - 0.213 * s,
		0.715 + 0.285 * s,
		0.072 - 0.072 * s,
		0.213 - 0.213 * s,
		0.715 - 0.715 * s,
		0.072 + 0.928 * s
	],
	o: [0, 0, 0]
});
const scale = (k: number, add: number): Affine => ({
	m: [k, 0, 0, 0, k, 0, 0, 0, k],
	o: [add, add, add]
});
const contrast = (c: number) => scale(c, 0.5 - 0.5 * c);
const brightness = (b: number) => scale(b, 0);
const invert = (i: number) => scale(1 - 2 * i, i);
/** hue-rotate(180deg) */
const HUE_180: Affine = {
	m: [-0.574, 1.43, 0.144, 0.426, 0.43, 0.144, 0.426, 1.43, -0.856],
	o: [0, 0, 0]
};

const apply = ({ m, o }: Affine, [r, g, b]: readonly number[]) =>
	[0, 3, 6].map((i, k) => m[i] * r + m[i + 1] * g + m[i + 2] * b + o[k]);

const chain = (dark: boolean): Affine[] => [
	...(dark ? [invert(0.88), HUE_180, saturate(0.7)] : []),
	saturate(0.82),
	contrast(0.98),
	brightness(1.02)
];

/** One rgb colour (0..1) through the filters. */
export const toned = (dark: boolean, rgb: readonly number[]) =>
	chain(dark).reduce<readonly number[]>((c, f) => apply(f, c), rgb);

export function tone(dark: boolean): Tone {
	const o = toned(dark, [0, 0, 0]);
	const col = (rgb: number[]) => toned(dark, rgb).map((v, i) => v - o[i]);
	return new Float32Array([
		...col([1, 0, 0]),
		0,
		...col([0, 1, 0]),
		0,
		...col([0, 0, 1]),
		0,
		...o,
		1
	]);
}

export const hexRgb = (hex: string) =>
	[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** A map colour (#rrggbb) in the current theme, for a MapLibre style. */
export function tonedCss(dark: boolean, hex: string, alpha = 1) {
	const c = toned(dark, hexRgb(hex)).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
	return `rgba(${c.join(',')},${alpha})`;
}
