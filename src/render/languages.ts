import { Color } from 'three';

/** GitHub's own colours for the most common languages. */
const COLORS: Record<string, string> = {
  C: '#555555',
  'C#': '#178600',
  'C++': '#f34b7d',
  CoffeeScript: '#244776',
  CSS: '#663399',
  Dart: '#00B4AB',
  Elixir: '#6e4a7e',
  Go: '#00ADD8',
  Haskell: '#5e5086',
  HTML: '#e34c26',
  Java: '#b07219',
  JavaScript: '#f1e05a',
  Julia: '#a270ba',
  'Jupyter Notebook': '#DA5B0B',
  Kotlin: '#A97BFF',
  Lua: '#000080',
  'Objective-C': '#438eff',
  PHP: '#4F5D95',
  Python: '#3572A5',
  R: '#198CE7',
  Ruby: '#701516',
  Rust: '#dea584',
  Scala: '#c22d40',
  Shell: '#89e051',
  Svelte: '#ff3e00',
  Swift: '#F05138',
  TypeScript: '#3178c6',
  Vue: '#41b883',
  Zig: '#ec915c',
};

/** Turns a language colour into light: same hue, but never grey or black. */
export function languageColor(language: string | null): [number, number, number] {
  const color = new Color(COLORS[language ?? ''] ?? '#6f7f9f');
  const hsl = color.getHSL({ h: 0, s: 0, l: 0 });
  color.setHSL(hsl.h, Math.max(0.45, hsl.s), 0.5);
  const peak = Math.max(color.r, color.g, color.b);
  return [color.r, color.g, color.b].map((c) => (c / peak) * 0.6) as [number, number, number];
}
