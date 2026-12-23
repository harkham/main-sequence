# Main Sequence

**Every GitHub repository is a star.** Commits are its fuel, and contributors its planets. Type a name, then watch the project ignite, burn, and find out how it ends.

![The life of the Atom editor: a cloud of gas lights up, burns blue, swells into a red giant, explodes, and leaves a pulsar](assets/life.webp)

**[Watch a star](https://harkham.github.io/main-sequence/)**, or open yours with `https://harkham.github.io/main-sequence/?repo=owner/name`.

Astronomers call _main sequence_ the long, steady part of a star's life, when it burns its fuel. In a repository, `main` is a sequence of commits. Here, they are the same thing.

To run it on your computer:

```sh
pnpm install   # with Node 22.18 or later
pnpm dev
```

## How to read a star

| In the repository                                           | In the sky                                                                                                   |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| All its commits                                             | Its mass. A hundred commits weigh one Sun                                                                    |
| The pace of commits, compared with the project's own record | Its fuel. At full pace the star is hot, blue and compact. When commits slow down, it swells into a red giant |
| The nine busiest people                                     | Its planets, in order of arrival. Point at one to see who it is                                              |
| 30% of the code deleted in one week                         | A nova                                                                                                       |
| The main language                                           | The colour of the cloud it is born in                                                                        |
| An archive, or a year without a commit                      | The end of the fuel, and of the star                                                                         |

As in the real sky, the ending depends on the mass:

| Commits         | What remains                         | For example                            |
| --------------- | ------------------------------------ | -------------------------------------- |
| Under 6,400     | A white dwarf, inside a shell of gas | left-pad, request                      |
| 6,400 to 40,000 | A pulsar, after a supernova          | Atom, AngularJS                        |
| Over 40,000     | A black hole                         | Linux, if you press _Stop all commits_ |

The bar under the star is the whole life of the project, drawn as a spectrum: one line for each week of commits. The _Atlas_ places every star on a Hertzsprung-Russell diagram, the chart astronomers use to compare real ones.

_Save card_ exports a portrait for your own README, and so does `pnpm card owner/name > star.svg`:

|                                                                                                                  |                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [![Svelte is a blue giant](assets/svelte.svg)](https://harkham.github.io/main-sequence/?repo=sveltejs/svelte)    | [![Atom is a pulsar](assets/atom.svg)](https://harkham.github.io/main-sequence/?repo=atom/atom)                           |
| [![Request is a white dwarf](assets/request.svg)](https://harkham.github.io/main-sequence/?repo=request/request) | [![Linux would become a black hole](assets/linux.svg)](https://harkham.github.io/main-sequence/?repo=torvalds/linux&stop) |

## What is true, and what is not

One law is invented: the one that turns commits into mass. From there, the physics is simplified but real.

- Temperature, size and brightness follow the scaling laws of real stars (T ∝ M^0.5, R ∝ M^0.8, Stefan-Boltzmann).
- Colours are those of a black body, only more vivid. White is the white of Vega, as for astronomers, and not the white of a screen. Otherwise the Sun would not be yellow.
- The limits between the three endings are the real ones: 8 and about 20 solar masses.
- The blast of a supernova slows down as it sweeps up matter, r ∝ t^0.4.
- Around the black hole, every pixel follows a ray of light through curved space. Nobody drew the far side of the disc above the shadow, or the thin ring inside it: they come out of the equation. The shadow is within 1% of its exact size.

Sizes are squeezed so that a dwarf and a supergiant both fit on the screen, and planets are far too big.

## How it works

There is no server: the browser asks GitHub, and computes everything. It is written in TypeScript, with React for the interface, and Three.js with hand-written shaders for the sky.

```mermaid
flowchart LR
  github["GitHub API"] -->|web worker| history["History<br>a few kB"]
  recorded["Recorded stars"] --> history
  history --> state["stateAt(life, seconds)<br>pure function"]
  state --> engine["3D view<br>Three.js, GLSL"]
  state --> ui["Text, timeline, atlas<br>React"]
  state --> card["SVG card"]
```

- **The simulation is a pure function of time.** `stateAt(life, seconds)` describes the star at any moment, and keeps no memory. The timeline can jump anywhere, and the 3D view, the text, the atlas and the card can never disagree. It also makes tests simple: they look for impossible stars in random histories.
- **Large repositories do not freeze the page.** GitHub's statistics for Linux weigh 72 MB. A web worker turns them into 14 kB.
- **Gas is ray-marched, and still fluid.** All the shaders share one small 3D noise texture, gas is drawn at a lower resolution, and the engine trades pixels for frames when a graphics card cannot keep up.
- **It does not depend on the show.** Without WebGL, the timeline and the text still work. Everything works from the keyboard, and reduced motion is respected. Browser tests check all of this, with an accessibility audit.

| Folder       | What is inside                                                        |
| ------------ | --------------------------------------------------------------------- |
| `src/core`   | The physics, the life of a star, its story. No browser, no dependency |
| `src/github` | Requests, aggregation, recorded stars                                 |
| `src/render` | The engine and its shaders                                            |
| `src/ui`     | The interface                                                         |

## Limits

- GitHub allows 60 anonymous requests an hour for each visitor, and a new star takes about five. The stars of the atlas are recorded, so they take none.
- GitHub only dates the commits of the 100 to 500 busiest people. Main Sequence assumes that the others kept the same rhythm. In most projects they are a small part, but in Linux they are more than half.
- From 10,000 commits, GitHub no longer counts lines, so these stars have no novae.

## Contributing

Versions follow [Semantic Versioning](https://semver.org), and come out of the commit messages. [CONTRIBUTING.md](CONTRIBUTING.md) explains how.

[MIT license](LICENSE)
