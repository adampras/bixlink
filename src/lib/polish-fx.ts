/** Display-only helpers for the Owner 1 polish preview (greeting, pull-to-refresh, page list). No data or permission logic. */
export type DayPart = 'morning' | 'day' | 'evening' | 'night';

export function dayPart(hour: number): DayPart {
  if (hour >= 4 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 15) return 'day';
  if (hour >= 15 && hour < 19) return 'evening';
  return 'night';
}

const GREETING: Record<'id' | 'en', Record<DayPart, string>> = {
  id: { morning: 'Selamat pagi', day: 'Selamat siang', evening: 'Selamat sore', night: 'Selamat malam' },
  en: { morning: 'Good morning', day: 'Good afternoon', evening: 'Good evening', night: 'Good night' },
};
export const greeting = (hour: number, language: string) => GREETING[language === 'id' ? 'id' : 'en'][dayPart(hour)];

/** Pull distance needed before a release refreshes the page. */
export const PULL_TRIGGER = 84;
/** 0…1 progress of a pull, capped so the mark stops once a release would refresh. */
export function pullProgress(distance: number): number {
  if (!(distance > 0)) return 0;
  return Math.min(1, distance / PULL_TRIGGER);
}

/** Pages where pulling down refreshes. Maps, video feeds, chat and admin keep their own gestures. */
const PULL_PAGES = ['/', '/stake', '/wallet', '/profit', '/network', '/boost', '/pay', '/transfer', '/profile', '/settings'];
export const pullAllowed = (path: string) => PULL_PAGES.includes(path);

/** Pages that play the opening animation. Chat, admin, video feed and the mall keep their own entrances. */
export const entranceAllowed = (path: string) => !(path === '/call' || path.startsWith('/admin') || path === '/bixtok' || path === '/nft-marketplace');

/** Display name for greetings: the chosen username, else the part of the email before @. */
export function memberName(user: { email?: string | undefined; user_metadata?: Record<string, unknown> } | null | undefined): string {
  const raw = user?.user_metadata?.['username'];
  const name = typeof raw === 'string' && raw.trim() ? raw.trim() : (user?.email ?? '').split('@')[0] ?? '';
  return name ? `@${name.replace(/^@/, '')}` : 'Member';
}
