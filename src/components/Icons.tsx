/** Собственные линейные иконки uRuz — один стиль: линия 2px, скруглённые концы, сетка 24px. */
import type { ComponentChildren } from 'preact';

const PATHS = {
  archive: `<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>`,
  audio: `<path d="M9 18V5.5l11-2V16"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>`,
  bell: `<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>`,
  blocked: `<circle cx="12" cy="12" r="9"/><path d="m5.6 18.4 12.8-12.8"/>`,
  book: `<path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13v-4"/><path d="M9 8h6"/>`,
  building: `<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M10 21v-4h4v4"/><path d="M8.5 7.5h.01M12 7.5h.01M15.5 7.5h.01M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/>`,
  calendar: `<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01"/>`,
  camera: `<rect x="2.5" y="7" width="13" height="10" rx="2.5"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/><circle cx="6" cy="4" r="2"/><circle cx="12" cy="4" r="2"/>`,
  chart: `<path d="M4 20h16M7.5 16v-4M12 16V7M16.5 16v-7"/>`,
  chat: `<path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9.5L5 20.5V17a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>`,
  check: `<path d="m5 12.5 4.5 4.5L19 7"/>`,
  chevron: `<path d="m6 9 6 6 6-6"/>`,
  clapper: `<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M3.4 9 2.9 5.6 19.7 3l.5 3.4z"/><path d="m7.7 4.8 2.1 3.5M12.8 4l2.1 3.5"/>`,
  clip: `<path d="m21 11.5-8.6 8.6a5.7 5.7 0 0 1-8.1-8.1l8.6-8.6a3.8 3.8 0 0 1 5.4 5.4l-8.6 8.6a1.9 1.9 0 0 1-2.7-2.7l8-8"/>`,
  clipboard: `<rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2.5" width="6" height="3.5" rx="1"/><path d="M9 11h6M9 15h4"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`,
  close: `<path d="M6 6l12 12M18 6 6 18"/>`,
  date: `<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/><rect x="7" y="13.5" width="4" height="4" rx="1"/>`,
  doc: `<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>`,
  download: `<path d="M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>`,
  edit: `<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>`,
  external: `<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>`,
  eye: `<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>`,
  fire: `<path d="M12 22a7 7 0 0 0 7-7c0-4.2-3-6.8-4.2-10.5C12.6 6 11.6 8.2 11.8 10.3 10.6 9.6 9.9 8.4 9.7 7.1 7.3 9 5 11.7 5 15a7 7 0 0 0 7 7z"/>`,
  home: `<path d="M4 10.5 12 4l8 6.5V19a2 2 0 0 1-2 2h-3.5v-6h-5v6H6a2 2 0 0 1-2-2z"/>`,
  hourglass: `<path d="M7 3h10M7 21h10"/><path d="M8 3v2.5a4 4 0 0 0 1.6 3.2L12 10.5l2.4-1.8A4 4 0 0 0 16 5.5V3M8 21v-2.5a4 4 0 0 1 1.6-3.2l2.4-1.8 2.4 1.8a4 4 0 0 1 1.6 3.2V21"/>`,
  image: `<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="m21 15-5-5L5 20"/>`,
  key: `<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3M14 9l2 2"/>`,
  lock: `<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>`,
  mail: `<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>`,
  mic: `<circle cx="12" cy="6.5" r="4.5"/><path d="M7.6 5.5h8.8"/><rect x="8.5" y="11" width="7" height="4.5" rx="1.2"/><path d="M12 15.5V22"/>`,
  party: `<path d="M3 21 8 8l8 8z"/><path d="M14 4v.01M19 9v.01M17 3.5l-1 2.5M20.5 7l-2.5 1M12.5 7.5a3 3 0 0 1 2-2"/>`,
  phone: `<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>`,
  photo: `<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>`,
  pin: `<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  refresh: `<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v4.5h-4.5"/>`,
  search: `<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>`,
  settings: `<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>`,
  share: `<path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>`,
  sheet: `<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><rect x="8.5" y="11.5" width="7" height="6" rx=".5"/><path d="M8.5 14.5h7M12 11.5v6"/>`,
  smartphone: `<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>`,
  sparkle: `<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="m18.5 15.5.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>`,
  speaker: `<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M17.5 5.5a4 4 0 0 1 0 5"/><path d="M20 3a7.5 7.5 0 0 1 0 10"/>`,
  star: `<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>`,
  telegram: `<path d="M21.5 3 2.5 10.5l7 2.6 2.6 7.4z"/><path d="M9.5 13.1 21.5 3"/>`,
  trash: `<path d="M4 7h16M9 7V4h6v3M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13M10 11v6M14 11v6"/>`,
  user: `<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>`,
  users: `<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18.5 14.3A6.5 6.5 0 0 1 21.5 20"/>`,
  video: `<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.3v5.4l4.6-2.7z"/>`,
  warning: `<path d="M10.3 4.3 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z"/><path d="M12 10v4M12 17.5h.01"/>`,
  whatsapp: `<path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9.5L5 20.5V17a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>`,
} as const;

export type IconName = keyof typeof PATHS;

interface IconProps {
  name: IconName;
  /** Размер в px; по умолчанию — под размер текста (1.15em) */
  size?: number;
  class?: string;
  title?: string;
}

export function Icon({ name, size, class: cls, title }: IconProps) {
  return (
    <svg
      class={`a-icon ${cls ?? ''}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
      dangerouslySetInnerHTML={{ __html: (title ? `<title>${title}</title>` : '') + PATHS[name] }}
    />
  );
}

type Short = { size?: number; class?: string };
export const CameraIcon = (p: Short) => <Icon name="camera" {...p} />;
export const MicIcon = (p: Short) => <Icon name="mic" {...p} />;
export const PinIcon = (p: Short) => <Icon name="pin" {...p} />;
export const ClipIcon = (p: Short) => <Icon name="clip" {...p} />;

/** Иконка + текст в одну строку (для кнопок и заголовков) */
export function WithIcon({ name, children }: { name: IconName; children: ComponentChildren }) {
  return (
    <span class="with-icon">
      <Icon name={name} />
      <span>{children}</span>
    </span>
  );
}
