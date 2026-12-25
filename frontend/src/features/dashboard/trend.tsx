import {useId} from 'react';

type Point = [x: number, y: number];

function curve(points: Point[]) {
  return points.map(([x, y], index) => {
    if (index === 0) return `M${x} ${y}`;
    const [fromX, fromY] = points[index - 1]!;
    const middle = (fromX + x) / 2;
    return `C${middle} ${fromY} ${middle} ${y} ${x} ${y}`;
  }).join('');
}

/**
 * The line along the bottom of a stat card, in the text colour. It fills the card from edge to edge: days without
 * a value (null) come first and are left out. `running` dashes the last step, because that day is not over. It is decorative: the charts hold the daily values.
 */
export function Trend({values, top = Math.max(...values.map(value => value ?? 0)), running = false}: {values: (number | null)[]; top?: number; running?: boolean}) {
  const gradient = useId();
  const known = values.filter(value => value !== null);
  if (known.length < 2) return null;
  const points = known.map((value, index): Point => [index / (known.length - 1) * 100, 46 - (top > 0 ? value / top : 0) * 40]);
  const line = 'fill-none stroke-current stroke-2 [stroke-linecap:round] [vector-effect:non-scaling-stroke]';
  return (
    <svg aria-hidden viewBox="0 0 100 52" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-13 w-full rounded-b-xl">
      <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".22" /><stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </linearGradient>
      <path fill={`url(#${gradient})`} d={`${curve(points)}V52H0Z`} />
      <path className={line} d={curve(running ? points.slice(0, -1) : points)} />
      {running && <path className={line} strokeDasharray="2 5" d={curve(points.slice(-2))} />}
    </svg>
  );
}
