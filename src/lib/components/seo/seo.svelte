<script lang="ts">
	import { page } from '$app/state';
	import { locales, baseLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';

	type Props = {
		title?: string;
		description?: string;
		image?: string;
		noindex?: boolean;
		type?: 'website' | 'article';
		article?: {
			publishedTime?: string;
			modifiedTime?: string;
			author?: string;
			tags?: string[];
		};
	};

	let { title, description, image, noindex = false, type = 'website', article }: Props = $props();

	const canonicalBase = 'https://www.mikeudev.my.id';
	const defaultTitle = $derived(m.seo_default_title());
	const defaultDescription = $derived(m.seo_default_description());
	const siteUrl = canonicalBase;
	const finalTitle = $derived(title ? `${title} | Mikeu` : defaultTitle);
	const finalDescription = $derived(description || defaultDescription);

	// Use dynamic OG image if no specific image is provided
	const finalImage = $derived.by(() => {
		let imgUrl = `${siteUrl}/images/og-default.png`;

		if (image) {
			if (image.startsWith('http')) {
				imgUrl = image;
			} else if (image.startsWith('/')) {
				imgUrl = `${siteUrl}${image}`;
			} else {
				imgUrl = image;
			}
		}

		// Proxy through wsrv.nl to compress and resize the image on the fly.
		// This guarantees the image is a lightweight JPEG (< 100KB) and exactly 1200x630,
		// which prevents strict social crawlers (like WhatsApp) from silently dropping large/heavy images.
		// The "/og-image.jpg" path (rather than bare "/") is required for WhatsApp: its crawler
		// decides whether to render an image based on a recognizable file extension in the URL,
		// not just the Content-Type header, so an extensionless proxy URL gets silently ignored.
		if (imgUrl.startsWith('http') && !imgUrl.includes('localhost')) {
			return `https://wsrv.nl/og-image.jpg?url=${encodeURIComponent(imgUrl)}&w=1200&h=630&fit=cover&output=jpg&q=80`;
		}

		return imgUrl;
	});

	// Construct canonical URL using hardcoded domain to avoid non-www issues
	// Remove trailing slash except for root
	const canonicalUrl = $derived.by(() => {
		const path = page.url.pathname.replace(/\/$/, '');
		return path === '' ? `${canonicalBase}/` : `${canonicalBase}${path}`;
	});

	// Generate alternate language links
	const alternatesData = $derived.by(() => {
		const pathSegments = page.url.pathname.split('/').filter(Boolean);
		if (pathSegments.length > 0 && locales.includes(pathSegments[0] as (typeof locales)[number])) {
			pathSegments.shift();
		}
		const cleanPath = '/' + pathSegments.join('/');

		const list = locales.map((locale: string) => {
			const isBase = locale === baseLocale;
			const localizedPath = isBase ? cleanPath : `/${locale}${cleanPath.replace(/\/$/, '')}`;
			const cleanLocPath = localizedPath.replace(/\/$/, '');
			return {
				locale,
				href: cleanLocPath === '' ? `${canonicalBase}/` : `${canonicalBase}${cleanLocPath}`
			};
		});

		const xDefault =
			cleanPath.replace(/\/$/, '') === ''
				? `${canonicalBase}/`
				: `${canonicalBase}${cleanPath.replace(/\/$/, '')}`;

		return { list, xDefault };
	});

	// --- JSON-LD GENERATION ---
	const jsonLd = $derived.by(() => {
		const pathSegments = page.url.pathname.split('/').filter(Boolean);
		if (pathSegments.length > 0 && locales.includes(pathSegments[0] as (typeof locales)[number])) {
			pathSegments.shift();
		}

		const breadcrumbItems = pathSegments.map((segment, index) => {
			const partPath = '/' + pathSegments.slice(0, index + 1).join('/');
			return {
				'@type': 'ListItem',
				position: index + 1,
				name: segment.charAt(0).toUpperCase() + segment.slice(1).replace(/-/g, ' '),
				item: `${canonicalBase}${partPath}`
			};
		});

		const graph: object[] = [
			{
				'@type': 'WebSite',
				name: 'Mikeu Dev',
				url: canonicalBase,
				description: defaultDescription,
				publisher: {
					'@id': `${canonicalBase}/#person`
				}
			},
			{
				'@type': 'Person',
				'@id': `${canonicalBase}/#person`,
				name: m.common_author_name(),
				alternateName: [m.common_alias_name(), 'Mikeu Dev'],
				description: m.hero_subtitle(),
				jobTitle: m.seo_job_title(),
				url: canonicalBase,
				image: {
					'@type': 'ImageObject',
					url: `${siteUrl}/images/og-default.png`
				},
				sameAs: [
					'https://github.com/mikeu-dev',
					'https://www.linkedin.com/in/riki-ruswandi/',
					'https://twitter.com/mikeu_dev'
				]
			}
		];

		if (breadcrumbItems.length > 0) {
			graph.push({
				'@type': 'BreadcrumbList',
				itemListElement: breadcrumbItems
			});
		}

		if (type === 'article') {
			graph.push({
				'@type': 'BlogPosting',
				headline: finalTitle.trim(),
				description: finalDescription.trim(),
				image: finalImage,
				datePublished: article?.publishedTime,
				dateModified: article?.modifiedTime || article?.publishedTime,
				author: {
					'@id': `${canonicalBase}/#person`
				},
				publisher: {
					'@id': `${canonicalBase}/#person`
				}
			});
		}

		return {
			'@context': 'https://schema.org',
			'@graph': graph
		};
	});

	const jsonLdScript = $derived(
		'<script type="application/ld+json">' +
			// escape "<" so text in the data can never close the script tag
			JSON.stringify(jsonLd).replace(/</g, '\\u003c') +
			'</' +
			'script>'
	);

	const authorString = `${m.common_author_name()} (${m.common_alias_name()})`;
</script>

<svelte:head>
	<title>{finalTitle}</title>
	<meta name="description" content={finalDescription} />
	<meta name="author" content={authorString} />
	<meta
		name="keywords"
		content="Riki Ruswandi, Mikeu, Mikeu Dev, Software Engineer, GIS, WebGIS, GIS Developer Indonesia, SvelteKit"
	/>
	<link rel="canonical" href={canonicalUrl} />
	{#if noindex}
		<meta name="robots" content="noindex, nofollow" />
	{/if}

	{#each alternatesData.list as alt (alt.locale)}
		<link rel="alternate" hreflang={alt.locale} href={alt.href} />
	{/each}
	<link rel="alternate" hreflang="x-default" href={alternatesData.xDefault} />

	<!-- Open Graph / Facebook & WhatsApp -->
	<meta property="og:site_name" content="Mikeu Dev" />
	<meta property="og:type" content={type === 'article' ? 'article' : 'website'} />
	<meta property="og:url" content={canonicalUrl} />
	<meta property="og:title" content={finalTitle} />
	<meta property="og:description" content={finalDescription} />

	<!-- Image to display -->
	<meta property="og:image" content={finalImage} />
	<meta property="og:image:secure_url" content={finalImage} />

	<!-- Explicit type is required for WhatsApp: unlike Facebook/Twitter it won't trust the
	     Content-Type response header alone to decide whether the og:image is renderable. -->
	<meta property="og:image:type" content="image/jpeg" />

	<!-- Standard dimensions for social media (Facebook/Twitter/LinkedIn) -->
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />

	{#if type === 'article' && article?.publishedTime}
		<meta property="article:published_time" content={article.publishedTime} />
	{/if}

	<!-- Microsoft / Microsoft Apps -->
	<meta name="msapplication-TileImage" content={finalImage} />
	<meta name="msapplication-TileColor" content="#0f172a" />

	<!-- Twitter -->
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:url" content={canonicalUrl} />
	<meta name="twitter:title" content={finalTitle} />
	<meta name="twitter:description" content={finalDescription} />
	<meta name="twitter:image" content={finalImage} />
	<meta name="twitter:site" content="@mikeu_dev" />
	<meta name="twitter:creator" content="@mikeu_dev" />

	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html jsonLdScript}
</svelte:head>
