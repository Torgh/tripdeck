/** Line icons drawn in the text colour, in place of emoji on the board's buttons and warnings. */
const PATHS = {
  plus: "M12 5v14M5 12h14",
  more: "",
  edit: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9V16h7v-2.1A6 6 0 0012 3z",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  warn: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  info: "M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12l5 5L20 7",
  back: "M15 18l-6-6 6-6",
  lock: "M7 11V8a5 5 0 0110 0v3M6 11h12v9H6z",
  map: "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14",
  import: "M12 3v12M7 10l5 5 5-5M5 21h14",
  /** Out of the app: an arrow up from a tray, unlike Import's arrow down onto a line. */
  export: "M12 15V3M7 8l5-5 5 5M4 14v5a2 2 0 002 2h12a2 2 0 002-2v-5",
  wallet: "M3 7h15a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7zM3 7l12-4v4M16 13.5h.01",
  passport: "M6 3h12v18H6zM12 13a3 3 0 100-6 3 3 0 000 6zM9 17h6",
  bell: "M6 16v-5a6 6 0 1112 0v5l2 2H4l2-2zM10 21h4",
  navigate: "M3 11l18-8-8 18-2-8-8-2z",
  pin: "M12 21s-7-6.2-7-12a7 7 0 0114 0c0 5.8-7 12-7 12zM12 11.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  ticket: "M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4V7zM14 7v10",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  open: "M5 12h14M13 6l6 6-6 6",
  chevron: "M6 9l6 6 6-6",
  up: "M6 15l6-6 6 6",
  chat: "M4 5h16v11H9l-5 4V5zM8 9h8M8 12h5",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  theme: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 3v18M12 8h6.5M12 12.5h9M12 17h7",
  sun: "M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8",
  moon: "M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z",
  call: "M6.5 3H9l1.8 4.6-2.3 1.7a13 13 0 006.2 6.2l1.7-2.3L21 15v2.5a3 3 0 01-3.3 3A16.5 16.5 0 013.5 6.3 3 3 0 016.5 3z",
  phone: "M7 2.5h10v19H7zM11 18.5h2",
  bag: "M5 8h14v12H5zM9 8V6a3 3 0 016 0v2",
  book: "M12 6v14M12 6C10 4.5 7 4 3 4v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2z",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  gear: "M12 15.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1",
  spark: "M12 3l2 6.5L20.5 12 14 14.5 12 21l-2-6.5L3.5 12 10 9.5z",
  bolt: "M13 2.5L5 13.5h6l-1 8 8-11h-6z",
  link: "M10 14a4 4 0 005.7 0l3.6-3.6a4 4 0 00-5.7-5.7L12 6.3M14 10a4 4 0 00-5.7 0l-3.6 3.6a4 4 0 005.7 5.7l1.6-1.6",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5h.01",
  calendar: "M4 6h16v14H4zM4 10.5h16M8 3.5v4M16 3.5v4",
  people: "M9 11.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 5a3.5 3.5 0 010 6.5M18 14.5a6.5 6.5 0 013.5 5.5",
  screen: "M3 4.5h18v12H3zM8.5 20.5h7M12 16.5v4",
  cloud: "M7 18a5 5 0 01-.9-9.9A6 6 0 0117.7 9 4.5 4.5 0 0117 18H7z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {name === "more" ? (
        <>
          <circle cx="5" cy="12" r="1.3" />
          <circle cx="12" cy="12" r="1.3" />
          <circle cx="19" cy="12" r="1.3" />
        </>
      ) : (
        <path d={PATHS[name]} />
      )}
    </svg>
  );
}
