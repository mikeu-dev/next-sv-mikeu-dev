import { describe, expect, it } from 'vitest';
import { censor, containsLink, normalizeWord } from './word-filter';

describe('normalizeWord', () => {
	it('undoes leetspeak and stretched letters', () => {
		expect(normalizeWord('4NJ1IIING')).toBe('anjing');
		expect(normalizeWord('b4ngs@t')).toBe('bangsat');
		expect(normalizeWord('Sh1t!')).toBe('shiti'); // trailing "!" reads as i
	});
});

describe('censor', () => {
	it('masks sensitive words, keeping the first letter', () => {
		expect(censor('dasar anjing kau')).toEqual({ text: 'dasar a***** kau', count: 1 });
		expect(censor('B4NGS4T!!').text).toBe('B********');
		expect(censor('ngentotin aja').text).toBe('n******** aja');
		expect(censor('what the fuck, man').text).toBe('what the f***, man');
	});

	it('leaves ordinary words alone, including ones that contain a short bad word', () => {
		for (const ok of [
			'Salam dari Purwakarta, semoga sukses!',
			'asuransi kesehatan di pantai',
			'Babinsa dan pemantai',
			'Situ Buleud cantik banget',
			'Mantap, kopinya enak'
		]) {
			expect(censor(ok)).toEqual({ text: ok, count: 0 });
		}
	});
});

describe('containsLink', () => {
	it('catches links, domains, e-mails and handles', () => {
		for (const spam of [
			'cek https://spam.example',
			'kunjungi www.judi.xyz',
			'promo di slot88.com sekarang',
			'email aku@example.com',
			'follow @akunpromo ya'
		]) {
			expect(containsLink(spam), spam).toBe(true);
		}
	});

	it('allows normal text with dots and at signs used as words', () => {
		expect(containsLink('Mampir ke Situ Buleud jam 5 sore. Mantap!')).toBe(false);
		expect(containsLink('ketemu @ alun-alun')).toBe(false);
	});
});
