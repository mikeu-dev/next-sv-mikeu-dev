/**
 * Filtering for visitor notes on the Jejak page.
 *
 * - Sensitive words (Indonesian and English profanity and slurs) are masked
 *   in place, keeping the first letter: "anjing" → "a*****".
 * - Links and contact handles are rejected outright (spam).
 *
 * Matching works on a normalised form of each word: lower case, leetspeak
 * mapped back to letters (4→a, 1→i, 0→o, 3→e, 5→s, 7→t, @→a, $→s) and runs of
 * the same letter collapsed ("anjiiing" → "anjing"), so common obfuscation
 * still matches.
 */

type Mode = 'exact' | 'prefix' | 'contains';

/**
 * Word list. Short words match exactly (so "asu" does not hit "asuransi",
 * "tai" not "pantai"); longer ones also match inside words or as a prefix
 * ("ngentotin", "bangsatnya").
 */
const WORDS: [string, Mode][] = [
	// Indonesian
	['anjing', 'prefix'],
	['anjeng', 'prefix'],
	['anjrit', 'prefix'],
	['bangsat', 'contains'],
	['bajingan', 'contains'],
	['brengsek', 'contains'],
	['keparat', 'contains'],
	['kampret', 'contains'],
	['bedebah', 'contains'],
	['goblok', 'contains'],
	['goblog', 'contains'],
	['tolol', 'contains'],
	['idiot', 'contains'],
	['bego', 'exact'],
	['dungu', 'exact'],
	['babi', 'exact'],
	['monyet', 'exact'],
	['asu', 'exact'],
	['tai', 'exact'],
	['taik', 'exact'],
	['kontol', 'contains'],
	['memek', 'contains'],
	['ngentot', 'contains'],
	['ngewe', 'contains'],
	['entot', 'contains'],
	['jancok', 'contains'],
	['jancuk', 'contains'],
	['cok', 'exact'],
	['peler', 'contains'],
	['pepek', 'contains'],
	['jembut', 'contains'],
	['coli', 'exact'],
	['colmek', 'contains'],
	['lonte', 'contains'],
	['pelacur', 'contains'],
	['sundal', 'contains'],
	['perek', 'exact'],
	['bencong', 'contains'],
	['banci', 'exact'],
	['bispak', 'contains'],
	// English
	['fuck', 'contains'],
	['shit', 'contains'],
	['bitch', 'contains'],
	['asshole', 'contains'],
	['bastard', 'contains'],
	['cunt', 'contains'],
	['dick', 'exact'],
	['pussy', 'contains'],
	['whore', 'contains'],
	['slut', 'contains'],
	['nigger', 'contains'],
	['nigga', 'contains'],
	['faggot', 'contains'],
	['fag', 'exact'],
	['retard', 'contains'],
	['motherfucker', 'contains'],
	['wtf', 'exact'],
	['stfu', 'exact']
];

const LEET: Record<string, string> = {
	'4': 'a',
	'@': 'a',
	'1': 'i',
	'!': 'i',
	'0': 'o',
	'3': 'e',
	'5': 's',
	$: 's',
	'7': 't'
};

/** Lower case, leetspeak to letters, repeated letters collapsed. */
export function normalizeWord(word: string): string {
	return word
		.toLowerCase()
		.replace(/[4@1!03$57]/g, (c) => LEET[c] ?? c)
		.replace(/[^a-z]/g, '')
		.replace(/(.)\1+/g, '$1');
}

const LIST = WORDS.map(([w, mode]) => ({ w: normalizeWord(w), mode }));

function isSensitive(word: string): boolean {
	const n = normalizeWord(word);
	if (n.length < 2) return false;
	return LIST.some(({ w, mode }) =>
		mode === 'exact' ? n === w : mode === 'prefix' ? n.startsWith(w) : n.includes(w)
	);
}

/** Words: letters plus the characters leetspeak uses inside them. */
const WORD_RE = /[\p{L}\p{N}@$!]+/gu;

/** Mask sensitive words, keeping the first letter. */
export function censor(text: string): { text: string; count: number } {
	let count = 0;
	const out = text.replace(WORD_RE, (word) => {
		if (!isSensitive(word)) return word;
		count++;
		const chars = Array.from(word);
		return chars[0] + '*'.repeat(chars.length - 1);
	});
	return { text: out, count };
}

/** URLs, bare domains, e-mail addresses and @handles: not allowed in notes. */
const LINK_RE =
	/(https?:\/\/|www\.)|\b[a-z0-9-]+\.(com|net|org|id|co|io|xyz|me|info|biz|site|online|link|ly|gg|app|dev)\b|[\w.+-]+@[\w-]+\.\w+|(^|\s)@\w{3,}/i;

export function containsLink(text: string): boolean {
	return LINK_RE.test(text);
}
