/**
 * VisitorService
 *
 * CRITICAL QUOTA NOTE (2026-05-07):
 * Previously, this service triggered "Quota Exceeded" errors because it performed
 * heavy queries on `visitor_logs` with large limits (1000-2000 docs) on every dashboard load.
 * Example: 25 dashboard loads x 2000 limit = 50,000 reads (Daily Free Tier Limit).
 *
 * RESOLUTION:
 * We now use the "Summary Document Pattern" (Pre-aggregation).
 * 1. Analytics data is updated INCREMENTALLY on every visit via `updateAnalyticsSummary`.
 *
 * PRIVACY (2026-12): no visitor location is recorded — no IP address, country,
 * city or coordinates. Location data stored before that is deleted once by
 * `purgeLocationData` (see LOCATION_PURGE_VERSION).
 * 2. The dashboard reads only the summary documents (1 read each) instead of raw logs.
 * 3. Result: Read operations reduced by 99.8% (from 3000+ per load to ~3 per load).
 */

import { db } from '#lib/server/firebase/firebase.server.js';
import { FieldValue } from 'firebase-admin/firestore';
import { VisitorRepository } from '../repositories/visitor.repository';
import { persistentCache } from '../utils/cache.util';
import { VERCEL_ENV } from '$app/env/private';

export interface VisitorStats {
	total: number;
	today: number;
	lastUpdated: string; // ISO date string YYYY-MM-DD
}

export interface VisitorLogData {
	browser: string;
	os: string;
	device: string;
	referer: string | null;
	language: string | null;
	path: string;
	timestamp?: Date | null;
}

export interface VisitorAnalytics {
	topPages: [string, number][];
	deviceMix: [string, number][];
	browserMix: [string, number][];
	referrers: [string, number][];
}

import { sanitizeForFirestore } from '../utils/firestore';

/** Fields of old visitor logs that held location data (deleted by the purge). */
const LOCATION_FIELDS = ['ip', 'country', 'city', 'region', 'latitude', 'longitude'] as const;
/** Geo summaries the old visitor map read from (deleted by the purge). */
const GEO_SUMMARY_DOCS = ['geo_aggregation', 'geo_aggregation_legacy', 'geo_excluded'] as const;
/** Bump to run the location purge again. Stored on counters/visitors.locationPurge. */
const LOCATION_PURGE_VERSION = 1;
/** Logs cleaned per purge run (one batched write per 400). */
const PURGE_BATCH = 400;
const PURGE_MAX_PER_RUN = 2000;

/**
 * Counting scheme stored on `counters/visitors.countingVersion`.
 * 2 = counted from the browser via POST /api/visit with bot filtering. Data
 * from before (every server request counted, bots included) is archived to
 * `*_legacy` documents and the live counters start again from zero.
 */
const COUNTING_VERSION = 2;

export class VisitorService {
	private readonly collectionName = 'counters';
	private readonly logCollectionName = 'visitor_logs';
	private readonly summaryCollectionName = 'summaries';
	private readonly docId = 'visitors';
	private readonly analyticsSummaryDocId = 'analytics_aggregation';
	private repository = new VisitorRepository();

	private get db() {
		return db;
	}

	/**
	 * Increment visitor count and log details.
	 */
	async increment(logData?: VisitorLogData): Promise<void> {
		const currentDb = this.db;
		if (!currentDb) {
			console.warn('VisitorService: Database not initialized, skipping increment.');
			return;
		}

		// Invalidate caches on increment
		persistentCache.clear('visitor_stats');
		persistentCache.clear('analytics_summary');

		const ref = currentDb.collection(this.collectionName).doc(this.docId);
		const todayDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }); // YYYY-MM-DD

		try {
			await currentDb.runTransaction(async (t) => {
				const doc = await t.get(ref);

				if (!doc.exists) {
					t.set(ref, {
						total: 1,
						today: 1,
						lastUpdated: todayDate
					});
					return;
				}

				const data = doc.data() as VisitorStats;
				const isNewDay = data.lastUpdated !== todayDate;

				t.update(ref, {
					total: FieldValue.increment(1),
					today: isNewDay ? 1 : FieldValue.increment(1),
					lastUpdated: todayDate
				});
			});

			if (logData) {
				// Log write + analytics in parallel — neither depends on the other
				await Promise.all([
					currentDb.collection(this.logCollectionName).add({
						...sanitizeForFirestore(logData),
						timestamp: FieldValue.serverTimestamp()
					}),
					this.updateAnalyticsSummary(logData)
				]);
			}
		} catch (error) {
			console.error('VisitorService: Error during increment', error);
		}
	}

	/**
	 * Updates the pre-aggregated analytics summary document.
	 */
	private async updateAnalyticsSummary(log: VisitorLogData): Promise<void> {
		const currentDb = this.db;
		if (!currentDb) return;

		const summaryRef = currentDb
			.collection(this.summaryCollectionName)
			.doc(this.analyticsSummaryDocId);

		try {
			await currentDb.runTransaction(async (t) => {
				const doc = await t.get(summaryRef);
				const now = new Date().toISOString();

				// Simplified Referrer
				let ref = 'Direct';
				try {
					if (log.referer) {
						const url = new URL(log.referer);
						ref = url.hostname;
						if (ref.includes('google')) ref = 'Google';
						if (ref.includes('linkedin')) ref = 'LinkedIn';
						if (ref.includes('facebook')) ref = 'Facebook';
						if (ref.includes('twitter') || ref.includes('x.com')) ref = 'Twitter/X';
					}
				} catch {
					ref = 'Other';
				}

				const pathKey = log.path.replace(/\//g, '_') || 'home';
				const deviceKey = log.device || 'Desktop';
				const browserKey = log.browser || 'Unknown';
				const referrerKey = ref.replace(/\./g, '_');

				if (!doc.exists) {
					t.set(summaryRef, {
						topPages: { [pathKey]: 1 },
						deviceMix: { [deviceKey]: 1 },
						browserMix: { [browserKey]: 1 },
						referrers: { [referrerKey]: 1 },
						updatedAt: now
					});
				} else {
					t.update(summaryRef, {
						[`topPages.${pathKey}`]: FieldValue.increment(1),
						[`deviceMix.${deviceKey}`]: FieldValue.increment(1),
						[`browserMix.${browserKey}`]: FieldValue.increment(1),
						[`referrers.${referrerKey}`]: FieldValue.increment(1),
						updatedAt: now
					});
				}
			});
		} catch (error) {
			console.error('VisitorService: Failed to update analytics summary', error);
		}
	}

	async getStats(): Promise<VisitorStats | null> {
		return persistentCache.getWithFetch(
			'visitor_stats',
			async () => {
				const currentDb = this.db;
				if (!currentDb) return null;

				try {
					const doc = await currentDb.collection(this.collectionName).doc(this.docId).get();
					if (!doc.exists) return null;
					let data = doc.data() as VisitorStats & {
						countingVersion?: number;
						locationPurge?: number;
					};
					if ((data.countingVersion ?? 1) < COUNTING_VERSION && VERCEL_ENV === 'production') {
						data = (await this.archiveLegacyCounts()) ?? data;
					}
					if ((data.locationPurge ?? 0) < LOCATION_PURGE_VERSION && VERCEL_ENV === 'production') {
						// Runs in the background; done once all old location data is gone.
						void this.purgeLocationData();
					}
					const todayDate = new Date().toLocaleDateString('en-CA', {
						timeZone: 'Asia/Jakarta'
					});

					if (data.lastUpdated !== todayDate) {
						return { ...data, today: 0 };
					}
					return data;
				} catch (error: unknown) {
					if (
						error &&
						typeof error === 'object' &&
						'code' in error &&
						(error as { code: number }).code === 8
					) {
						console.error('VisitorService: Quota exceeded while fetching stats');
						return persistentCache.get<VisitorStats>('visitor_stats');
					}
					console.error('VisitorService: Failed to get stats', error);
					return { total: 0, today: 0, lastUpdated: '' };
				}
			},
			5 * 60 * 1000 // 5 minutes
		);
	}

	/**
	 * One-time switch to browser-side counting: copies the counter, the geo
	 * summary and the analytics summary to `*_legacy` documents and resets the
	 * live ones. Runs in a transaction, so concurrent callers do it once; only
	 * the production deployment calls it. Returns the reset counter.
	 */
	private async archiveLegacyCounts(): Promise<VisitorStats | null> {
		const currentDb = this.db;
		if (!currentDb) return null;

		const counters = currentDb.collection(this.collectionName);
		const summaries = currentDb.collection(this.summaryCollectionName);
		const counterRef = counters.doc(this.docId);
		const analyticsRef = summaries.doc(this.analyticsSummaryDocId);
		const now = new Date().toISOString();
		const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
		const fresh = { total: 0, today: 0, lastUpdated: today };

		try {
			const archived = await currentDb.runTransaction(async (t) => {
				const [counter, analytics] = await Promise.all([t.get(counterRef), t.get(analyticsRef)]);
				const current = counter.data() as (VisitorStats & { countingVersion?: number }) | undefined;
				if ((current?.countingVersion ?? 1) >= COUNTING_VERSION) return false;

				t.set(counters.doc(`${this.docId}_legacy`), { ...current, archivedAt: now });
				if (analytics.exists) {
					t.set(summaries.doc(`${this.analyticsSummaryDocId}_legacy`), {
						...analytics.data(),
						archivedAt: now
					});
				}
				t.set(counterRef, { ...fresh, countingVersion: COUNTING_VERSION, countingSince: now });
				t.set(analyticsRef, {
					topPages: {},
					deviceMix: {},
					browserMix: {},
					referrers: {},
					updatedAt: now
				});
				return true;
			});
			if (archived) {
				persistentCache.clear('analytics_summary');
				console.log('VisitorService: archived legacy visitor counts and reset the counters');
			}
			return fresh;
		} catch (error) {
			console.error('VisitorService: Failed to archive legacy visitor counts', error);
			return null;
		}
	}

	async getRecentLogs(limit: number = 20): Promise<VisitorLogData[]> {
		try {
			// Limit always small for recent logs
			return await this.repository.getRecent(Math.min(limit, 50));
		} catch (error: unknown) {
			if (
				error &&
				typeof error === 'object' &&
				'code' in error &&
				(error as { code: number }).code === 8
			) {
				return [];
			}
			console.error('VisitorService: Failed to get recent logs', error);
			return [];
		}
	}

	/**
	 * Get aggregated analytics for the dashboard.
	 * Now uses summary document to avoid expensive log queries.
	 */
	async getAnalytics(): Promise<VisitorAnalytics> {
		const cacheKey = 'analytics_summary';

		return persistentCache.getWithFetch(
			cacheKey,
			async () => {
				const currentDb = this.db;
				if (!currentDb) return { topPages: [], deviceMix: [], browserMix: [], referrers: [] };

				try {
					const doc = await currentDb
						.collection(this.summaryCollectionName)
						.doc(this.analyticsSummaryDocId)
						.get();

					if (!doc.exists) {
						return { topPages: [], deviceMix: [], browserMix: [], referrers: [] };
					}

					const data = doc.data() || {};

					const format = (obj: Record<string, number> = {}) =>
						Object.entries(obj).sort((a, b) => b[1] - a[1]);

					return {
						topPages: format(data.topPages)
							.map(([k, v]) => [k.replace(/_/g, '/'), v] as [string, number])
							.slice(0, 10),
						deviceMix: format(data.deviceMix),
						browserMix: format(data.browserMix).slice(0, 5),
						referrers: format(data.referrers)
							.map(([k, v]) => [k.replace(/_/g, '.'), v] as [string, number])
							.slice(0, 5)
					};
				} catch (error: unknown) {
					console.error('VisitorService: Failed to get analytics', error);
					return (
						persistentCache.get<VisitorAnalytics>(cacheKey) || {
							topPages: [],
							deviceMix: [],
							browserMix: [],
							referrers: []
						}
					);
				}
			},
			30 * 60 * 1000 // 30 minutes
		);
	}

	/**
	 * Deletes visitor location data recorded before location tracking was
	 * removed: the geo summary documents, and the IP / country / city / region /
	 * coordinate fields of old visitor logs. Works through the logs in batches
	 * (at most PURGE_MAX_PER_RUN per call, to stay within Firestore quotas) and
	 * marks counters/visitors.locationPurge once nothing is left. Safe to call
	 * repeatedly and concurrently; also run from the daily cleanup cron.
	 */
	async purgeLocationData(): Promise<{ logsCleaned: number; done: boolean }> {
		const currentDb = this.db;
		if (!currentDb || this.purging) return { logsCleaned: 0, done: false };
		this.purging = true;
		try {
			const summaries = currentDb.collection(this.summaryCollectionName);
			await Promise.all(GEO_SUMMARY_DOCS.map((id) => summaries.doc(id).delete()));

			const strip = Object.fromEntries(LOCATION_FIELDS.map((f) => [f, FieldValue.delete()]));
			let cleaned = 0;
			let done = false;
			while (cleaned < PURGE_MAX_PER_RUN) {
				// Every old log has an `ip` field; logs written since never do.
				const snapshot = await currentDb
					.collection(this.logCollectionName)
					.where('ip', '!=', null)
					.limit(PURGE_BATCH)
					.get();
				if (snapshot.empty) {
					done = true;
					break;
				}
				const batch = currentDb.batch();
				snapshot.docs.forEach((doc) => batch.update(doc.ref, strip));
				await batch.commit();
				cleaned += snapshot.size;
			}

			if (done) {
				await currentDb.collection(this.collectionName).doc(this.docId).update({
					locationPurge: LOCATION_PURGE_VERSION,
					locationPurgedAt: new Date().toISOString()
				});
				persistentCache.clear('visitor_stats');
			}
			console.log(`VisitorService: location purge cleaned ${cleaned} logs (done: ${done})`);
			return { logsCleaned: cleaned, done };
		} catch (error) {
			console.error('VisitorService: location purge failed', error);
			return { logsCleaned: 0, done: false };
		} finally {
			this.purging = false;
		}
	}
	private purging = false;

	/**
	 * Clean up old visitor logs to keep the database lean.
	 * Limited to 500 deletions per call to avoid quota spikes.
	 */
	async clearOldLogs(daysToKeep = 30) {
		const currentDb = this.db;
		if (!currentDb) return 0;

		const cutoff = new Date();
		cutoff.setDate(cutoff.getDate() - daysToKeep);

		try {
			const snapshot = await currentDb
				.collection(this.logCollectionName)
				.where('timestamp', '<', cutoff)
				.limit(500)
				.get();

			if (snapshot.empty) return 0;

			const batch = currentDb.batch();
			snapshot.docs.forEach((doc) => batch.delete(doc.ref));
			await batch.commit();

			return snapshot.size;
		} catch (error) {
			console.error('VisitorService: Failed to clear old logs', error);
			return 0;
		}
	}
}
export const visitorService = new VisitorService();
