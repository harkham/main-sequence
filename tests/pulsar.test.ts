import * as fc from 'fast-check';
import { type InstancedMesh, Matrix4, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { TURN } from '../src/core/score.ts';
import { Pulsar } from '../src/render/pulsar.ts';

/** Where the two beams point, for each of the copies that make up the blur. */
function beams(pulsar: Pulsar) {
  pulsar.group.updateMatrixWorld(true);
  const mesh = pulsar.group.children[0] as InstancedMesh;
  return Array.from({ length: mesh.count }, (_, i) => {
    const place = new Matrix4();
    mesh.getMatrixAt(i, place);
    // The cone opens downwards from its tip.
    return new Vector3(0, -1, 0).transformDirection(place.premultiply(mesh.matrixWorld));
  });
}

it('is heard when a beam sweeps past the camera', () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
      fc.double({ min: 0.2, max: 1, noNaN: true }),
      fc.boolean(),
      (azimuth, height, above) => {
        const camera = new Vector3(
          3 * Math.sin(azimuth),
          above ? height : -height,
          3 * Math.cos(azimuth),
        );
        // The moment of the next beat, from what the sound is told now.
        const at = 5 + (1 - Pulsar.sweep(5, camera)) * TURN;
        const pulsar = new Pulsar();
        pulsar.group.rotation.x = 0;
        pulsar.update(1, Pulsar.angle(at));
        const near = beams(pulsar).find(({ y }) => y > 0 === above);
        const aim = Math.atan2(near?.x ?? 0, near?.z ?? 0) - Math.atan2(camera.x, camera.z);
        expect(Math.cos(aim)).toBeCloseTo(1, 6);
        pulsar.dispose();
      },
    ),
  );
});

it('leaves no gap between two frames, and no blur after a jump', () => {
  for (const fps of [30, 60, 120]) {
    const pulsar = new Pulsar();
    pulsar.update(1, 0);
    pulsar.update(1, Pulsar.angle(1 / fps));
    const up = beams(pulsar).filter(({ y }) => y > 0);
    expect(up.length).toBeGreaterThan(1);
    for (const [i, beam] of up.entries())
      if (i) expect(beam.angleTo(up[i - 1] ?? beam)).toBeLessThan(0.04);
    // What the copies show together is as bright as the beam alone.
    const mesh = pulsar.group.children[0] as InstancedMesh;
    const gain = (mesh.material as unknown as { uniforms: { uGain: { value: number } } }).uniforms
      .uGain.value;
    expect(gain * up.length).toBeCloseTo(1, 6);
    pulsar.update(1, Pulsar.angle(40));
    expect(beams(pulsar)).toHaveLength(2);
    pulsar.dispose();
  }
});
