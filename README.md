# Main Sequence

**Watch your GitHub galaxy form.** Enter a username and see each public repository light up on the day it was created. Follow a star into its commit history, or explore the folders and files in orbit around it.

[![The nine repositories of @harkham light up, then the camera flies into the birth of Main Sequence](assets/profile.webp)](https://harkham.github.io/main-sequence/?profile=harkham&demo)

**[Play the recorded flight](https://harkham.github.io/main-sequence/?profile=harkham&demo)** · **[Explore your own GitHub account](https://harkham.github.io/main-sequence/)**

The preview above is accelerated. In the interactive demo, select **main-sequence** at the end of the film to fly into the first four commits of this project. The demo uses a snapshot of nine public repositories from 23 December 2026 and the Git history at `v0.1.0`. That entire route works without a single GitHub API request.

### A repository becomes a star

Paste `owner/name` or a repository URL into the same box. Commits fuel the star, contributors become planets and a busy week can change the colour of the sky.

[![Atom ignites, burns blue, expands into a red giant and leaves a pulsar](assets/life.webp)](https://harkham.github.io/main-sequence/?repo=atom/atom)

**[Replay Atom’s life](https://harkham.github.io/main-sequence/?repo=atom/atom)** or share a repository with `https://harkham.github.io/main-sequence/?repo=owner/name`.

Astronomers call _main sequence_ the long, steady part of a star's life, when it burns its fuel. In a repository, `main` is a sequence of commits. Here, they are the same thing.

## Run locally

```sh
pnpm install   # with Node 22.18 or later
pnpm dev
```

## From a GitHub account to a single file

| [Galaxy](https://harkham.github.io/main-sequence/?galaxy=harkham&demo)                                                                   | [Code map](https://harkham.github.io/main-sequence/?map=harkham/main-sequence)                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Nine public repositories in the galaxy of @harkham](assets/galaxy.jpg)](https://harkham.github.io/main-sequence/?galaxy=harkham&demo) | [![Folders and files at the root of Main Sequence](assets/code-map.jpg)](https://harkham.github.io/main-sequence/?map=harkham/main-sequence) |

1. Enter a GitHub username or organization. The film follows creation dates and the last push to each project if it happened on a later day. Quiet periods are compressed. Pause or scrub to revisit an event. In the final shot, lines connect projects that share a primary language.
2. Select **Explore galaxy** for the searchable map. Colour shows the main language and size reflects GitHub stars. **Play account story** takes you back to the film.
3. Click a star or a repository name to play its **Commit history**. To explore the default branch instead, choose **Code map** above the galaxy first. Folders are planets and files are moons. Larger bodies hold more bytes.
4. Pick a planet and choose **Open folder**. Try [the shaders in this project](https://harkham.github.io/main-sequence/?map=harkham/main-sequence&path=src%2Frender), select `star.ts`, then open the file on GitHub. **Copy link** shares the current folder or account.

The flight starts at the star you chose. **Skip flight** keeps the request running. **Cancel** brings you back to your starting point while GitHub is still working. Select **Galaxy** to fly back. The app skips the flight when your device requests reduced motion.

The maps work without WebGL. Each page shows up to 12 repositories or 24 folders and files. Filter the list to find a name across all loaded pages.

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
  github -->|tree in a web worker| folders["Code map"]
  github -->|public repositories| galaxy["Galaxy"]
  galaxy -->|creation and last push| film["Account film"]
  demo["Recorded account"] --> galaxy
  recorded["Recorded stars"] --> history
  history --> state["stateAt(life, seconds)<br>pure function"]
  state --> engine["3D view<br>Three.js, GLSL"]
  state --> ui["Text, timeline, atlas<br>React"]
  state --> card["SVG card"]
```

- **The simulation is a pure function of time.** `stateAt(life, seconds)` describes the star at any moment, and keeps no memory. The timeline can jump anywhere, and the 3D view, the text, the atlas and the card can never disagree. It also makes tests simple: they look for impossible stars in random histories.
- **Large repositories do not freeze the page.** GitHub's statistics for Linux weigh 72 MB. A web worker turns them into 14 kB.
- **Maps load independently.** A galaxy fetches up to 100 repositories at a time. A worker renders the spiral arms once per account from a seed based on its name. The stars stay in place as the dust moves behind them. The film fetches every page and identifies a partial result if GitHub interrupts the load. The code map reads paths and sizes from the [Git tree](https://docs.github.com/en/rest/git/trees#get-a-tree) without fetching file contents. When GitHub truncates a tree, the app requests one level and measures folders as you open them.
- **The film runs independently of commit statistics.** A seeded camera follows projects as they appear. For busy accounts the camera picks spaced highlights while every project gets a star. When you open a star from a live account, the app reuses its repository details and any statistics already in flight.
- **A 3D flight connects the views.** A perspective camera follows a curved path through 4,200 stars and clouds of dust. Canvas draws their projections, including the other repositories at their positions on the map. The Three.js camera takes over for the final approach to the nebula. Playback waits until arrival.
- **Gas is ray-marched, and still fluid.** All the shaders share one small 3D noise texture, gas is drawn at a lower resolution, and the engine trades pixels for frames when a graphics card cannot keep up. It measures scenes with and without gas separately, so a slow nebula does not blur the next star.
- **It does not depend on the show.** Without WebGL, the timeline and the text still work. Everything works from the keyboard, and reduced motion is respected. Browser tests check all of this, with an accessibility audit.

| Folder       | What is inside                                                        |
| ------------ | --------------------------------------------------------------------- |
| `src/core`   | The physics, the life of a star, its story. No browser, no dependency |
| `src/github` | Requests, aggregation, recorded stars                                 |
| `src/render` | The engine and its shaders                                            |
| `src/ui`     | The interface                                                         |

## GitHub API usage

The browser connects directly to GitHub. [GitHub limits anonymous REST requests](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#primary-rate-limit-for-unauthenticated-users) to **60 per hour per public IP address**. People on the same office network can share a quota. Visitors on different public IPs have separate quotas.

| Action                                                                        | Typical API requests                                                    |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Play the recorded demo, open its Main Sequence star or browse the Atlas stars | 0                                                                       |
| Load a live account                                                           | 1 per 100 public repositories, plus up to 2 automatic previews per hour |
| Open a new star directly                                                      | 5                                                                       |
| Open a star from a live account                                               | 4, or 3 if contributor statistics are ready in the browser              |
| Read a code map                                                               | 1 for a complete tree, more if GitHub truncates it                      |

The film and map share a budget of four previews per hour, including at most two during automatic playback. The map can prepare a project on hover or keyboard focus. Previews only request contributor statistics and stop when GitHub reports 20 or fewer requests remaining. Only opening a star can trigger retries while GitHub counts commits.

With browser storage enabled, the budget survives reloads. The app caches repository histories and the last complete account of up to 1,000 repositories for 24 hours. If GitHub reports an exhausted quota, the app remembers the reset time. Cached results, the [recorded account](https://harkham.github.io/main-sequence/?profile=harkham&demo) and the Atlas remain available. Other uncached histories and code maps need GitHub.

## Data limits

- GitHub only dates the commits of the 100 to 500 busiest people. Main Sequence assumes that the others kept the same rhythm. In most projects they are a small part, but in Linux they are more than half.
- From 10,000 commits, GitHub no longer counts lines, so these stars have no novae.

## Contributing

Versions follow [Semantic Versioning](https://semver.org), and come out of the commit messages. [CONTRIBUTING.md](CONTRIBUTING.md) explains how.

[MIT license](LICENSE)
