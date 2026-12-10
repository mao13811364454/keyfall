const paths = {
  ledger: 'M4 20h16 M6 16v-5 M12 16V4 M18 16V8',
  sound: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
  muted: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6 M22 9l-6 6',
  moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  sun: 'M12 7a5 5 0 1 0 .01 0Z M12 1v2 M12 21v2 M1 12h2 M21 12h2 M4 4l2 2 M18 18l2 2 M20 4l-2 2 M6 18l-2 2',
  close: 'M6 6l12 12 M18 6L6 18',
  download: 'M12 4v11 M7 10l5 5 5-5 M5 20h14',
  keyboard: 'M2 5h20v14H2z M5 9h1m2 0h1m2 0h1m2 0h1m2 0h1 M5 12h1m2 0h1m2 0h1m2 0h1m2 0h1 M7 15h10',
  blind: 'M2 3l20 18 M3 11q8-12 18 1l-3 3 M3 12q6 8 13 5',
  hand: 'M6 14l-2-2.5a1.5 1.5 0 0 1 2.4-1.8L8 12 M8 12V5.5a1.5 1.5 0 0 1 3 0V11 M11 11V4.5a1.5 1.5 0 0 1 3 0V11 M14 11V6a1.5 1.5 0 0 1 3 0V12 M17 12V8.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-2a6 6 0 0 1-6-6',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M9.5 9.2a2.6 2.6 0 0 1 5 .8c0 1.8-2.5 2.2-2.5 3.6 M12 17.2h.01',
};
export type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
