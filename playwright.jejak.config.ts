import { defineConfig } from '@playwright/test';

/**
 * Screenshots of the Jejak 3D map (see e2e/jejak-screens.test.ts and the
 * "Jejak screenshots" workflow). The preview server listens on 127.0.0.1
 * explicitly: on the runners "localhost" resolves to ::1 only, and the
 * readiness check on 127.0.0.1 then never succeeds.
 */
export default defineConfig({
	webServer: {
		command: 'pnpm run preview --host 127.0.0.1 --port 4173 --strictPort',
		url: 'http://127.0.0.1:4173/robots.txt',
		timeout: 120_000,
		reuseExistingServer: false,
		env: { APP_ENV: 'test' }
	},
	use: {
		baseURL: 'http://127.0.0.1:4173',
		launchOptions: {
			args: [
				'--use-gl=angle',
				'--use-angle=swiftshader',
				'--enable-unsafe-swiftshader',
				'--ignore-gpu-blocklist',
				'--no-sandbox'
			]
		}
	},
	testDir: 'e2e',
	testMatch: 'jejak-screens.test.ts'
});
