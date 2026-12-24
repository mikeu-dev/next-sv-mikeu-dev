import type { PageServerLoad } from './$types';
import { skillsService } from '#lib/server/services/skills.service.js';
import { projectsService } from '#lib/server/services/projects.service.js';
import { blogService } from '#lib/server/services/blog.service.js';
import { JourneyService } from '#lib/server/services/journey.service.js';
import type { JourneyItem } from '#lib/types.js';
import { visibleProjects } from '#lib/server/utils/project-visibility.js';

export const prerender = false;

export const load: PageServerLoad = async ({ locals, setHeaders }) => {
	const locale = (locals.paraglide?.locale || 'id') as 'en' | 'id';

	// Set short CDN cache to protect Firebase Free Tier, disable when logged in
	setHeaders({
		'cache-control': locals.user
			? 'private, no-store'
			: 'public, s-maxage=10, stale-while-revalidate=30'
	});

	const [projects, skillsResult, latestPostsResult, journeyResult] = await Promise.all([
		projectsService.findAll().catch(() => []),
		skillsService.getSkills(locale).catch(() => null),
		blogService.getPublishedPostsByLocale(locale).catch(() => null),
		new JourneyService().getJourney(locale).catch(() => null)
	]);

	return {
		projects: visibleProjects(projects, locals),
		skills: (skillsResult as { items: string[] })?.items || [],
		latestPosts: latestPostsResult?.posts.slice(0, 3) || [],
		journey: ((journeyResult as { items?: JourneyItem[] } | null)?.items || []).slice(0, 4)
	};
};
