import { describe, it, expect, vi } from 'vitest';

vi.mock('#lib/server/config/env.js', () => ({ env: { OWNER_EMAIL: 'owner@example.com' } }));

const { isProjectPublic, isOwner, visibleProjects } = await import('./project-visibility');

const projects = [
	{ slug: 'live', published: true },
	{ slug: 'legacy' } as { slug: string; published?: boolean },
	{ slug: 'draft', published: false }
];

describe('project visibility', () => {
	it('treats only an explicit published: false as a draft', () => {
		expect(isProjectPublic({ published: true })).toBe(true);
		expect(isProjectPublic({})).toBe(true);
		expect(isProjectPublic({ published: false })).toBe(false);
	});

	it('hides drafts from visitors', () => {
		const locals = {} as App.Locals;
		expect(isOwner(locals)).toBe(false);
		expect(visibleProjects(projects, locals).map((p) => p.slug)).toEqual(['live', 'legacy']);
	});

	it('shows drafts to the owner only', () => {
		const owner = { user: { email: 'owner@example.com' } } as unknown as App.Locals;
		const other = { user: { email: 'someone@example.com' } } as unknown as App.Locals;
		expect(visibleProjects(projects, owner)).toHaveLength(3);
		expect(visibleProjects(projects, other)).toHaveLength(2);
	});
});
