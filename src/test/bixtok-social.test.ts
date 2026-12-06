import { describe, expect, it } from 'vitest';
import { captionParts, hasTag, threadComments, trendingTags, type Cmt } from '@/lib/bixtok-social';

const c = (id: string, at: string, parent: string | null = null, pinned = false): Cmt => ({ id, user_id: 'u', author_name: 'm', body: id, created_at: at, parent_id: parent, pinned });

describe('BIXTOK comment threads', () => {
  it('shows the pinned comment first, then newest, with replies under their comment oldest first', () => {
    const out = threadComments([c('new', '2026-12-03'), c('old', '2026-12-01', null, true), c('r2', '2026-12-05', 'old'), c('r1', '2026-12-04', 'old')]);
    expect(out.map(t => t.id)).toEqual(['old', 'new']);
    expect(out[0]!.replies.map(r => r.id)).toEqual(['r1', 'r2']);
  });
  it('drops a reply whose comment is gone', () => {
    expect(threadComments([c('r', '2026-12-01', 'missing')])).toEqual([]);
  });
});

describe('BIXTOK hashtags', () => {
  it('opens a hashtag page only on an exact tag match', () => {
    expect(hasTag('Join #BIXLINK now', '#bixlink')).toBe(true);
    expect(hasTag('Join #bixlink now', '#bix')).toBe(false);
  });
  it('ranks hashtags by number of videos, counting a tag once per video', () => {
    const out = trendingTags([{ caption: '#a #a #b', likes: 1 }, { caption: '#b', likes: 0 }, { caption: '#c', likes: 99 }]);
    expect(out).toEqual([{ tag: '#b', count: 2 }, { tag: '#c', count: 1 }, { tag: '#a', count: 1 }]);
  });
  it('splits a caption into text and tappable hashtags', () => {
    expect(captionParts('Hi #Fox go')).toEqual([{ text: 'Hi ' }, { text: '#Fox', tag: '#fox' }, { text: ' go' }]);
  });
});
