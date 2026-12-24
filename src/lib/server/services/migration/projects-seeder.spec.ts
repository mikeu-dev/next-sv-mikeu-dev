import { describe, it, expect, vi, beforeEach } from 'vitest';

const findAll = vi.fn();
const update = vi.fn();
vi.mock('../projects.service', () => ({ projectsService: { findAll, update } }));

const { applyPinPlan, PINNED_SLUGS, NEW_PROJECTS } = await import('./projects-seeder');

describe('applyPinPlan', () => {
	beforeEach(() => {
		findAll.mockReset();
		update.mockReset();
	});

	it('pins the showcase projects and unpins the rest, skipping ones already right', async () => {
		findAll.mockResolvedValue([
			{ id: '1', slug: 'geo-draw', pinned: true },
			{ id: '2', slug: 'cubets', pinned: true },
			{ id: '3', slug: 'mata-plat', pinned: false },
			{ id: '4', slug: 'emameun', pinned: false }
		]);

		const changes = await applyPinPlan();

		expect(update).toHaveBeenCalledTimes(2);
		expect(update).toHaveBeenCalledWith('2', { pinned: false });
		expect(update).toHaveBeenCalledWith('3', { pinned: true });
		expect(changes.filter((c) => c.status === 'unchanged').map((c) => c.slug)).toEqual([
			'geo-draw',
			'emameun'
		]);
	});

	it('keeps the home page at six pins at most', () => {
		expect(PINNED_SLUGS.length).toBeLessThanOrEqual(6);
		for (const p of NEW_PROJECTS) {
			expect(p.pinned).toBe(PINNED_SLUGS.includes(p.slug));
			expect(p.published).toBe(false);
		}
	});
});
