/**
 * Loads CesiumJS from jsDelivr on demand (only on the Jejak page), once.
 * Cesium is ~3 MB and ships its own workers and assets, so it is not bundled.
 */
export const CESIUM_VERSION = '1.120.0';
const BASE = `https://cdn.jsdelivr.net/npm/cesium@${CESIUM_VERSION}/Build/Cesium`;
/**
 * Subresource Integrity for the two files loaded from the CDN, so a changed or
 * tampered file is refused. Hashes of the files in the npm package
 * cesium@1.120.0 (jsDelivr serves them unchanged); update them together with
 * CESIUM_VERSION, and the CSP allow-list in hooks.server.ts.
 */
const SRI = {
	js: 'sha384-u6lI9nKeZ0sgcSQty6qC4XQHU/ZG7JJ8PfRvtUQTH83OstsiEivIu3F9k012EB3W',
	css: 'sha384-ghEeMdcWWzRv/BPeUcX835vcKDGrxvROXisl/Btpv3GeekBUXTSPVcFJpI1Tcrgp'
};

// CesiumJS is a CDN global without bundled types in this project; its API is
// used through this alias only, inside the Jejak globe component.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CesiumNS = any;

let loading: Promise<CesiumNS> | null = null;

export function loadCesium(): Promise<CesiumNS> {
	const w = window as unknown as { Cesium?: CesiumNS; CESIUM_BASE_URL?: string };
	if (w.Cesium) return Promise.resolve(w.Cesium);
	if (loading) return loading;
	w.CESIUM_BASE_URL = BASE;
	loading = new Promise((resolve, reject) => {
		const css = document.createElement('link');
		css.rel = 'stylesheet';
		css.href = `${BASE}/Widgets/widgets.css`;
		css.integrity = SRI.css;
		css.crossOrigin = 'anonymous';
		document.head.appendChild(css);

		const script = document.createElement('script');
		script.src = `${BASE}/Cesium.js`;
		script.integrity = SRI.js;
		script.crossOrigin = 'anonymous';
		script.async = true;
		script.onload = () => (w.Cesium ? resolve(w.Cesium) : reject(new Error('Cesium missing')));
		script.onerror = () => {
			loading = null;
			reject(new Error('Failed to load Cesium'));
		};
		document.head.appendChild(script);
	});
	return loading;
}
