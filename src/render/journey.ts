/**
 * Where the stars of an account are, and where the camera is at any second of its
 * film. All of it is a pure function of time, so the timeline can jump anywhere.
 */

import { Vector3 } from 'three';
import { clamp, lerp, logLerp, smoothstep } from '../core/physics.ts';
import { FLIGHT, type ProfileStory, RETURN, TITLE } from '../core/profile.ts';
import { hash, random } from '../core/random.ts';

const TAU = Math.PI * 2;
/** Radius of the disc and of its bright centre. */
export const DISC = 520;
export const CORE = 62;
/** How tightly the arms wind: r = CORE · e^(PITCH · angle). */
export const PITCH = 0.27;
/** Distance between two stars the camera visits. */
const STEP = 118;
/** The camera brushes past at this distance: a little more than the largest giant. */
export const CLEARANCE = 3.5;
const FIRST = 135;
export const FIELD_OF_VIEW = 42;

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export const armAngle = (radius: number) => Math.log(radius / CORE) / PITCH;

/** Puts every repository on a spiral arm, older ones closer to the centre. */
export function chart(story: ProfileStory, owner: string) {
  const turn = ((hash(owner.toLowerCase()) % 360) * Math.PI) / 180;
  const positions = new Map<string, Vector3>();
  const place = (radius: number, angle: number, height: number) =>
    new Vector3(radius * Math.cos(angle + turn), height, radius * Math.sin(angle + turn));

  let angle = armAngle(FIRST);
  for (const [i, { project }] of story.scenes.entries()) {
    const radius = CORE * Math.exp(PITCH * angle);
    positions.set(project.repo, place(radius, angle, (i % 2 ? 1 : -1) * (5 + (i % 3) * 4)));
    angle += STEP / radius;
  }
  for (const [i, { project }] of story.births.entries()) {
    if (positions.has(project.repo)) continue;
    const next = random(hash(project.repo));
    const radius = lerp(CORE * 1.3, DISC * 0.9, ((i + next()) / story.births.length) ** 0.6);
    const spread = (next() + next() - 1) * 0.62;
    positions.set(
      project.repo,
      place(radius, armAngle(radius) + (i % 2) * Math.PI + spread, (next() - 0.5) * 34),
    );
  }
  return { positions, turn };
}

/** Seen from a star: a compass direction, a height above the disc, a distance. */
interface Offset {
  yaw: number;
  rise: number;
  distance: number;
}

const toVector = ({ yaw, rise, distance }: Offset) =>
  new Vector3(
    distance * Math.cos(rise) * Math.cos(yaw),
    distance * Math.sin(rise),
    distance * Math.cos(rise) * Math.sin(yaw),
  );
const nearest = (yaw: number, reference: number) => yaw - TAU * Math.round((yaw - reference) / TAU);

export interface Stop {
  position: Vector3;
  /** How close the camera comes to it. */
  range: number;
  /** What must fit across the frame around it, from the centre. */
  reach?: number;
}

export interface Pose {
  position: Vector3;
  target: Vector3;
  roll: number;
  fov: number;
  /** The star drawn in full detail. */
  active: number;
  /** 0 beside a star, 1 when the whole galaxy is in the frame. */
  wide: number;
  /** 0 when the subject is in the middle, 1 when it leaves room for the text. */
  aside: number;
}

/** The route of the camera, from one star to the next. */
export function plotJourney(story: ProfileStory, stops: Stop[]) {
  const { scenes, finale } = story;
  // Leaving a star, the camera has the next one straight ahead, behind it.
  const legs = stops.slice(1).map((stop, i) => {
    const from = stops[i]?.position ?? stop.position;
    const way = stop.position.clone().sub(from);
    return { way, yaw: Math.atan2(-way.z, -way.x), rise: Math.asin(-way.y / way.length()) };
  });
  const orbits = stops.map((_, i) => {
    const before = legs[i - 1];
    const after = legs[i];
    const end = after?.yaw ?? (before?.yaw ?? 0) + 0.9;
    const start = nearest(before?.yaw ?? end - 1, end);
    return { start, end, riseStart: before?.rise ?? 0.2, riseEnd: after?.rise ?? 0.15 };
  });

  /** Narrow screens step back, or a star would fill them. */
  let retreat = 1;
  /** Half of the width that the camera sees, one unit away. */
  let half = 1;
  const closest = ({ range, reach = 0 }: Stop) => Math.max(range * retreat, reach / half);

  function orbit(i: number, time: number): Offset {
    const scene = scenes[i];
    const path = orbits[i];
    const stop = stops[i];
    if (!scene || !path || !stop) return { yaw: 0, rise: 0.4, distance: 10 };
    const t = clamp((time - scene.arrive + 1.2) / (scene.leave - scene.arrive + 1.5));
    const eased = smoothstep(0, 1, t);
    return {
      yaw: lerp(path.start, path.end, eased),
      rise:
        lerp(path.riseStart, path.riseEnd, eased) +
        (i % 2 ? -0.16 : 0.24) * Math.sin(Math.PI * eased),
      distance: closest(stop) * (1 + 0.45 * (1 - t) ** 2),
    };
  }

  /** From one star out to the whole galaxy, or back. `e` is 0 beside the star. */
  function overview(i: number, time: number, e: number, away: Offset): Pose {
    const near = orbit(i, time);
    const home = stops[i]?.position ?? new Vector3();
    const offset = {
      yaw: lerp(near.yaw, away.yaw, e),
      rise: lerp(near.rise, away.rise, e),
      // A constant zoom, rather than a constant speed.
      distance: logLerp(near.distance, away.distance, e),
    };
    // Aim at the centre only from far enough for the turn to be gentle.
    const target = home.clone().multiplyScalar(1 - smoothstep(0.42, 1, e));
    return {
      target,
      position: target.clone().add(toVector(offset)),
      roll: 0,
      fov: FIELD_OF_VIEW + 22 * Math.sin(Math.PI * e) ** 2,
      active: i,
      wide: smoothstep(70, 420, offset.distance),
      aside: 1,
    };
  }

  function flight(i: number, time: number, t: number): Pose {
    const from = stops[i];
    const to = stops[i + 1];
    const leg = legs[i];
    if (!from || !to || !leg) return overview(i, time, 0, orbit(i, time));
    const s = smoother(t);
    const length = leg.way.length();
    const side = new Vector3(leg.way.z, 0, -leg.way.x).normalize();
    const lift = i % 2 ? 0.45 : -0.3;
    side.y = lift;
    // Brush past the star, close enough to cross its corona.
    const travelled = s * length;
    const swerve =
      CLEARANCE * smoothstep(0, closest(from) * 0.8, travelled) * (1 - smoothstep(0.35, 0.92, s));
    const position = from.position
      .clone()
      .add(toVector(orbit(i, time)))
      .lerp(to.position.clone().add(toVector(orbit(i + 1, time))), s)
      .addScaledVector(side, swerve);
    const bend = Math.sin((orbits[i + 1]?.end ?? 0) - (orbits[i + 1]?.start ?? 0)) >= 0 ? 1 : -1;
    const rush = Math.sin(Math.PI * smoothstep(0, 1, t));
    return {
      position,
      target: from.position.clone().lerp(to.position, smoothstep(0, 0.3, t)),
      roll: bend * 0.42 * rush,
      fov: FIELD_OF_VIEW + 30 * rush ** 2,
      active: s < 0.45 ? i : i + 1,
      wide: 0,
      aside: 1,
    };
  }

  /** `aspect` is the width of the frame over its height, `drift` slowly turns the last shot. */
  return (time: number, aspect: number, drift = 0): Pose => {
    retreat = Math.max(1, Math.min(1.55, 0.8 / aspect));
    half = Math.tan((FIELD_OF_VIEW * Math.PI) / 360) * aspect;
    const far = Math.max(1040, (DISC * 0.94) / Math.tan((FIELD_OF_VIEW * Math.PI) / 360) / aspect);
    const first = scenes[0];
    if (!first || time < first.arrive) {
      const e = 1 - smoother(clamp((time - TITLE) / ((first?.arrive ?? 1e9) - TITLE)));
      const pose = overview(0, time, e, {
        yaw: (orbits[0]?.start ?? 0) - 1.5 + time * 0.03,
        rise: 0.5,
        distance: far * (1.02 - 0.03 * time),
      });
      return { ...pose, roll: 0.2 * e, aside: 1 - smoothstep(0.1, 0.8, e) };
    }
    const last = scenes.length - 1;
    if (time >= finale) {
      const e = smoother(clamp((time - finale) / RETURN));
      const pose = overview(last, time, e, {
        yaw: (orbits[last]?.end ?? 0) + 1.7 + (time - finale) * 0.035 + drift,
        rise: 0.86,
        // Every star must fit beside the text.
        distance: far * (aspect > 1 ? 1.24 : 1.18),
      });
      return { ...pose, roll: -0.16 * e };
    }
    const index = Math.max(
      0,
      scenes.findLastIndex(({ arrive }) => arrive <= time),
    );
    const t = (time - (scenes[index]?.leave ?? 0)) / FLIGHT;
    if (t > 0) return flight(index, time, Math.min(1, t));
    return overview(index, time, 0, orbit(index, time));
  };
}
