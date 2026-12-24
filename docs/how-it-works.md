# How Main Sequence works

[Back to the README](../README.md)

- [How to read a star](#how-to-read-a-star)
- [What it sounds like](#what-it-sounds-like)
- [From a GitHub account to a single file](#from-a-github-account-to-a-single-file)
- [Repository studio](#repository-studio), and [when two projects collide](#when-two-projects-collide)
- [What is true, and what is not](#what-is-true-and-what-is-not)
- [Under the hood](#under-the-hood)
- [GitHub API usage](#github-api-usage) and [data limits](#data-limits)

## How to read a star

| In the repository                                           | In the sky                                                                                                   |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| All its commits                                             | Its mass. A hundred commits weigh one Sun                                                                    |
| The pace of commits, compared with the project's own record | Its fuel. At full pace the star is hot, blue and compact. When commits slow down, it swells into a red giant |
| The nine busiest people                                     | Its planets, in order of arrival. Point at one to see who it is                                              |
| 30% of the code deleted in one week                         | A nova                                                                                                       |
| The main language                                           | The colour of the cloud it is born in                                                                        |
| Each GitHub star                                            | A golden point of light. Past a hundred they form rings, one more per tenfold. They never change the mass    |
| An archive, or a year without a commit                      | The end of the fuel, and of the star                                                                         |

As in the real sky, the ending depends on the mass:

| Commits         | What remains                     | For example       |
| --------------- | -------------------------------- | ----------------- |
| Under 6,400     | A white dwarf, in a shell of gas | left-pad, request |
| 6,400 to 40,000 | A pulsar, after a supernova      | Atom, AngularJS   |

The heaviest projects do not wait for the end. At 40,000 commits a star cannot hold itself up any more: it explodes while people still work on it, and becomes a black hole. Every new commit falls in and makes it grow, without a limit. Its disc of gas shines with the pace of the project. If commits stop, the light goes out.

VS Code collapsed in 2019 and three.js in 2022. [Linux](https://harkham.github.io/main-sequence/?repo=torvalds/linux) did in 2007, and is now 650 km across, 16 times wider than at its birth. The bigger ones pull on the page and swallow it during the playback, planets included: a few letters for VS Code, everything for Linux. What falls is drawn out into threads, because its near side falls faster than its far side. A button brings the page back, and nothing moves if your device asks for reduced motion.

The bar under the star is the whole life of the project, drawn as a spectrum: one line for each week of commits. Playback speeds up when nothing new happens, and slows down before the next event. The _Atlas_ places every star on a Hertzsprung-Russell diagram, the chart astronomers use to compare real ones.

_Save card_ exports a portrait for your own README, and so does `pnpm card owner/name > star.svg`:

|                                                                                                                     |                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [![Svelte is a blue giant](../assets/svelte.svg)](https://harkham.github.io/main-sequence/?repo=sveltejs/svelte)    | [![Atom is a pulsar](../assets/atom.svg)](https://harkham.github.io/main-sequence/?repo=atom/atom)                               |
| [![Request is a white dwarf](../assets/request.svg)](https://harkham.github.io/main-sequence/?repo=request/request) | [![Linux is a black hole, and still growing](../assets/linux.svg)](https://harkham.github.io/main-sequence/?repo=torvalds/linux) |

## What it sounds like

Press the speaker button, or `M`. The sound is off until you ask for it, and it plays everywhere: the film, the repositories, the collisions and the videos you record.

There is no recording and no sample. Every instrument is an equation, computed by a web worker in two or three seconds when you first turn the sound on, and then played by the data:

| In the repository      | In the sound                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Weeks with commits     | The tune. The busier the project, the fuller the bar, and the higher the notes. Each repository has a motif of its own, drawn from its name |
| Its pace               | The colour of the strings. A hot, busy star is bright and in a major key. A red giant is dark, in the relative minor                        |
| Each GitHub star       | A bell. The first eight are counted one by one, larger crowds climb a ladder: 1, 3, 10, 30, 100…                                            |
| A new contributor      | Two notes, from their own side of the star                                                                                                  |
| A major release        | A gong                                                                                                                                      |
| Forty thousand commits | The core falls in, everything goes quiet for an instant, and the star explodes. A black hole takes the bass, as loud as the project is busy |
| The end of a project   | The heartbeat of a pulsar, or the glass of a white dwarf                                                                                    |

What is real in it:

- Everything is tuned to **B flat**, the note of the black hole in the Perseus cluster. NASA's Chandra telescope [saw its sound waves](https://chandra.harvard.edu/press/03_releases/press_090903.html) cross the gas around it in 2003, 57 octaves below the middle of a piano.
- The pulsar beats like PSR B0329+54, every 0.714 seconds, and its beam sweeps past on the first of four beats, on screen as in your ears.
- Two black holes that merge chirp as they did for LIGO in 2015: their note climbs as (t₀ − t)^(−3/8), as general relativity says, only slower.
- Space carries no sound, of course. Everything else is a film score.

## From a GitHub account to a single file

| [Galaxy](https://harkham.github.io/main-sequence/?galaxy=harkham&demo)                                                                      | [Code map](https://harkham.github.io/main-sequence/?map=harkham/main-sequence)                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Nine public repositories in the galaxy of @harkham](../assets/galaxy.jpg)](https://harkham.github.io/main-sequence/?galaxy=harkham&demo) | [![Folders and files at the root of Main Sequence](../assets/code-map.jpg)](https://harkham.github.io/main-sequence/?map=harkham/main-sequence) |

1. Enter a GitHub username or organization. The film visits up to nine repositories in order of creation: the first, the newest, and between them those with the most stars and the longest work. The others light up along the way. Beside each star, its GitHub stars are counted first: each one is a point of light that lands in orbit when the counter reaches it, and crowds form rings, one after the other. Then its whole life goes by in about six seconds, with a running commit count and the spectrum of the repository view. Meteor trails follow the same clock as the count. Dust gathers around new planets, major releases send out waves and the largest black holes stretch and swallow planets. The film lingers on the weeks with commits, so you can watch a young project gain mass and change colour. If GitHub does not send the commits in time, the star gets a portrait drawn from its dates instead. Pause or scrub at any time, and click a star to open it. In the last shot, a path of light joins the visited stars in order.
2. Select **Explore galaxy** for the searchable map. Colour shows the main language and size reflects GitHub stars. **Play account story** takes you back to the film.
3. Click a star or a repository name to play its **Commit history**. To explore the default branch instead, choose **Code map** above the galaxy first. Folders are planets and files are moons. Larger bodies hold more bytes.
4. Pick a planet and choose **Open folder**. Try [the shaders in this project](https://harkham.github.io/main-sequence/?map=harkham/main-sequence&path=src%2Frender), select `star.ts`, then open the file on GitHub. **Copy link** shares the current folder or account.

The flight starts at the star you chose. **Skip flight** keeps the request running. **Cancel** brings you back to your starting point while GitHub is still working. Select **Galaxy** to fly back. The app skips the flight when your device requests reduced motion.

The maps work without WebGL. Each page shows up to 12 repositories or 24 folders and files. Filter the list to find a name across all loaded pages.

## Repository studio

Open a repository and choose **Studio ↗** beside its owner. The three previews on the home page play Linux and Atom or put React and Svelte in orbit together. All three use recorded histories and require no GitHub API calls.

- **Compare** puts two projects in orbit around their common centre of mass. Try React with Linux. Drag the shared slider to compare the same fraction of each story, or press **Play both**. The dates can differ. **Collide** lets them fall into each other in an 18-second film that you can scrub. **Reset orbits** restores the pair.
- **Cinema** follows the star with a moving camera and slows down supernovas. The controls fade as you watch. **Record 9:16** records from the current frame to the end or until you choose **Stop & save**. The browser crops the scene, adds captions and saves a 720 × 1280 WebM or MP4 locally, with the sound if it is on. This needs WebGL 2, canvas capture and MediaRecorder. Frame rate depends on the device.
- **Planets** visits the most active contributors. Click a planet in the regular view or select a name in Studio. The login seeds the terrain and ring tilt, and the number of commits sets its relative size. **Visit galaxy** opens the contributor’s public projects.
- **Future** appends up to fifty years of hypothetical weekly activity to a copy of the snapshot. Set the rate to zero to see the star run out of fuel. Closing the tool restores the original history.
- **Behind the scenes** exposes the live frame rate, draw calls, rendered points, mesh and individual effects. Move a ray past the horizon in a cross-section of the black-hole shader and explore the GLSL source.
- **Story** exports an illustrated SVG and copies a summary with the original repository view’s link. The longest silence counts only whole inactive weeks between two active weeks.

Meteor trails reconstruct activity from weekly totals. Busy weeks are bundled to bound the number of particles, so the trails do not identify individual commits or their exact times. The recorded highlights include expanding waves for major releases and expanding shells for rewrites. The planet portraits, collision outcomes and future scenarios are artistic simulations.

### When two projects collide

[![Linux tears React apart, two black holes about to merge, and a supernova](../assets/collisions.jpg)](https://harkham.github.io/main-sequence/?repo=torvalds/linux)

What happens depends on what both projects have become, and on their commits put together:

| The pair                                 | The encounter                                                                               | Try              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------- |
| Two stars, under 40,000 commits together | They share one envelope, then burst into two lobes and a ring. A heavier star is left       | React × Svelte   |
| Two stars, or a star and a pulsar, above | The merged star cannot hold itself up: supernova, then black hole                           | React × Atom     |
| Two pulsars                              | A kilonova, golden around the waist, with two jets                                          | AngularJS × Atom |
| A star and a black hole                  | The star is drawn into a thread that feeds the disc                                         | Linux × React    |
| Two black holes                          | Nothing burns. The two shadows merge, and gravitational waves bend the picture on their way | Linux × VS Code  |

## What is true, and what is not

One law is invented: the one that turns commits into mass. From there, the physics is simplified but real.

- Temperature, size and brightness follow the scaling laws of real stars (T ∝ M^0.5, R ∝ M^0.8, Stefan-Boltzmann).
- Colours are those of a black body, only more vivid. White is the white of Vega, as for astronomers, and not the white of a screen. Otherwise the Sun would not be yellow.
- The limits between the three endings are the real ones: 8 and about 20 solar masses.
- A black hole gains the mass that falls in, and its radius follows: 2.95 km for each Sun. On screen it grows with the cube root, or the small ones would be invisible. The size written beside it is the real one.
- The blast of a supernova slows down as it sweeps up matter, r ∝ t^0.4.
- Around the black hole, every pixel follows a ray of light through curved space. Nobody drew the far side of the disc above the shadow, or the thin ring inside it: they come out of the equation. The shadow is within 1% of its exact size.
- In a collision, the orbits shrink as they do when two bodies lose energy, which draws a logarithmic spiral. Two stars about to touch share a surface of equal gravity, solved for each vertex: that is what turns them into drops, then into a peanut.
- A star that passes behind a black hole appears twice, or as a ring. The same rays draw the discs, the star and the thread it becomes, so the bending needs no special case. Around two holes there is no exact solution: their pulls are added, which is a good approximation, except right between them.
- The collisions themselves never happened, and they last 18 seconds instead of thousands of years.

Sizes are squeezed so that a dwarf and a supergiant both fit on the screen, and planets are far too big.

## Under the hood

There is no server: the browser asks GitHub, and computes everything. It is written in TypeScript, with React for the interface, and Three.js with hand-written shaders for the sky.

```mermaid
flowchart LR
  github["GitHub API"] -->|web worker| history["History<br>a few kB"]
  github -->|tree in a web worker| folders["Code map"]
  github -->|public repositories| galaxy["Galaxy"]
  galaxy -->|creation and last push| film["Account film<br>Three.js, GLSL"]
  demo["Recorded account"] --> galaxy
  recorded["Recorded stars"] --> history
  history --> state["stateAt(life, seconds)<br>pure function"]
  state --> engine["3D view<br>Three.js, GLSL"]
  state --> ui["Text, timeline, atlas<br>React"]
  state --> card["SVG card"]
  state --> score["Score<br>pure function"]
  score --> sound["Sound<br>Web Audio"]
```

- **The simulation is a pure function of time.** `stateAt(life, seconds)` describes the star at any moment, and keeps no memory. The timeline can jump anywhere, and the 3D view, the text, the atlas and the card can never disagree. It also makes tests simple: they look for impossible stars in random histories.
- **Large repositories do not freeze the page.** GitHub's statistics for Linux weigh 72 MB. A web worker turns them into 14 kB.
- **Maps load independently.** A galaxy fetches up to 100 repositories at a time. A worker renders the spiral arms once per account from a seed based on its name. The stars stay in place as the dust moves behind them. The film fetches every page and identifies a partial result if GitHub interrupts the load. The code map reads paths and sizes from the [Git tree](https://docs.github.com/en/rest/git/trees#get-a-tree) without fetching file contents. When GitHub truncates a tree, the app requests one level and measures folders as you open them.
- **The film is a pure function of time too.** `plotJourney` gives the position, the lens and the roll of the camera at any second, so the timeline can jump anywhere. Tests fly the whole route and check that the camera never cuts nor enters a star. Only the star in the foreground is drawn in full, with the shaders of the repository view. It stays at the origin while a galaxy of 62,000 particles and ray-marched dust moves around it.
- **The film does not wait for commit statistics.** It starts with the list of repositories, and reads the commits of the stars it will visit while the camera dives. `replayAt` then fits a life into one visit. An answer that arrives late never changes a star on screen. When you open a star from a live account, the app reuses its repository details and any statistics already in flight.
- **The sound is a pure function of time as well.** `lifeMix` and `lifeCues` say what a star should sound like at any second, so you can drag the timeline into the middle of an explosion and hear the middle of an explosion. The instruments come from a small synthesiser in plain TypeScript: spectra turned into endless loops by a Fourier transform, struck plates and bars solved mode by mode, and a computed reverberation. As there is no browser in it, unit tests measure each instrument: its level, its pitch, its seams, and that it never clicks.
- **A 3D flight connects the views.** A perspective camera follows a curved path through 4,200 stars and clouds of dust. Canvas draws their projections, including the other repositories at their positions on the map. The Three.js camera takes over for the final approach to the nebula. Playback waits until arrival.
- **Gas is ray-marched, and still fluid.** All the shaders share one small 3D noise texture, gas is drawn at a lower resolution, and the engine trades pixels for frames when a graphics card cannot keep up. It measures scenes with and without gas separately, so a slow nebula does not blur the next star.
- **It does not depend on the show.** Without WebGL, the timeline and the text still work. Everything works from the keyboard, and reduced motion is respected. Browser tests check all of this, with an accessibility audit.

| Folder       | What is inside                                                        |
| ------------ | --------------------------------------------------------------------- |
| `src/core`   | The physics, the life of a star, its story. No browser, no dependency |
| `src/github` | Requests, aggregation, recorded stars                                 |
| `src/render` | The engine and its shaders                                            |
| `src/audio`  | The instruments, the harmony and the mixing desk                      |
| `src/ui`     | The interface                                                         |

## GitHub API usage

The browser connects directly to GitHub. [GitHub limits anonymous REST requests](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#primary-rate-limit-for-unauthenticated-users) to **60 per hour per public IP address**. People on the same office network can share a quota. Visitors on different public IPs have separate quotas.

| Action                                                                        | Typical API requests                                                         |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Play the recorded demo, open its Main Sequence star or browse the Atlas stars | 0                                                                            |
| Play the film of a live account                                               | 1 per 100 public repositories, plus 1 or 2 for each of the 9 stars it visits |
| Open a new star directly                                                      | 5                                                                            |
| Open a star from a live account                                               | 4, or 3 if contributor statistics are ready in the browser                   |
| Read a code map                                                               | 1 for a complete tree, more if GitHub truncates it                           |

The film and the map share a budget of 22 previews per hour, including at most 18 for the film. The map can prepare a project on hover or keyboard focus. Previews only request contributor statistics and stop when GitHub reports 20 or fewer requests remaining. If GitHub is still counting the commits of a star, the film asks once more. Only opening a star retries further.

With browser storage enabled, the budget survives reloads. The app caches repository histories, the commits read for a film, and the last complete account of up to 1,000 repositories for 24 hours. If GitHub reports an exhausted quota, the app remembers the reset time. Cached results, the [recorded account](https://harkham.github.io/main-sequence/?profile=harkham&demo) and the Atlas remain available. Other uncached histories and code maps need GitHub.

## Data limits

- GitHub only dates the commits of the 100 to 500 busiest people. Main Sequence assumes that the others kept the same rhythm. In most projects they are a small part, but in Linux they are more than half.
- From 10,000 commits, GitHub no longer counts lines, so these stars have no novae.
