import type { Project } from '#lib/types.js';
import { env } from '#lib/server/config/env.js';

/**
 * A project is public unless it is explicitly saved as a draft (published: false).
 * Projects saved before the published flag existed stay visible.
 */
export function isProjectPublic(project: Pick<Project, 'published'>): boolean {
	return project.published !== false;
}

/** True when the signed-in user is the site owner, who may see drafts. */
export function isOwner(locals: App.Locals): boolean {
	const email = (locals.user as { email?: string } | undefined)?.email;
	return Boolean(email && env.OWNER_EMAIL && email === env.OWNER_EMAIL);
}

/** Drops drafts unless the owner is looking. */
export function visibleProjects<T extends Pick<Project, 'published'>>(
	projects: T[],
	locals: App.Locals
): T[] {
	return isOwner(locals) ? projects : projects.filter(isProjectPublic);
}
