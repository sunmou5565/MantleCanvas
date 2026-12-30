import React from "react";

function ridge(layer: number) {
  const points = [];
  const noise = (x: number, a: number) =>
    Math.sin(x * a + layer * 31) +
    0.45 * Math.sin(x * a * 2.7 + layer) +
    0.27 * Math.cos(x * a * 5.2);
  for (let x = 0; x <= 1800; x += 2) {
    const y =
      275 +
      layer * 39 +
      62 * Math.sin(x / 420 - 0.8 + layer * 0.26) +
      noise(x, 0.009) * 26 +
      noise(x, 0.036) * 9 +
      noise(x, 0.17) * 3 +
      noise(x, 1.52) * 1.6;
    points.push(`${x},${y}`);
  }
  return `M0,640 L${points.join(" ")} L1800,640Z`;
}
const paths = Array.from({ length: 6 }, (_, i) => ridge(i));
export default function Scene() {
  return (
    <svg
      className="scene"
      viewBox="0 0 1800 640"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#181728" />
          <stop offset=".26" stopColor="#624666" />
          <stop offset=".49" stopColor="#ec9184" />
          <stop offset=".72" stopColor="#fcbc88" />
        </linearGradient>
        <radialGradient id="glow">
          <stop stopColor="#ffbd77" stopOpacity=".95" />
          <stop offset="1" stopColor="#fa7277" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sun" x2="0" y2="1">
          <stop stopColor="#fff3c1" />
          <stop offset="1" stopColor="#ffac73" />
        </linearGradient>
        <filter id="grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency=".52"
            numOctaves="3"
            stitchTiles="stitch"
          />
        </filter>
      </defs>
      <path fill="url(#sky)" d="M0 0H1800V640H0z" />
      <ellipse cx="1450" cy="260" rx="560" ry="290" fill="url(#glow)" />
      {Array.from({ length: 200 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 651.12) % 1800}
          cy={(i * i * 3.47) % 224}
          r={i % 13 === 0 ? 1.5 : 0.85}
          fill="white"
          opacity={0.3 + (i % 6) * 0.09}
        />
      ))}
      <circle cx="1450" cy="212" r="81" fill="url(#sun)" />
      {paths.map((d, i) => (
        <path
          key={i}
          d={d}
          fill={
            ["#9b5065", "#663958", "#422b4a", "#2c223c", "#191828", "#121117"][
              i
            ]
          }
          opacity={i < 3 ? 0.69 : 1}
        />
      ))}
      <path d="M0 0H1800V640H0z" filter="url(#grain)" opacity=".105" />
      {[
        [336, 173, 1],
        [365, 150, 0.7],
        [391, 166, 0.55],
        [304, 190, 0.52],
        [1273, 147, 0.68],
        [1296, 135, 0.45],
      ].map(([x, y, s]) => (
        <path
          key={x}
          transform={`translate(${x} ${y}) scale(${s})`}
          d="M-15 -4Q-4 -5 0 1Q4 -6 15 -8Q5 -4 0 4Q-7 -3 -15 -4"
          fill="#21182b"
        />
      ))}
    </svg>
  );
}
