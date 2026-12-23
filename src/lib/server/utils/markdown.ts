import { createHighlighter, type Highlighter } from 'shiki';
import { marked } from 'marked';

let highlighter: Highlighter;

/**
 * Tags that must never come through a post as real elements: they would add a
 * second <main>, nav or form to the page, or load or run something. A post that
 * writes them (e.g. "use the <main> tag") shows them as text instead.
 */
const BLOCKED_TAGS =
	/<\/?\s*(html|head|body|main|header|footer|nav|aside|script|style|link|meta|base|form|input|button|select|textarea|object|embed)\b/i;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPES[c]);

export interface BlogHeading {
	depth: number;
	text: string;
	id: string;
}

/**
 * Mengonversi markdown ke HTML dengan syntax highlighting menggunakan Shiki.
 * Juga mengekstrak heading untuk Table of Contents.
 */
export async function renderMarkdown(content: string) {
	if (!highlighter) {
		highlighter = await createHighlighter({
			themes: ['github-dark', 'github-light'],
			langs: [
				'javascript',
				'typescript',
				'jsx',
				'tsx',
				'svelte',
				'html',
				'css',
				'bash',
				'json',
				'markdown',
				'yaml',
				'sql'
			]
		});
	}

	const headings: BlogHeading[] = [];
	const renderer = new marked.Renderer();

	// Custom renderer untuk heading guna menghasilkan ID dan koleksi headings
	renderer.heading = ({ text, depth, raw }) => {
		const id = raw
			.toLowerCase()
			.replace(/[^\w]+/g, '-')
			.replace(/^-+|-+$/g, '');

		if (depth > 1 && depth <= 3) {
			headings.push({ depth, text, id });
		}

		return `<h${depth} id="${id}">${text}</h${depth}>`;
	};

	// Raw HTML in a post: kept, except tags that would break the page structure
	renderer.html = ({ text }) => (BLOCKED_TAGS.test(text) ? escapeHtml(text) : text);

	// Custom renderer untuk code block menggunakan Shiki
	renderer.code = ({ text, lang }) => {
		const language = lang || 'text';
		return highlighter.codeToHtml(text, {
			lang: language,
			themes: {
				light: 'github-light',
				dark: 'github-dark'
			}
		});
	};

	const html = await marked.parse(content, { renderer, async: true });
	return { html, headings };
}
