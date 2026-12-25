import type {Dashboard} from '@/lib/api/dashboard';

/** The step of three even lines that hold the highest bar: 1, 2 or 5 times a power of ten. */
export function axisStep(peak: number) {
  const least = Math.max(peak / 3, 1);
  const power = 10 ** Math.floor(Math.log10(least));
  return [1, 2, 5, 10].map(n => n * power).find(step => step >= least)!;
}

/** Where each slice starts and ends. A small count still gets a slice wide enough to see; the list has the numbers. */
export function shares(counts: number[]) {
  const all = counts.reduce((sum, count) => sum + count, 0);
  const sizes = counts.map(count => count ? Math.max(count / all, 0.07) : 0);
  const scale = sizes.reduce((sum, size) => sum + size, 0);
  let at = 0;
  return sizes.map(size => ({from: at / scale, to: (at += size) / scale}));
}

/** The share of helpful votes up to each day, so the line ends on the card's number. Empty before the first vote. */
export function helpfulShare(daily: Dashboard['daily']) {
  let up = 0;
  let rated = 0;
  return daily.map(day => {
    up += day.up ?? 0;
    rated += (day.up ?? 0) + (day.down ?? 0);
    return rated ? up / rated * 100 : null;
  });
}
