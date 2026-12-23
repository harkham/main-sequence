import { SUN_RADIUS_KM } from './physics.ts';
import { WEEK } from './types.ts';

const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const monthYear = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export const formatCount = (n: number) => integer.format(n);

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${formatCount(n)} ${n === 1 ? one : many}`;

export const dateOfWeek = (startWeek: number, week: number) =>
  new Date((startWeek + Math.floor(week) * WEEK) * 1000);

export const formatMonth = (date: Date) => monthYear.format(date);

const significant = (n: number) =>
  n >= 100 ? integer.format(n) : n >= 10 ? n.toFixed(0) : n.toFixed(1);

export function formatMass(mass: number): string {
  const text = significant(mass);
  return `${text} ${text === '1.0' ? 'Sun' : 'Suns'}`;
}

export function formatTemperature(kelvin: number): string {
  if (kelvin <= 0) return 'No surface';
  const step = kelvin >= 10_000 ? 100 : 10;
  return `${integer.format(Math.round(kelvin / step) * step)} K`;
}

export function formatRadius(radius: number): string {
  if (radius < 0.05) {
    const km = radius * SUN_RADIUS_KM;
    return `${integer.format(km >= 1000 ? Math.round(km / 100) * 100 : km)} km`;
  }
  return `${significant(radius)} × Sun`;
}

/** A length of time in the largest unit that reads naturally. */
export function formatWeeks(weeks: number): string {
  if (weeks < 9) return plural(Math.max(1, Math.round(weeks)), 'week');
  if (weeks < 78) return plural(Math.round(weeks / 4.345), 'month');
  return plural(Math.round(weeks / 52.18), 'year');
}
