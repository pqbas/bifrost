import { useId, type ReactElement } from "react";

export function LogoMark({ size = 24 }: { size?: number }): ReactElement {
  const id = useId();
  const stripes = ["#b9a6e6", "#93bfe8", "#9fd6b4", "#e8df98", "#f3bf8c", "#ec9c8c"];
  const wash = `${id}-wash`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="logo-mark">
      <defs>
        <clipPath id={id}>
          <rect width="24" height="24" rx="6" />
        </clipPath>
        <filter id={wash} x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.35" numOctaves="2" seed="7" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="bleed" />
          <feGaussianBlur in="bleed" stdDeviation="0.55" />
        </filter>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width="24" height="24" fill="#f4efe6" />
        <g filter={`url(#${wash})`} opacity="0.9">
          {stripes.map((color, i) => (
            <rect key={color} x={i === 0 ? -2 : i * 4} y="-2" width={i === 0 || i === stripes.length - 1 ? 6 : 4} height="28" fill={color} />
          ))}
        </g>
      </g>
      <g clipPath={`url(#${id})`}>
        <g className="logo-cube-rise">
          {[0, 24].map((dy) => (
            <g key={dy} transform={`translate(0 ${dy}) translate(12 12.4) scale(1.12) translate(-12 -12.4)`}>
              <path d="M12 3.6 19.7 8v8.8L12 21.2 4.3 16.8V8Z" fill="#0d0f13" stroke="#0d0f13" strokeWidth="1.6" strokeLinejoin="round" />
              <path
                d="M12 4.4 19 8.4v7.8L12 20.2 5 16.2V8.4Z M5 8.4 12 12.4 19 8.4 M12 12.4V20.2"
                stroke="#5b9bff"
                strokeWidth="1.1"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}

export function GitHubMark({ size = 16 }: { size?: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
