<script lang="ts">
	import { untrack } from 'svelte';
	import type { PageData } from './$types';
	import { Button } from '#lib/components/ui/button/index.js';
	import { toast } from 'svelte-sonner';

	let { data }: { data: PageData } = $props();
	let items = $state(untrack(() => data.footprints));
	let busy = $state<string | null>(null);

	const fmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

	async function setHidden(id: string, hidden: boolean) {
		busy = id;
		const res = await fetch(`/api/admin/footprints/${id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ hidden })
		});
		busy = null;
		if (!res.ok) return toast.error('Gagal memperbarui jejak');
		items = items.map((f) => (f.id === id ? { ...f, hidden } : f));
		toast.success(hidden ? 'Jejak disembunyikan' : 'Jejak ditampilkan lagi');
	}

	async function remove(id: string) {
		if (!confirm('Hapus jejak ini secara permanen?')) return;
		busy = id;
		const res = await fetch(`/api/admin/footprints/${id}`, { method: 'DELETE' });
		busy = null;
		if (!res.ok) return toast.error('Gagal menghapus jejak');
		items = items.filter((f) => f.id !== id);
		toast.success('Jejak dihapus');
	}
</script>

<div class="space-y-6">
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h2 class="text-3xl font-bold tracking-tight">Jejak</h2>
			<p class="text-sm text-muted-foreground">
				Pesan pengunjung di peta Jejak. Kata sensitif sudah disamarkan otomatis saat disimpan;
				sembunyikan atau hapus pesan yang tetap tidak pantas.
			</p>
		</div>
		<span class="text-sm text-muted-foreground"
			>{items.length} jejak · {items.filter((f) => f.hidden).length} disembunyikan</span
		>
	</div>

	{#if items.length === 0}
		<p class="rounded-lg border p-8 text-center text-muted-foreground">Belum ada jejak.</p>
	{:else}
		<ul class="divide-y rounded-lg border">
			{#each items as f (f.id)}
				<li class="flex flex-wrap items-start gap-4 p-4 {f.hidden ? 'opacity-60' : ''}">
					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex flex-wrap items-center gap-2 text-sm">
							<span class="font-semibold">{f.name || 'Anonim'}</span>
							<span class="text-muted-foreground">{fmt.format(new Date(f.createdAt))}</span>
							<span class="font-mono text-xs text-muted-foreground"
								>{f.lat.toFixed(4)}, {f.lon.toFixed(4)}</span
							>
							{#if f.censored}
								<span class="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800"
									>{f.censored} kata disensor</span
								>
							{/if}
							{#if f.hidden}
								<span class="rounded bg-muted px-1.5 py-0.5 text-xs">Disembunyikan</span>
							{/if}
						</div>
						<p class="break-words">{f.message}</p>
					</div>
					<div class="flex gap-2">
						<Button
							variant="outline"
							size="sm"
							disabled={busy === f.id}
							onclick={() => setHidden(f.id, !f.hidden)}
							>{f.hidden ? 'Tampilkan' : 'Sembunyikan'}</Button
						>
						<Button
							variant="destructive"
							size="sm"
							disabled={busy === f.id}
							onclick={() => remove(f.id)}>Hapus</Button
						>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>
