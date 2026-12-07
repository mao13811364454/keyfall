import { expect, it } from 'vitest';
import { computeUnitPx } from '../layout/unit';

it.each([
  [1280, 720, 50.85],
  [1366, 768, 54.92],
  [1440, 900, 60],
  [3840, 2160, 60],
  [768, 1024, 46.45],
  [900, 500, 34],
])('B5 scales %i × %i to %f', (w, h, u) => expect(computeUnitPx(w, h)).toBeCloseTo(u, 2));
