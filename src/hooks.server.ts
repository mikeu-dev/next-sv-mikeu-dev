import { redirect } from '@sveltejs/kit';
import { sequence, type Handle } from '@sveltejs/kit/hooks';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { AuthService } from '#lib/server/services/auth.service.js';
import { env } from '#lib/server/config/env.js';
import { logWarning } from '#lib/server/utils/logger.js';
import { building } from '$app/env';
import { createHandle } from '@vercel/flags/sveltekit';
import { FLAGS_SECRET } from '$app/env/private';
import * as flags from '#lib/flags.js';

const authService = new AuthService();

/**
 * Security headers middleware
 * Adds security headers to all responses
 */
const handleSecurityHeaders: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);

	// Content Security Policy
	// jsDelivr is allowed only for the pinned Cesium build (Jejak page); keep the
	// version in step with CESIUM_VERSION in jejak/cesium-loader.ts.
	response.headers.set(
		'Content-Security-Policy',
		[
			"default-src 'self'",
			"script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://www.google-analytics.com https://va.vercel-scripts.com https://*.googlesyndication.com https://adservice.google.com https://*.doubleclick.net https://*.adtrafficquality.google https://www.google.com https://cdn.jsdelivr.net/npm/cesium@1.120.0/",
			"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net/npm/cesium@1.120.0/",
			"img-src 'self' data: https: blob:",
			"font-src 'self' https://fonts.gstatic.com",
			"connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://www.google-analytics.com https://va.vercel-scripts.com https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://cdn.jsdelivr.net/npm/cesium@1.120.0/ https://unpkg.com https://lottie.host https://api.cesium.com https://assets.ion.cesium.com https://server.arcgisonline.com",
			// Cesium spawns its web workers from blob: URLs that load scripts from jsDelivr
			"worker-src 'self' blob: https://cdn.jsdelivr.net/npm/cesium@1.120.0/",
			"frame-src 'self' https://*.doubleclick.net https://*.googlesyndication.com https://*.adtrafficquality.google https://www.google.com https://www.youtube.com",
			"frame-ancestors 'none'",
			"base-uri 'self'",
			"form-action 'self'"
		].join('; ')
	);

	// Prevent clickjacking
	response.headers.set('X-Frame-Options', 'DENY');

	// Prevent MIME sniffing
	response.headers.set('X-Content-Type-Options', 'nosniff');

	// Referrer policy
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

	// Permissions policy
	response.headers.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');

	// HSTS (only in production)
	if (process.env.NODE_ENV === 'production') {
		response.headers.set(
			'Strict-Transport-Security',
			'max-age=31536000; includeSubDomains; preload'
		);
	}

	// Default Cache-Control if not set by SvelteKit page-level load functions
	if (!response.headers.has('cache-control') && !building) {
		// Never use public CDN cache when a user session is present — user data
		// (uid, email) would be cached and served to other visitors by Vercel Edge.
		response.headers.set(
			'cache-control',
			event.locals.user ? 'private, no-store' : 'public, s-maxage=300, stale-while-revalidate=1800'
		);
	}

	return response;
};

const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(
		event.request,
		({ request, locale }: { request: Request; locale: string }) => {
			event.locals.paraglide = { locale };

			// event.request is readonly in SvelteKit 3 — pass the locale-decorated
			// request via a shallow-cloned event instead of reassigning it.
			return resolve(
				{ ...event, request },
				{
					transformPageChunk: ({ html }) => html.replace('%paraglide.lang%', locale)
				}
			);
		}
	);

/**
 * Authentication middleware
 * Protects /admin routes and verifies owner email
 */
const handleAuth: Handle = async ({ event, resolve }) => {
	const session = event.cookies.get('__session');

	if (session) {
		try {
			const decodedClaims = await authService.verifySessionCookie(session);
			event.locals.user = decodedClaims;
		} catch {
			// Session invalid/expired, locals.user remains undefined
			console.log('Session verification failed or expired');
		}
	}

	// Admin route protection
	if (event.url.pathname.startsWith('/admin') || event.url.pathname.startsWith('/api/admin')) {
		if (!event.locals.user) {
			console.log('[AUTH] No valid session found for admin route, redirecting to login');
			throw redirect(303, '/auth/login');
		}

		// Verify owner email
		if ((event.locals.user as { email: string }).email !== env.OWNER_EMAIL) {
			logWarning('Auth:OwnerCheck', 'Non-owner attempted to access admin', {
				email: (event.locals.user as { email: string }).email,
				path: event.url.pathname
			});
			console.log('[AUTH] Email mismatch, redirecting to login');
			throw redirect(303, '/auth/login');
		}
	}

	return resolve(event);
};

/**
 * Public API middleware
 * Protects /api/public routes with an API key
 */
const handlePublicApi: Handle = async ({ event, resolve }) => {
	if (event.url.pathname.startsWith('/api/public')) {
		const apiKey = event.request.headers.get('x-api-key');
		const validApiKey = env.EXTERNAL_API_KEY;

		if (!validApiKey) {
			console.error('EXTERNAL_API_KEY is not set in environment variables');
			return new Response(JSON.stringify({ error: 'Server configuration error' }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		if (apiKey !== validApiKey) {
			logWarning('Api:KeyCheck', 'Invalid or missing API key attempt', {
				path: event.url.pathname,
				ip: event.getClientAddress()
			});
			return new Response(JSON.stringify({ error: 'Unauthorized: Invalid API Key' }), {
				status: 401,
				headers: { 'Content-Type': 'application/json' }
			});
		}
	}

	return resolve(event);
};

import { monitoringService } from '#lib/server/services/monitoring.service.js';

export const handle: Handle = async ({ event, resolve }) => {
	console.log(`[Hooks] Start handling request: ${event.url.pathname}`);
	const response = await sequence(
		createHandle({ secret: FLAGS_SECRET, flags }),
		handleSecurityHeaders,
		handleParaglide,
		handleAuth,
		handlePublicApi
	)({ event, resolve });
	console.log(
		`[Hooks] Finished handling request: ${event.url.pathname} with status ${response.status}`
	);
	return response;
};

export const handleError: import('@sveltejs/kit/hooks').HandleServerError = async ({
	error,
	event,
	kind
}) => {
	const errorId = crypto.randomUUID();
	// `error` is only `{ status, message }` for 'app'/'framework'/'validation' kinds; for 'unknown' it's whatever was thrown.
	const status = kind === 'unknown' ? 500 : error.status;
	const message =
		kind === 'unknown' ? (error instanceof Error ? error.message : 'Unknown error') : error.message;

	// Log to console for CI/CD debugging
	console.error(`[handleError] Error at ${event.url.pathname}:`, error);

	// Log the error to Firestore
	await monitoringService.logError({
		type: 'server',
		message,
		stack: kind === 'unknown' && error instanceof Error ? error.stack : undefined,
		url: event.url.toString(),
		userAgent: event.request.headers.get('user-agent') || undefined,
		locale: event.locals.paraglide?.locale,
		userId: (event.locals.user?.uid as string) || (event.locals.user?.id as string) || null,
		status,
		context: {
			errorId,
			route: event.route.id || undefined
		}
	});

	// For debugging purposes, we'll show the real error even in production temporarily
	return {
		message,
		errorId
	};
};
