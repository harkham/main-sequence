/** Written by Vite at build time. See `define` in vite.config.ts. */
declare const __VERSION__: string;
declare const __COMMIT__: string;
declare const __SOURCE__: string;
declare const __AUTHOR__: { name: string; url: string };

/** The released version, from package.json. */
export const VERSION = __VERSION__;
/** The exact commit this build was made from. */
export const COMMIT = __COMMIT__;
/** The repository on GitHub, or an empty string if it is not known. */
export const SOURCE = __SOURCE__;
/** Who made this, from package.json. */
export const AUTHOR = __AUTHOR__;
