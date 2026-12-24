import type { RequestEvent } from '@sveltejs/kit';
import type { Project } from '#lib/types.js';
import { ProjectsService } from '../../../lib/server/services/projects.service';
import { ProjectsRepository } from '../../../lib/server/repositories/projects.repository';
import { HttpException } from '../../../lib/server/exceptions/http.exception';
import { projectSchema } from '#lib/server/schemas/project.schema.js';
import { logError } from '#lib/server/utils/logger.js';
import { env } from '#lib/server/config/env.js';
import { z } from 'zod';
import { visibleProjects } from '#lib/server/utils/project-visibility.js';

const projectsService = new ProjectsService(new ProjectsRepository());

export async function GET({ url, locals }: RequestEvent) {
	try {
		const tag = url.searchParams.get('tag') || undefined;
		const limit = url.searchParams.get('limit')
			? parseInt(url.searchParams.get('limit')!)
			: undefined;
		const offset = url.searchParams.get('offset')
			? parseInt(url.searchParams.get('offset')!)
			: undefined;
		const orderBy = url.searchParams.get('orderBy') || 'createdAt';
		const orderDirection = (url.searchParams.get('orderDirection') as 'asc' | 'desc') || 'desc';

		const projects = await projectsService.findProjects({
			tag,
			limit,
			offset,
			orderBy,
			orderDirection
		});
		return Response.json(visibleProjects(projects, locals));
	} catch (e) {
		if (e instanceof HttpException) {
			return Response.json({ message: e.message }, { status: e.status });
		}
		logError('API:Projects:GET', e);
		return Response.json({ message: 'Internal Server Error' }, { status: 500 });
	}
}

export async function POST({ request, locals }: RequestEvent) {
	// Auth check - only owner can create projects
	if (!locals.user) {
		return Response.json({ message: 'Unauthorized' }, { status: 401 });
	}

	if (locals.user.email !== env.OWNER_EMAIL) {
		return Response.json({ message: 'Forbidden' }, { status: 403 });
	}

	try {
		const data = await request.json();

		// Validate input
		const validatedData = projectSchema.parse(data);

		const project = await projectsService.create(
			validatedData as unknown as Omit<Project, 'id' | 'createdAt' | 'updatedAt'>
		);
		return Response.json(project, { status: 201 });
	} catch (e) {
		if (e instanceof z.ZodError) {
			return Response.json(
				{
					message: 'Validation error',
					errors: e.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
				},
				{ status: 400 }
			);
		}
		if (e instanceof HttpException) {
			return Response.json({ message: e.message }, { status: e.status });
		}
		logError('API:Projects:POST', e);
		return Response.json({ message: 'Internal Server Error' }, { status: 500 });
	}
}

export const prerender = false;
