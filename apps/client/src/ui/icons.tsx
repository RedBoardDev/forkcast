import type { ReactNode } from "react";
import Svg, { Circle, Path, Rect } from "react-native-svg";

export type IconName =
  | "pin"
  | "store"
  | "screen"
  | "phone"
  | "palette"
  | "people"
  | "settings"
  | "inbox"
  | "calendar"
  | "leaf"
  | "clock"
  | "flame"
  | "timer"
  | "minus"
  | "plus"
  | "book"
  | "heart"
  | "heartFilled"
  | "bookmark"
  | "bookmarkFilled"
  | "star"
  | "starFilled"
  | "sparkles"
  | "search"
  | "sliders"
  | "arrowUpDown"
  | "play"
  | "pause"
  | "cart"
  | "check"
  | "x"
  | "chevronLeft"
  | "chevronRight"
  | "chevronUp"
  | "chevronDown"
  | "clipboard"
  | "link"
  | "grid"
  | "externalLink"
  | "moreHorizontal"
  | "folder"
  | "trash"
  | "edit"
  | "share"
  | "rotateCcw"
  | "list"
  | "volume2"
  | "volumeX"
  | "chefHat"
  | "fileText"
  | "mic"
  | "stop"
  | "alertCircle"
  | "cloudOff"
  | "send"
  | "camera"
  | "image"
  | "video";

interface IconProps {
  readonly name: IconName;
  readonly size?: number;
  readonly color: string;
}

const paths: Record<IconName, (color: string) => ReactNode> = {
  pin: (c) => (
    <>
      <Path
        d="M20 10c0 5.7-8 12-8 12S4 15.7 4 10a8 8 0 1 1 16 0Z"
        fill="none"
        stroke={c}
        strokeWidth="2"
      />
      <Circle cx="12" cy="10" r="2.7" fill="none" stroke={c} strokeWidth="2" />
    </>
  ),
  store: (c) => (
    <Path
      d="M3 9 5 3h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM5 12v9h14v-9M9 21v-5h6v5M9 9l1-6m5 6-1-6"
      fill="none"
      stroke={c}
      strokeWidth="1.85"
      strokeLinejoin="round"
    />
  ),
  screen: (c) => (
    <>
      <Circle cx="12" cy="12" r="4" fill="none" stroke={c} strokeWidth="2" />
      <Path
        d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"
        fill="none"
        stroke={c}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  ),
  phone: (c) => (
    <>
      <Rect x="7" y="3" width="10" height="18" rx="2" stroke={c} strokeWidth="2" fill="none" />
      <Path d="M3 8v8m18-8v8" stroke={c} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  palette: (c) => (
    <>
      <Circle cx="12" cy="12" r="9" stroke={c} strokeWidth="2" fill="none" />
      <Path d="M12 3a9 9 0 0 1 0 18Z" fill={c} />
    </>
  ),
  people: (c) => (
    <>
      <Circle cx="9" cy="8" r="3.5" stroke={c} strokeWidth="2" fill="none" />
      <Path
        d="M2.5 20v-1a6.5 5 0 0 1 13 0v1M16 5a3.5 3.5 0 0 1 0 6.5m2 3a5 5 0 0 1 3.5 5"
        fill="none"
        stroke={c}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  ),
  settings: (c) => (
    <>
      <Path
        d="M10 3h4l.6 2.4 1.8 1 2.4-.7 2 3.5-1.8 1.7v2.2l1.8 1.7-2 3.5-2.4-.7-1.8 1-.6 2.4h-4l-.6-2.4-1.8-1-2.4.7-2-3.5L5 13.1v-2.2L3.2 9.2l2-3.5 2.4.7 1.8-1Z"
        stroke={c}
        strokeWidth="1.7"
        strokeLinejoin="round"
        fill="none"
      />
      <Circle cx="12" cy="12" r="3" stroke={c} strokeWidth="1.7" fill="none" />
    </>
  ),
  inbox: (c) => (
    <Path
      d="M3 13 6 5h12l3 8v6H3v-6h5l1.5 2h5l1.5-2h5"
      stroke={c}
      strokeWidth="1.8"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  calendar: (c) => (
    <Path
      d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4m-8 7h1m3 0h1"
      fill="none"
      stroke={c}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  leaf: (c) => (
    <Path
      d="M4 20 15 9M6 17C2 5 15 7 20 3c1 10-2 19-14 14Z"
      stroke={c}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  clock: (c) => (
    <>
      <Circle cx="12" cy="12" r="8.5" stroke={c} strokeWidth="2" fill="none" />
      <Path d="M12 7.5V12l3 2" stroke={c} strokeWidth="2" strokeLinecap="round" fill="none" />
    </>
  ),
  flame: (c) => (
    <Path
      d="M12 3c.5 3-2.5 4.5-2.5 8a2.5 2.5 0 0 0 5 0c0-1 .5-2 1-2.5C17 10 18 12 18 14a6 6 0 0 1-12 0c0-4.5 4-6.5 6-11Z"
      fill={c}
    />
  ),
  timer: (c) => (
    <>
      <Circle cx="12" cy="13" r="7.5" stroke={c} strokeWidth="2" fill="none" />
      <Path d="M12 9v4M9.5 2.5h5" stroke={c} strokeWidth="2" strokeLinecap="round" fill="none" />
    </>
  ),
  minus: (c) => <Path d="M6 12h12" stroke={c} strokeWidth="2.5" strokeLinecap="round" />,
  plus: (c) => <Path d="M12 6v12M6 12h12" stroke={c} strokeWidth="2.5" strokeLinecap="round" />,
  book: (c) => (
    <Path
      d="M12 6Q8 3 2.5 4.5v14Q8 17 12 20q4-3 9.5-1.5v-14Q16 3 12 6Zm0 0v14"
      stroke={c}
      strokeWidth="2"
      fill="none"
      strokeLinejoin="round"
    />
  ),
  heart: (c) => (
    <Path
      d="M12 20.3s-7-4.4-8.8-8.3C1.9 9 3.6 5.5 7 5.5c1.9 0 3.3 1.1 5 2.8 1.7-1.7 3.1-2.8 5-2.8 3.4 0 5.1 3.5 3.8 6.5-1.8 3.9-8.8 8.3-8.8 8.3Z"
      stroke={c}
      strokeWidth="2"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  heartFilled: (c) => (
    <Path
      d="M12 20.5s-7.2-4.5-9-8.5C1.7 8.9 3.5 5.3 7 5.3c2 0 3.4 1.1 5 2.8 1.6-1.7 3-2.8 5-2.8 3.5 0 5.3 3.6 4 6.7-1.8 4-9 8.5-9 8.5Z"
      fill={c}
    />
  ),
  bookmark: (c) => (
    <Path
      d="M6.5 4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5V21l-5.5-3.8L6.5 21V4.5Z"
      stroke={c}
      strokeWidth="2"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  bookmarkFilled: (c) => (
    <Path d="M6.5 4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5V21l-5.5-3.8L6.5 21V4.5Z" fill={c} />
  ),
  star: (c) => (
    <Path
      d="m12 3.5 2.6 5.3 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8L12 3.5Z"
      stroke={c}
      strokeWidth="1.9"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  starFilled: (c) => (
    <Path
      d="m12 3.5 2.6 5.3 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8L12 3.5Z"
      fill={c}
    />
  ),
  sparkles: (c) => (
    <Path
      d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3ZM18.5 16l.8 2.2L21.5 19l-2.2.8-.8 2.2-.8-2.2L15.5 19l2.2-.8.8-2.2Z"
      fill={c}
    />
  ),
  search: (c) => (
    <>
      <Circle cx="10.5" cy="10.5" r="6.5" stroke={c} strokeWidth="2" fill="none" />
      <Path d="m15.5 15.5 4.5 4.5" stroke={c} strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  sliders: (c) => (
    <>
      <Path d="M4 7h16M4 12h16M4 17h16" stroke={c} strokeWidth="2" strokeLinecap="round" />
      <Circle cx="9" cy="7" r="2.2" fill={c} />
      <Circle cx="15" cy="12" r="2.2" fill={c} />
      <Circle cx="10" cy="17" r="2.2" fill={c} />
    </>
  ),
  arrowUpDown: (c) => (
    <Path
      d="M8 5v14M5 8l3-3 3 3M16 19V5M13 16l3 3 3-3"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  play: (c) => <Path d="M7.5 5.5 18.5 12l-11 6.5V5.5Z" fill={c} />,
  pause: (c) => (
    <>
      <Rect x="6.5" y="5" width="4" height="14" rx="1.5" fill={c} />
      <Rect x="13.5" y="5" width="4" height="14" rx="1.5" fill={c} />
    </>
  ),
  cart: (c) => (
    <>
      <Path
        d="M3.5 5h2.3l2 9.5h9.8l2-6.5H7.2"
        stroke={c}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Circle cx="9.5" cy="18.5" r="1.5" fill={c} />
      <Circle cx="16.5" cy="18.5" r="1.5" fill={c} />
    </>
  ),
  check: (c) => (
    <Path
      d="m5.5 12.5 4.2 4.2 8.8-9.2"
      stroke={c}
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  x: (c) => (
    <Path d="m6.5 6.5 11 11M17.5 6.5l-11 11" stroke={c} strokeWidth="2.3" strokeLinecap="round" />
  ),
  chevronLeft: (c) => (
    <Path
      d="m14.5 6.5-5.5 5.5 5.5 5.5"
      stroke={c}
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  chevronRight: (c) => (
    <Path
      d="m9.5 6.5 5.5 5.5-5.5 5.5"
      stroke={c}
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  chevronUp: (c) => (
    <Path
      d="m6.5 14.5 5.5-5.5 5.5 5.5"
      stroke={c}
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  chevronDown: (c) => (
    <Path
      d="m6.5 9.5 5.5 5.5 5.5-5.5"
      stroke={c}
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  clipboard: (c) => (
    <>
      <Rect x="8" y="3" width="8" height="4" rx="1.2" stroke={c} strokeWidth="2" fill="none" />
      <Path
        d="M8 5H6.5A1.5 1.5 0 0 0 5 6.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V6.5A1.5 1.5 0 0 0 17.5 5H16"
        stroke={c}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  ),
  link: (c) => (
    <Path
      d="M10 14l4-4M8 10l-3.5 3.5a4.25 4.25 0 0 0 6 6L14 16m2-2 3.5-3.5a4.25 4.25 0 0 0-6-6L10 8"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      fill="none"
    />
  ),
  grid: (c) => (
    <>
      <Rect x="3.5" y="3.5" width="7" height="7" rx="1.8" fill={c} />
      <Rect x="13.5" y="3.5" width="7" height="7" rx="1.8" fill={c} />
      <Rect x="3.5" y="13.5" width="7" height="7" rx="1.8" fill={c} />
      <Rect x="13.5" y="13.5" width="7" height="7" rx="1.8" fill={c} />
    </>
  ),
  externalLink: (c) => (
    <Path
      d="M14 5h5v5M19 5l-8 8M17 13.5V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8.5A1.5 1.5 0 0 1 6 7h4.5"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  moreHorizontal: (c) => (
    <>
      <Circle cx="6" cy="12" r="1.8" fill={c} />
      <Circle cx="12" cy="12" r="1.8" fill={c} />
      <Circle cx="18" cy="12" r="1.8" fill={c} />
    </>
  ),
  folder: (c) => (
    <Path
      d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.3l1.7 2h8A1.5 1.5 0 0 1 20.5 9v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5V7Z"
      stroke={c}
      strokeWidth="2"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  trash: (c) => (
    <Path
      d="M4.5 7h15M9.5 4h5M7 7l1 12.5A1.5 1.5 0 0 0 9.5 21h5a1.5 1.5 0 0 0 1.5-1.5L17 7M10 11v6M14 11v6"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  edit: (c) => (
    <Path
      d="m15 5 1.6-1.6a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L8 20l-5 1 1-5L15 5Zm-1 1 4 4"
      stroke={c}
      strokeWidth="2"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  share: (c) => (
    <Path
      d="M12 4v11M8.5 7.5 12 4l3.5 3.5M5.5 13v5.5A1.5 1.5 0 0 0 7 20h10a1.5 1.5 0 0 0 1.5-1.5V13"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  rotateCcw: (c) => (
    <Path
      d="M5 8.5A7.5 7.5 0 1 1 6.5 17M5 4.5v4h4"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  list: (c) => (
    <Path
      d="M8.5 7h11M8.5 12h11M8.5 17h11M4.5 7h.5M4.5 12h.5M4.5 17h.5"
      stroke={c}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  ),
  volume2: (c) => (
    <Path
      d="M5 9.5h3.5L13 5.5v13l-4.5-4H5v-5ZM16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  volumeX: (c) => (
    <Path
      d="M5 9.5h3.5L13 5.5v13l-4.5-4H5v-5ZM16 9.5l4.5 5M20.5 9.5 16 14.5"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  chefHat: (c) => (
    <Path
      d="M7 18h10v-3.5a4 4 0 0 0 1.5-7.4 4.5 4.5 0 0 0-8.5-1.6A4 4 0 0 0 5.5 14.5V18H7Zm0 0v2h10v-2"
      stroke={c}
      strokeWidth="2"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  fileText: (c) => (
    <Path
      d="M7 3.5h7.5L18.5 7.5V19A1.5 1.5 0 0 1 17 20.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5ZM9 11h6M9 15h4.5"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  mic: (c) => (
    <>
      <Rect x="9" y="3.5" width="6" height="10.5" rx="3" stroke={c} strokeWidth="2" fill="none" />
      <Path
        d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3.5M9 20.5h6"
        stroke={c}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  ),
  stop: (c) => <Rect x="6.5" y="6.5" width="11" height="11" rx="2" fill={c} />,
  alertCircle: (c) => (
    <>
      <Circle cx="12" cy="12" r="8.5" stroke={c} strokeWidth="2" fill="none" />
      <Path d="M12 8v4.5M12 16h.01" stroke={c} strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  cloudOff: (c) => (
    <Path
      d="M8.5 18h8.5a3.5 3.5 0 0 0 .8-6.9A5 5 0 0 0 9.6 7.4M4 4l16 16M6.6 10.6A4 4 0 0 0 7 18h1.5"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  send: (c) => (
    <Path
      d="M20.5 3.5 10 14M20.5 3.5l-6 17-3.5-7-7-3.5 16.5-6.5Z"
      stroke={c}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  camera: (c) => (
    <>
      <Path
        d="M4 8.5A2 2 0 0 1 6 6.5h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z"
        stroke={c}
        strokeWidth="2"
        strokeLinejoin="round"
        fill="none"
      />
      <Circle cx="12" cy="13" r="3.2" stroke={c} strokeWidth="2" fill="none" />
    </>
  ),
  image: (c) => (
    <>
      <Rect
        x="3.5"
        y="4.5"
        width="17"
        height="15"
        rx="2.5"
        stroke={c}
        strokeWidth="2"
        fill="none"
      />
      <Circle cx="9" cy="10" r="1.5" fill={c} />
      <Path
        d="m5 17.5 4.8-4.8a1 1 0 0 1 1.4 0l2.3 2.3 2-2a1 1 0 0 1 1.4 0L19.5 16"
        stroke={c}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  ),
  video: (c) => (
    <>
      <Rect x="3" y="6" width="13" height="12" rx="2.5" stroke={c} strokeWidth="2" fill="none" />
      <Path
        d="m16 10 5-3v10l-5-3v-4Z"
        stroke={c}
        strokeWidth="2"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  ),
};

export const Icon = ({ name, size = 16, color }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    {paths[name](color)}
  </Svg>
);
