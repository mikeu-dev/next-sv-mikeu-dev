<script lang="ts">
	import { toast } from 'svelte-sonner';

	interface MigrationResult {
		collection: string;
		status: 'success' | 'error';
		message?: string;
	}

	let migrating = $state(false);

	interface SeedProjectResult {
		slug: string;
		status: 'created' | 'skipped' | 'error';
		message?: string;
	}

	let seeding = $state(false);
	let seedResults = $state<SeedProjectResult[]>([]);

	const seedLabels: Record<SeedProjectResult['status'], string> = {
		created: 'Ditambahkan sebagai draf',
		skipped: 'Sudah ada, dilewati',
		error: 'Gagal'
	};

	interface PinChange {
		slug: string;
		pinned: boolean;
		status: 'updated' | 'unchanged' | 'error';
		message?: string;
	}

	let pinning = $state(false);
	let pinChanges = $state<PinChange[]>([]);

	async function applyPins() {
		pinning = true;
		pinChanges = [];
		try {
			const response = await fetch('/api/admin/apply-pins', { method: 'POST' });
			const data = await response.json();
			if (response.ok) {
				pinChanges = data.changes;
				toast.success('Pin proyek sudah diatur.');
			} else {
				toast.error(data.message || 'Gagal mengatur pin');
			}
		} catch (error: unknown) {
			toast.error(error instanceof Error ? error.message : 'Gagal mengatur pin');
		} finally {
			pinning = false;
		}
	}

	async function seedProjects() {
		seeding = true;
		seedResults = [];
		try {
			const response = await fetch('/api/admin/seed-projects', { method: 'POST' });
			const data = await response.json();
			if (response.ok) {
				seedResults = data.results;
				toast.success('Selesai. Cek draf baru di halaman Projects.');
			} else {
				toast.error(data.message || 'Gagal menambahkan proyek');
			}
		} catch (error: unknown) {
			toast.error(error instanceof Error ? error.message : 'Gagal menambahkan proyek');
		} finally {
			seeding = false;
		}
	}
	let results = $state<MigrationResult[]>([]);

	async function runMigration() {
		if (!confirm('Are you sure you want to migrate all local data to Firestore?')) return;

		migrating = true;
		results = [];

		try {
			const response = await fetch('/api/migrate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'migrate-all' })
			});

			const data = await response.json();

			if (response.ok) {
				results = data.results;
				toast.success('Migration completed!');
			} else {
				toast.error(data.error || 'Migration failed');
			}
		} catch (error: unknown) {
			const message = error instanceof Error ? error.message : 'Migration failed';
			toast.error(message);
		} finally {
			migrating = false;
		}
	}
</script>

<div class="container mx-auto max-w-4xl p-6">
	<div class="mb-6">
		<h1 class="text-3xl font-bold">Data Migration</h1>
		<p class="text-muted-foreground">Migrate local data to Firestore</p>
	</div>

	<!-- New Projects Section -->
	<div
		class="mb-6 rounded-lg border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900"
	>
		<h2 class="mb-2 text-xl font-semibold">Tambah 5 proyek baru (draf)</h2>
		<p class="mb-4 text-sm text-muted-foreground">
			Mata Plat, Analisis Sentimen Google Play, Portal Purwakarta, Jejak Meong, dan Lahan Cerdas
			disimpan dengan status belum terbit. Proyek yang slug-nya sudah ada tidak ditimpa. Setelah
			itu, buka Projects, periksa tiap draf, lalu nyalakan Published.
		</p>
		<button
			onclick={seedProjects}
			disabled={seeding}
			class="rounded-lg bg-blue-600 px-6 py-2 text-white hover:bg-blue-700 disabled:opacity-50"
		>
			{seeding ? 'Menambahkan...' : 'Tambahkan draf proyek'}
		</button>

		{#if seedResults.length > 0}
			<ul class="mt-4 space-y-2">
				{#each seedResults as result (result.slug)}
					<li class="flex items-center justify-between rounded-lg border p-3 text-sm">
						<span class="font-mono">{result.slug}</span>
						<span class={result.status === 'error' ? 'text-red-600' : 'text-green-600'}>
							{seedLabels[result.status]}{result.message && result.status === 'error'
								? `: ${result.message}`
								: ''}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<!-- Pinned Projects Section -->
	<div
		class="mb-6 rounded-lg border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900"
	>
		<h2 class="mb-2 text-xl font-semibold">Atur proyek yang di-pin</h2>
		<p class="mb-4 text-sm text-muted-foreground">
			Beranda menampilkan sampai 6 proyek yang di-pin. Tombol ini mem-pin Mata Plat, Geovara, Satu
			Peta, UPI Jatiluhur, Portal Purwakarta, dan Analisis Sentimen Google Play, lalu melepas pin
			proyek lain. Jalankan setelah draf proyek baru ditambahkan.
		</p>
		<button
			onclick={applyPins}
			disabled={pinning}
			class="rounded-lg bg-blue-600 px-6 py-2 text-white hover:bg-blue-700 disabled:opacity-50"
		>
			{pinning ? 'Mengatur...' : 'Terapkan pin'}
		</button>

		{#if pinChanges.length > 0}
			<ul class="mt-4 space-y-2">
				{#each pinChanges as change (change.slug)}
					<li class="flex items-center justify-between rounded-lg border p-3 text-sm">
						<span class="font-mono">{change.slug}</span>
						<span class={change.status === 'error' ? 'text-red-600' : 'text-green-600'}>
							{change.status === 'error'
								? `Gagal: ${change.message ?? ''}`
								: `${change.pinned ? 'Di-pin' : 'Tidak di-pin'}${change.status === 'unchanged' ? ' (tetap)' : ''}`}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<!-- Migrate Local Data Section -->
	<div class="rounded-lg border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
		<h2 class="mb-4 text-xl font-semibold">Migrate Local Data to Firestore</h2>
		<ul class="mb-6 space-y-2">
			<li class="flex items-center gap-2">
				<span class="text-2xl">📚</span>
				<span>TechStack (EN & ID)</span>
			</li>
			<li class="flex items-center gap-2">
				<span class="text-2xl">🚀</span>
				<span>Journey (EN & ID)</span>
			</li>
			<li class="flex items-center gap-2">
				<span class="text-2xl">💪</span>
				<span>Skills (EN & ID)</span>
			</li>
			<li class="flex items-center gap-2">
				<span class="text-2xl">🔗</span>
				<span>Social Links</span>
			</li>
			<li class="flex items-center gap-2">
				<span class="text-2xl">📁</span>
				<span>Projects (EN & ID) - Bilingual Format</span>
			</li>
			<li class="flex items-center gap-2">
				<span class="text-2xl">📝</span>
				<span>Blog Posts (.svx files)</span>
			</li>
		</ul>

		<div class="mb-6 rounded-lg bg-blue-50 p-4 dark:bg-blue-900/20">
			<p class="text-sm font-medium text-blue-800 dark:text-blue-200">
				ℹ️ Projects will be migrated directly to bilingual format (title_id, title_en, etc.)
			</p>
		</div>

		<button
			onclick={runMigration}
			disabled={migrating}
			class="rounded-lg bg-blue-600 px-6 py-2 text-white hover:bg-blue-700 disabled:opacity-50"
		>
			{migrating ? 'Migrating...' : 'Start Migration'}
		</button>

		{#if results.length > 0}
			<div class="mt-6">
				<h3 class="mb-3 text-lg font-semibold">Migration Results:</h3>
				<div class="space-y-2">
					{#each results as result (result.collection)}
						<div
							class="flex items-center justify-between rounded-lg border p-3 {result.status ===
							'success'
								? 'border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950'
								: 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950'}"
						>
							<span class="font-medium capitalize">{result.collection}</span>
							<span
								class="text-sm {result.status === 'success' ? 'text-green-600' : 'text-red-600'}"
							>
								{result.status === 'success' ? '✅ Success' : '❌ ' + result.message}
							</span>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</div>
</div>
