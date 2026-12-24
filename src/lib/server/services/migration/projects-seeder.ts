import type { Project, SerializedTag } from '#lib/types.js';
import { projectsService } from '../projects.service';

/**
 * New portfolio projects, added as unpublished drafts.
 *
 * Run once from /admin/migrate. A project whose slug already exists is skipped,
 * so running it again never overwrites edits made in the admin panel.
 * Review each draft in /admin/projects, then switch on "published".
 */

const SITE = 'https://www.mikeudev.my.id';
const img = (slug: string, file: string) => `${SITE}/images/projects/${slug}/${file}`;

const tag = (name: string, iconName: string, color: string): SerializedTag => ({
	name,
	iconName,
	color,
	url: '#'
});

const T = {
	sveltekit: tag('SvelteKit', 'SiSvelte', '#FF3E00'),
	typescript: tag('TypeScript', 'SiTypescript', '#3178C6'),
	tailwind: tag('Tailwind CSS', 'SiTailwindcss', '#06B6D4'),
	postgres: tag('PostgreSQL', 'SiPostgresql', '#4169E1'),
	redis: tag('Redis', 'SiRedis', '#DC382D'),
	leaflet: tag('Leaflet', 'SiLeaflet', '#199900'),
	python: tag('Python', 'SiPython', '#3776AB'),
	opencv: tag('OpenCV', 'SiOpencv', '#5C3EE8'),
	flask: tag('Flask', 'SiFlask', '#000000'),
	sklearn: tag('scikit-learn', 'SiScikitlearn', '#F7931E'),
	jupyter: tag('Jupyter', 'SiJupyter', '#F37626'),
	openlayers: tag('OpenLayers', 'SiOpenlayers', '#1F6B75'),
	nextjs: tag('Next.js', 'SiNextdotjs', '#000000'),
	firebase: tag('Firebase', 'SiFirebase', '#DD2C00'),
	gemini: tag('Gemini', 'SiGooglegemini', '#8E75B2'),
	laravel: tag('Laravel', 'SiLaravel', '#FF2D20'),
	turf: tag('Turf.js', 'SiTurf', '#3FB27F')
};

type NewProject = Omit<Project, 'id' | 'createdAt' | 'updatedAt'> & { slug: string };

export const NEW_PROJECTS: NewProject[] = [
	{
		slug: 'mata-plat',
		title_id: 'Mata Plat: Pemantauan Parkir Berbasis AI',
		title_en: 'Mata Plat: AI-Powered Parking Monitoring',
		description_id:
			'Platform pemantauan parkir regional yang membaca plat nomor kendaraan dari CCTV. Engine AI di lapangan mendeteksi kendaraan dan plat, lalu dashboard mengelola sesi parkir, tarif, member, dan laporan pendapatan.',
		description_en:
			'A regional parking monitoring platform that reads licence plates from CCTV. An on-site AI engine detects vehicles and plates, while the dashboard manages parking sessions, rates, members and revenue reports.',
		content: `<h3>Project Overview</h3>
<p>Mata Plat is a barrier-less smart parking system made of two parts: <strong>Mata Plat Engine</strong>, a Python service that runs next to the cameras, and the <strong>Mata Plat Dashboard</strong>, a SvelteKit command centre for one or more parking locations.</p>
<h3>Mata Plat Engine</h3>
<ul>
<li><strong>Video ingestion:</strong> RTSP and HLS streams are read in their own threads so the stream never waits on inference.</li>
<li><strong>Detection:</strong> YOLOv8 finds vehicles and a dedicated detector finds the plate. Both models are loaded once and shared by every camera to save GPU memory.</li>
<li><strong>Region of interest:</strong> only vehicles inside the polygon drawn on the dashboard are processed.</li>
<li><strong>Movement state machine:</strong> a vehicle that stops triggers a plate read, and a moving one stops the scan.</li>
<li><strong>Plate reading:</strong> PaddleOCR runs in a background queue after upscaling, denoising and CLAHE contrast, and the result is corrected against the Indonesian plate format.</li>
</ul>
<h3>Mata Plat Dashboard</h3>
<ul>
<li><strong>Signed events:</strong> the engine posts events to a REST API guarded by API keys scoped to a location, HMAC-SHA256 signatures, timestamps and hardware ID binding.</li>
<li><strong>Parking sessions:</strong> entry and exit are paired automatically, duplicates within five minutes are ignored, and unread plates are merged once the real plate is read.</li>
<li><strong>Fraud check:</strong> a member plate seen on the wrong vehicle type is flagged for the operator.</li>
<li><strong>Rates and payments:</strong> base rate, hourly rate, daily cap and lost-ticket fines, with members exempt from daily fees.</li>
<li><strong>Operations:</strong> gates, locations, members, blacklist, live monitoring, health status in Redis, reports and signed webhooks for partners.</li>
</ul>`,
		thumbnailUrl: img('mata-plat', 'thumbnail.webp'),
		imagesUrl: [img('mata-plat', 'thumbnail.webp')],
		repoUrl: '',
		demoUrl: '',
		published: false,
		pinned: true,
		tags: [T.sveltekit, T.typescript, T.postgres, T.redis, T.leaflet, T.python, T.opencv, T.flask]
	},
	{
		slug: 'analisis-sentimen-google-play',
		title_id: 'Analisis Sentimen dan Ketidaksesuaian Rating Ulasan Google Play',
		title_en: 'Google Play Review Sentiment and Rating Mismatch Analysis',
		description_id:
			'Penelitian skripsi yang membandingkan Multinomial Naive Bayes, Linear SVM, dan Logistic Regression untuk menebak sentimen ulasan Google Play, lalu menyaring ulasan yang rating bintangnya tidak sesuai dengan isinya.',
		description_en:
			'Undergraduate thesis research comparing Multinomial Naive Bayes, Linear SVM and Logistic Regression to predict the sentiment of Google Play reviews, then filtering reviews whose star rating does not match their text.',
		content: `<h3>Project Overview</h3>
<p>A star rating and the review written beside it do not always agree. This research trains three classic text classifiers on Google Play reviews and uses their out-of-fold predictions to filter candidate reviews whose rating and text disagree, such as complaints hidden behind a high rating.</p>
<h3>Method</h3>
<ul>
<li><strong>Data:</strong> the public Google Play Store Reviews dataset on Kaggle, with sentiment labels taken from the rating (1 to 2 negative, 3 neutral, 4 to 5 positive). 11,244 reviews remain after cleaning.</li>
<li><strong>Preprocessing:</strong> text cleaning that keeps negation words, and lemmatization with part-of-speech tags.</li>
<li><strong>Ablation:</strong> 24 configurations compared with 5-fold cross-validation, covering count or TF-IDF vectors, lemmatization and random oversampling.</li>
<li><strong>Final models:</strong> grid search, evaluation on an 80/20 stratified split, and McNemar tests between models.</li>
<li><strong>Mismatch filtering:</strong> out-of-fold predictions sort reviews into mismatch types and confidence tiers.</li>
</ul>
<h3>Results</h3>
<ul>
<li><strong>Test accuracy on 2,249 reviews:</strong> Linear SVM 68.2%, Logistic Regression 67.5% and Naive Bayes 65.8%.</li>
<li><strong>Agreement:</strong> 67.2% of reviews matched their rating in the out-of-fold run, and the rest became candidates to review.</li>
<li><strong>What helped:</strong> oversampling and keeping negation words raised macro F1, while lemmatization barely changed it.</li>
</ul>
<p>The full pipeline runs from one script, and the results are also prepared for a Tableau dashboard.</p>`,
		thumbnailUrl: img('analisis-sentimen-google-play', 'thumbnail.webp'),
		imagesUrl: [
			img('analisis-sentimen-google-play', 'confusion-matrix-svm.webp'),
			img('analisis-sentimen-google-play', 'kata-penentu-logistic-regression.webp')
		],
		repoUrl: 'https://github.com/mikeu-dev/google-play-sentiment-mismatch-analysis',
		demoUrl: '',
		published: false,
		pinned: true,
		tags: [T.python, T.sklearn, T.jupyter]
	},
	{
		slug: 'portal-purwakarta',
		title_id: 'Portal Purwakarta',
		title_en: 'Purwakarta Regency Portal',
		description_id:
			'Portal informasi publik Kabupaten Purwakarta yang menyatukan berita, artikel, pengumuman, PPID, infografis, data BPS, profil daerah, dan peta GIS dalam dua bahasa.',
		description_en:
			'The public information portal of Purwakarta Regency, bringing news, articles, announcements, public information (PPID), infographics, statistics, the regional profile and GIS maps together in two languages.',
		content: `<h3>Project Overview</h3>
<p>Portal Purwakarta gives residents one place for public information and digital services from the regency. The SvelteKit 5 front end renders on the server and draws its content from a separate backend API.</p>
<h3>Key Features</h3>
<ul>
<li><strong>News, articles and announcements:</strong> category pages, yearly and monthly archives, related posts and share counts.</li>
<li><strong>Public information (PPID):</strong> documents served from the regency's PPID API.</li>
<li><strong>GIS maps:</strong> map pages built with OpenLayers.</li>
<li><strong>Regional data:</strong> statistics charts with amCharts 5, demographics, natural resources and infographics.</li>
<li><strong>Regional profile:</strong> vision and mission, leaders, officials, regional agencies, and the coat of arms.</li>
<li><strong>Bilingual:</strong> Indonesian and English with Paraglide.</li>
</ul>
<h3>Engineering Notes</h3>
<ul>
<li>Tailwind CSS 4 with Flowbite Svelte components.</li>
<li>Runs as a Node server in Docker with adapter-node.</li>
<li>API keys stay on the server, so the browser never sees them.</li>
</ul>`,
		thumbnailUrl: img('portal-purwakarta', 'thumbnail.webp'),
		imagesUrl: [img('portal-purwakarta', 'thumbnail.webp')],
		repoUrl: '',
		demoUrl: '',
		published: false,
		pinned: true,
		tags: [T.sveltekit, T.typescript, T.tailwind, T.openlayers]
	},
	{
		slug: 'jejak-meong',
		title_id: 'Jejak Meong: Peta Kucing Hilang',
		title_en: 'Jejak Meong: Lost Cat Map',
		description_id:
			'Aplikasi komunitas untuk melaporkan dan menemukan kucing hilang. Laporan tampil di peta interaktif dan daftar, dan ras kucing dikenali otomatis dari foto dengan Gemini.',
		description_en:
			'A community app for reporting and finding lost cats. Reports appear on an interactive map and in a list, and the cat breed is recognised from the photo with Gemini.',
		content: `<h3>Project Overview</h3>
<p>Jejak Meong helps cat lovers report cats that are lost or found near them. Every report is pinned on a map so neighbours can see what happened close to home.</p>
<h3>Key Features</h3>
<ul>
<li><strong>Interactive map:</strong> reports placed by location with OpenLayers, plus a list view.</li>
<li><strong>Easy reporting:</strong> a photo, a description and a location for each lost or found cat.</li>
<li><strong>AI breed detection:</strong> Gemini through Google Genkit suggests the breed from the photo.</li>
<li><strong>Google sign-in:</strong> Firebase Authentication, with data in Cloud Firestore.</li>
<li><strong>Bilingual and installable:</strong> Indonesian and English, dark mode, responsive layout and PWA support.</li>
</ul>`,
		thumbnailUrl: img('jejak-meong', 'thumbnail.webp'),
		imagesUrl: [
			'https://raw.githubusercontent.com/mikeu-dev/portfolio-assets/main/images/projects/jejak-meong/base.png'
		],
		repoUrl: 'https://github.com/mikeu-dev/jejak-meong',
		demoUrl: 'https://jejak-meong.vercel.app',
		published: false,
		pinned: false,
		tags: [T.nextjs, T.typescript, T.openlayers, T.firebase, T.gemini, T.tailwind]
	},
	{
		slug: 'lahan-cerdas',
		title_id: 'Lahan Cerdas: Prototipe WebGIS Potensi Lahan',
		title_en: 'Lahan Cerdas: Land Potential WebGIS Prototype',
		description_id:
			'Prototipe WebGIS untuk melihat batas kecamatan dan desa serta kawasan peruntukan industri di Kabupaten Purwakarta, lengkap dengan alat gambar yang menghitung luas dan perkiraan harga lahan.',
		description_en:
			'A WebGIS prototype showing district and village boundaries and industrial zones in Purwakarta Regency, with drawing tools that measure an area and give a rough land price.',
		content: `<h3>Project Overview</h3>
<p>Lahan Cerdas is an early prototype of a platform that helps investors, planners and researchers read the potential of a piece of land. It is still in progress.</p>
<h3>What Works Today</h3>
<ul>
<li><strong>Map layers:</strong> district and village boundaries and the industrial zone plan of Purwakarta Regency, shown with OpenLayers.</li>
<li><strong>Drawing tools:</strong> points, lines and polygons. A drawn polygon is simplified with Turf.js, its area is measured, and a rough price is calculated from a base rate per square metre.</li>
</ul>
<h3>Planned</h3>
<ul>
<li>A Laravel 12 and PostGIS backend whose data model already covers land plots, price sources, price history, location factors and scores, business recommendations and investment simulations.</li>
</ul>`,
		thumbnailUrl: img('lahan-cerdas', 'thumbnail.webp'),
		imagesUrl: [img('lahan-cerdas', 'thumbnail.webp')],
		repoUrl: 'https://github.com/mikeu-dev/sv-lahan-cerdas',
		demoUrl: '',
		published: false,
		pinned: false,
		tags: [T.sveltekit, T.openlayers, T.turf, T.laravel, T.postgres]
	}
];

/**
 * The home page shows up to six pinned projects. These six cover the GIS and AI
 * work best; every other project is unpinned.
 */
export const PINNED_SLUGS = [
	'mata-plat',
	'geo-draw',
	'satu-peta',
	'upi-jatiluhur',
	'portal-purwakarta',
	'analisis-sentimen-google-play'
];

export interface PinChange {
	slug: string;
	pinned: boolean;
	status: 'updated' | 'unchanged' | 'error';
	message?: string;
}

/** Pins the projects in PINNED_SLUGS and unpins the rest. */
export async function applyPinPlan(): Promise<PinChange[]> {
	const changes: PinChange[] = [];
	const projects = await projectsService.findAll();

	for (const project of projects) {
		if (!project.slug) continue;
		const pinned = PINNED_SLUGS.includes(project.slug);
		if (Boolean(project.pinned) === pinned) {
			changes.push({ slug: project.slug, pinned, status: 'unchanged' });
			continue;
		}
		try {
			await projectsService.update(project.id, { pinned });
			changes.push({ slug: project.slug, pinned, status: 'updated' });
		} catch (error: unknown) {
			changes.push({
				slug: project.slug,
				pinned,
				status: 'error',
				message: error instanceof Error ? error.message : 'Unknown error'
			});
		}
	}

	return changes;
}

export interface SeedProjectResult {
	slug: string;
	status: 'created' | 'skipped' | 'error';
	message?: string;
}

export async function seedNewProjects(): Promise<SeedProjectResult[]> {
	const results: SeedProjectResult[] = [];

	for (const project of NEW_PROJECTS) {
		try {
			const existing = await projectsService.getProjectBySlug(project.slug);
			if (existing) {
				results.push({ slug: project.slug, status: 'skipped', message: 'Slug already exists' });
				continue;
			}
			await projectsService.create(project);
			results.push({ slug: project.slug, status: 'created' });
		} catch (error: unknown) {
			results.push({
				slug: project.slug,
				status: 'error',
				message: error instanceof Error ? error.message : 'Unknown error'
			});
		}
	}

	return results;
}
