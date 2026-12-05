interface BrandMarkProps {
  size?: number;
  class?: string;
}

/** Иконка uRuz в единой системе uMarz: оранжевый скруглённый квадрат, белая «R» с маленькой «z», жёлтая монетка с «u». */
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
