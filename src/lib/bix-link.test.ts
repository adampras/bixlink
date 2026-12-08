import { describe, expect, it } from 'vitest';
import { firstUrl, hostOf, previewable, splitLinks, youtubeId } from './bix-link';

describe('chat links', () => {
  it('finds the link inside a message and keeps the surrounding text', () => {
    expect(splitLinks('Tonton https://youtu.be/iQsbxUAaCPg?si=Wmdh0XzxPusUiu1j, ya')).toEqual([
      { text: 'Tonton ' }, { text: 'https://youtu.be/iQsbxUAaCPg?si=Wmdh0XzxPusUiu1j', href: 'https://youtu.be/iQsbxUAaCPg?si=Wmdh0XzxPusUiu1j' }, { text: ', ya' }]);
    expect(firstUrl('cek www.bixlink.com.')).toBe('https://www.bixlink.com');
    expect(firstUrl('tanpa tautan')).toBe('');
    expect(hostOf('https://www.bixlink.com/ecosystem')).toBe('bixlink.com');
  });
  it('recognises YouTube videos', () => {
    expect(youtubeId('https://youtu.be/iQsbxUAaCPg?si=Wmdh0XzxPusUiu1j')).toBe('iQsbxUAaCPg');
    expect(youtubeId('https://www.youtube.com/watch?v=iQsbxUAaCPg&t=3')).toBe('iQsbxUAaCPg');
    expect(youtubeId('https://youtube.com/shorts/iQsbxUAaCPg')).toBe('iQsbxUAaCPg');
    expect(youtubeId('https://bixlink.com/watch?v=iQsbxUAaCPg')).toBe('');
  });
  it('only lets public https pages be fetched for a preview', () => {
    expect(previewable('https://bixlink.com/ecosystem')).toBe(true);
    for (const bad of ['http://bixlink.com', 'https://127.0.0.1/x', 'https://localhost/x', 'https://router.local/x', 'https://bixlink.com:8443/x', 'https://user:pw@bixlink.com', 'https://[::1]/x', 'ftp://bixlink.com'])
      expect(previewable(bad)).toBe(false);
  });
});
