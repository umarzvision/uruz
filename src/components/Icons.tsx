/** Собственные линейные иконки Anjom — в одном стиле с иконками звонка и карты. */
interface IconProps {
  size?: number;
  class?: string;
}

function Svg({ size = 18, class: cls, children }: IconProps & { children: preact.ComponentChildren }) {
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
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Оператор — видеокамера */
export function CameraIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="2.5" y="7" width="13" height="10" rx="2.5" />
      <path d="m15.5 10.5 6-3.5v10l-6-3.5" />
      <circle cx="6" cy="4" r="2" />
      <circle cx="12" cy="4" r="2" />
    </Svg>
  );
}

/** Автор — репортёрский микрофон с кубиком */
export function MicIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="6.5" r="4.5" />
      <path d="M7.6 5.5h8.8" />
      <rect x="8.5" y="11" width="7" height="4.5" rx="1.2" />
      <path d="M12 15.5V22" />
    </Svg>
  );
}

/** Адрес — точка геолокации */
export function PinIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" />
      <circle cx="12" cy="10" r="2.5" />
    </Svg>
  );
}

/** Материалы — скрепка */
export function ClipIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="m21 11.5-8.6 8.6a5.7 5.7 0 0 1-8.1-8.1l8.6-8.6a3.8 3.8 0 0 1 5.4 5.4l-8.6 8.6a1.9 1.9 0 0 1-2.7-2.7l8-8" />
    </Svg>
  );
}
