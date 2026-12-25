<script lang="ts">
	import WorkSection from '#lib/components/guest/sections/work/work.svelte';
	import type { Project } from '#lib/types.js';
	const mk = (slug: string, t: string, d: string, tags: string[], img: string): Project => ({
		id: slug,
		slug,
		title_id: t,
		title_en: t,
		description_id: d,
		description_en: d,
		tags: tags.map((name, i) => ({ id: String(i), name })) as unknown as Project['tags'],
		pinned: true,
		createdAt: new Date('2025-12-01'),
		thumbnailUrl: `/images/projects/${img}/thumbnail.webp`
	});
	const projects = [
		mk('geo-draw', 'Geovara', 'Platform rekayasa data geospasial dan editor peta stateless berperforma tinggi. Menggabungkan kanvas gambar vektor, editor kode Monaco, validasi RFC 7946, analisis spasial Turf.js, dan globe 3D CesiumJS. Data tetap di browser dan dapat dibagikan lewat URL.', ['Next.js', 'React', 'Tailwind CSS', 'OpenLayers', 'Shadcn UI', 'CesiumJS'], 'lahan-cerdas'),
		mk('satu-peta', 'Satu Peta — Sistem Geospasial Kabupaten Purwakarta', 'Platform geospasial resmi Diskominfo Kabupaten Purwakarta yang mengintegrasikan berbagai data spasial untuk mendukung pembangunan daerah dan layanan publik, dilengkapi filter spasial dan dasbor pengelolaan data.', ['Laravel', 'Bootstrap', 'OpenLayers', 'MySQL', 'Vite', 'Node.js'], 'jejak-meong'),
		mk('upi', 'Unit Pengelolaan Irigasi D.I. Jatiluhur', 'Sebuah sistem informasi berbasis web untuk Unit Pengelolaan Irigasi Jatiluhur. Platform ini menyediakan data irigasi penting, sistem pemetaan interaktif untuk memantau saluran, dan fitur pengaduan publik.', ['Laravel', 'Bootstrap', 'Leaflet'], 'jejak-meong'),
		mk('portal', 'Portal Purwakarta', 'Portal informasi publik Kabupaten Purwakarta yang menyatukan berita, artikel, pengumuman, PPID, infografis, data BPS, profil daerah, dan peta GIS dalam dua bahasa.', ['SvelteKit', 'TypeScript', 'Tailwind CSS', 'OpenLayers'], 'portal-purwakarta'),
		mk('sentimen', 'Analisis Sentimen dan Ketidaksesuaian Rating Ulasan Google Play', 'Penelitian skripsi yang membandingkan Multinomial Naive Bayes, Linear SVM, dan Logistic Regression untuk menebak sentimen ulasan Google Play, lalu menyaring ulasan yang rating bintangnya tidak sesuai dengan isinya.', ['Python', 'scikit-learn', 'Jupyter'], 'analisis-sentimen-google-play'),
		mk('mata-plat', 'Mata Plat: Pemantauan Parkir Berbasis AI', 'Platform pemantauan parkir regional yang membaca plat nomor kendaraan dari CCTV. Engine AI di lapangan mendeteksi kendaraan dan plat, lalu dashboard mengelola sesi parkir, tarif, member, dan laporan pendapatan.', ['SvelteKit', 'TypeScript', 'PostgreSQL', 'Redis', 'Leaflet', 'Python'], 'mata-plat')
	];
</script>

<div style="height: 100vh">hero</div>
<div id="work" class="scroll-mt-24"><WorkSection {projects} /></div>
<div id="after" style="height: 250vh">after</div>
