import assert from 'node:assert/strict';
import test from 'node:test';
import { applyKerfOffset } from '../src/engine/kerf';
import { signedRingArea } from '../src/engine/shoelace';
import { BUILT_IN_MOTIFS } from '../src/motifs/motifs';

for (const [id, w, h] of [
  ['square', 15.5, 15.5],
  ['capsule_slot', 20, 9.5],
  ['rounded_square', 16.5, 16.5],
] as const) {
  test(id + ' has no zero-length edge, including the closing edge', () => {
    const [ring] = BUILT_IN_MOTIFS[id].rings;
    assert.ok(signedRingArea(ring) > 0);
    for (const [i, p] of ring.entries()) {
      const q = ring[(i + 1) % ring.length];
      assert.ok(Math.hypot(q.x - p.x, q.y - p.y) > 1e-6);
    }
  });

  test(id + ' responds to kerf at both ends of each axis', () => {
    for (const kerf of [0, 0.4, 1]) {
      const [ring] = applyKerfOffset(BUILT_IN_MOTIFS[id].rings, kerf / 2);
      for (const [axis, size] of [['x', w], ['y', h]] as const) {
        const values = ring.map((p) => p[axis]);
        // A polygonal arc has a small miter correction at its extremum.
        const tolerance = id === 'square' ? 1e-9 : 0.005;
        const half = (size - kerf) / 2;
        assert.ok(Math.abs(Math.max(...values) - half) < tolerance);
        assert.ok(Math.abs(Math.min(...values) + half) < tolerance);
      }
    }
  });
}
