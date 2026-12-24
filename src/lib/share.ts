// Sending something to other people, with the apps they already have. These are plain links:
// nothing of those apps runs in Nava, and they hear nothing until somebody presses one.

/** A phone's own share menu has every app that is on it, Messenger too. */
export const hasShareMenu = () => 'share' in navigator && matchMedia('(pointer: coarse)').matches;

/** Closing the menu again is not a problem worth telling. */
export const openShareMenu = (what: ShareData) => navigator.share(what).catch(() => undefined);

const query = (parts: Record<string, string>) =>
  Object.entries(parts)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');

/** `text` says what `link` is. */
export const shareLinks = (title: string, text: string, link: string): [app: string, href: string][] => [
  ['WhatsApp', `https://wa.me/?${query({ text: `${text}\n${link}` })}`],
  ['Telegram', `https://t.me/share/url?${query({ url: link, text })}`],
  ['Email', `mailto:?${query({ subject: title, body: `${text}\n${link}` })}`],
];
