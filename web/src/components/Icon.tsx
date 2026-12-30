/**
 * The app's small local icon set (FRONTEND.md §2.3): 24 px grid, 1.8 px stroke, drawn in the current text
 * colour. Icons are decoration next to a text label; icon-only buttons put the label in `aria-label`.
 */
const PATHS = {
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeOff:
    'M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  globe:
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z',
  close: 'M6 6l12 12M18 6 6 18',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5v-5m0-3h.01',
  check: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-4-9 3 3 5-6',
  alert: 'M12 3 2 20h20L12 3Zm0 7v4m0 3h.01',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10',
  back: 'M15 5l-7 7 7 7',
  shield: 'M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z',
  pen: 'M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Zm0 16a2 2 0 0 1 2-2h13',
  /** A book with lines of writing: the Diary tab. */
  diary: 'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 0v18M11.5 8H16M11.5 12H16M11.5 16h2.5',
  /** Three people side by side: the Community tab. */
  community:
    'M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5 8.5v-.5a5 5 0 0 1 10 0v.5M4.8 11.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm-3.3 6a3.4 3.4 0 0 1 4-3.3M19.2 11.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm3.3 6a3.4 3.4 0 0 0-4-3.3',
  image: 'M4 5h16v14H4V5Zm0 10 4-4 4 4 3-3 5 5M15 9h.01',
  history: 'M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2',
  review: 'M9 4h6v3H9V4Zm-3 1H5v16h14V5h-1M8 13l3 3 5-6',
  forward: 'M9 5l7 7-7 7',
  /** Prayer beads with a tassel: recitation, whatever is recited (D40). */
  count:
    'M16.5 9a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M14.7 13.2a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M10 15a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6.3 13.2a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M4.5 9a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M6.3 4.8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M10.5 3a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M14.7 4.8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M12 17v2m-2 2.5 2-2.5 2 2.5',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2Zm4 4h4',
  users:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6.5M21 20a6 6 0 0 0-3.5-5.5',
  inbox: 'M3 13h5l1 3h6l1-3h5M5 5h14l2 8v6H3v-6l2-8Z',
  download: 'M12 4v11m-5-5 5 5 5-5M5 20h14',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm-7 9a7 7 0 0 0 14 0M12 19v3',
  play: 'M7 4.5v15l12-7.5-12-7.5Z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6V6Z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  pin: 'M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6Zm3 11v6',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = '1.25em' }: { name: IconName; size?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
