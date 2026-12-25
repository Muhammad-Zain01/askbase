import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import {Trend} from './trend';

const paths = (values: (number | null)[], running = false) =>
  [...renderToStaticMarkup(<Trend values={values} running={running} />).matchAll(/ d="([^"]+)"/g)].map(match => match[1]!);

it('runs from edge to edge when the history starts later than the period', () => {
  const [area, line] = paths([null, null, null, 4, 2, 0]);
  expect(area).toMatch(/^M0 6C.*100 46V52H0Z$/);
  expect(line).toMatch(/^M0 6C.* 50 26C.* 100 46$/);
});

it('dashes only the step to a day that is not over', () => {
  const [, line, today] = paths([null, 1, 2, 3], true);
  expect(line).toMatch(/ 50 \S+$/);
  expect(today).toMatch(/^M50 .* 100 6$/);
});

it('draws nothing from a single day', () => {
  expect(paths([null, null, 3])).toEqual([]);
});
