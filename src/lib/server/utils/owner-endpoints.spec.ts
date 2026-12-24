import { beforeEach, describe, expect, it, vi } from 'vitest';

const write = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock('#lib/server/config/env.js', () => ({ env: { OWNER_EMAIL: 'owner@example.com' } }));
vi.mock('#lib/server/services/skills.service.js', () => ({
	SkillsService: class {
		updateSkills = write;
	}
}));
vi.mock('#lib/server/services/techstack.service.js', () => ({
	TechStackService: class {
		updateTechStack = write;
	}
}));
vi.mock('#lib/server/services/github-storage.service.js', () => ({
	GitHubStorageService: class {
		uploadResumeFile = write;
	}
}));
vi.mock('#lib/server/services/settings.service.js', () => ({
	settingsService: { updateResumeSettings: write }
}));
vi.mock('#lib/server/services/upload.service.js', () => ({
	UploadService: class {
		uploadFile = write;
	}
}));
vi.mock('#lib/server/repositories/projects.repository.js', () => ({
	ProjectsRepository: class {}
}));
vi.mock('#lib/server/services/projects.service.js', () => ({
	ProjectsService: class {
		create = write;
	}
}));

import { PUT as putSkills } from '../../../routes/api/skills/[lang]/+server';
import { PUT as putTechStack } from '../../../routes/api/techstack/[lang]/+server';
import { POST as postResume } from '../../../routes/api/resume/upload/+server';
import { POST as postUpload } from '../../../routes/api/uploads/+server';
import { POST as postProject } from '../../../routes/api/projects/store/+server';

type Handler = (event: never) => Response | Promise<Response>;

function resumeForm() {
	const form = new FormData();
	form.append('file', new File(['%PDF-1.4'], 'cv.pdf', { type: 'application/pdf' }));
	form.append('locale', 'id');
	return form;
}

const endpoints: [string, Handler, () => BodyInit][] = [
	['skills', putSkills as Handler, () => JSON.stringify({ items: ['GIS'] })],
	['techstack', putTechStack as Handler, () => JSON.stringify({ categories: [] })],
	['resume/upload', postResume as Handler, resumeForm],
	['uploads', postUpload as Handler, () => '{}'],
	['projects/store', postProject as Handler, () => '{}']
];

const call = (handler: Handler, body: BodyInit, user?: { email: string }) =>
	handler({
		params: { lang: 'id' },
		locals: { user },
		request: new Request('http://localhost/api', { method: 'POST', body })
	} as never);

describe.each(endpoints)('/api/%s', (_name, handler, body) => {
	beforeEach(() => write.mockClear());

	it('rejects signed-out visitors and other accounts without writing', async () => {
		expect((await call(handler, body())).status).toBe(401);
		expect((await call(handler, body(), { email: 'someone@example.com' })).status).toBe(401);
		expect(write).not.toHaveBeenCalled();
	});

	it('lets the owner write', async () => {
		const response = await call(handler, body(), { email: 'owner@example.com' });
		expect(response.ok).toBe(true);
		expect(write).toHaveBeenCalled();
	});
});
