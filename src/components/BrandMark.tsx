interface BrandMarkProps {
  size?: number;
  class?: string;
}

/** Логотип Anjom в стиле семейства Ustokhona (Viro, Qalam, Oddi, Hisob): оранжевый сквиркл, белая «A» и жёлтая точка. */
export function BrandMark({ size = 38, class: className = '' }: BrandMarkProps) {
  return (
    <img
      class={`brand-mark ${className}`}
      src={`${import.meta.env.BASE_URL}icon.svg`}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}
