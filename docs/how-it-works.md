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

Open a repository and watch the first 2.5 seconds. Dust drifts, spirals inward and forms a glowing core. The bright trails carry the first week’s commits. The counter rises as they land. GitHub gives us weekly totals, so we spread those arrivals evenly and group them into at most 36 trails. The finer dust shows the motion of the cloud.

It takes **five commits** to light a star. With one to four, the dust stays in suspension: it gets denser with each commit, and every one of them remains visible as a brighter grain. The fifth makes the cloud fall in, whether it comes in the first week or years later. [The first version of this project](https://harkham.github.io/main-sequence/?repo=harkham/main-sequence&demo) had four commits, so it is still a cloud. A cloud that gets no more commits never burns, so it has no ending either.

| In the repository                                           | In the sky                                                                                                                                   |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| All its commits                                             | Its mass. A hundred commits weigh one Sun                                                                                                    |
| The pace of commits, compared with the project's own record | Its fuel. At full pace the star is hot, blue and compact. When commits slow down, it swells into a red giant                                 |
| The nine busiest people                                     | Its planets, in order of arrival, with their names beside them. Point at one, in the sky or in the row beside their number, to see who it is |
| 30% of the code deleted in one week                         | A nova                                                                                                                                       |
| The main language                                           | The colour of the cloud it is born in                                                                                                        |
| Each GitHub star                                            | A golden point of light. Past a hundred they form rings, one more per tenfold. They never change the mass                                    |
| An archive, or a year without a commit                      | The end of the fuel, and of the star                                                                                                         |

As in the real sky, the ending depends on the mass:

| Commits         | What remains                     | For example       |
| --------------- | -------------------------------- | ----------------- |
| Under 5         | A cloud of dust, never lit       | Main Sequence 0.1 |
| 5 to 6,400      | A white dwarf, in a shell of gas | left-pad, request |
| 6,400 to 40,000 | A pulsar, after a supernova      | Atom, AngularJS   |

The heaviest projects do not wait for the end. At 40,000 commits a star cannot hold itself up any more: it explodes while people still work on it, and becomes a black hole. Every new commit falls in and makes it grow, without a limit. Its disc of gas shines with the pace of the project. If commits stop, the light goes out.

VS Code collapsed in 2019 and three.js in 2022. [Linux](https://harkham.github.io/main-sequence/?repo=torvalds/linux) did in 2007, and is now 650 km across, 16 times wider than at its birth. The bigger ones pull on the page and swallow it during the playback, planets included: a few letters for VS Code, everything for Linux. What falls is drawn out into threads, because its near side falls faster than its far side. A button brings the page back, and nothing moves if your device asks for reduced motion.

The bar under the star is the whole life of the project, drawn as a spectrum: one line for each week of commits. Playback speeds up when nothing new happens, and slows down before the next event. The _Atlas_ places every star on a Hertzsprung-Russell diagram, the chart astronomers use to compare real ones.

**Share**, among the tools above the star, makes a card to post. Its **SVG for a README** button exports a smaller portrait for your own README, and so does `pnpm card owner/name > star.svg`:

|                                                                                                                     |                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [![Svelte is a blue giant](../assets/svelte.svg)](https://harkham.github.io/main-sequence/?repo=sveltejs/svelte)    | [![Atom is a pulsar](../assets/atom.svg)](https://harkham.github.io/main-sequence/?repo=atom/atom)                               |
| [![Request is a white dwarf](../assets/request.svg)](https://harkham.github.io/main-sequence/?repo=request/request) | [![Linux is a black hole, and still growing](../assets/linux.svg)](https://harkham.github.io/main-sequence/?repo=torvalds/linux) |

## What it sounds like

The sound is on by default. Browsers keep a page silent until you interact with it, so it starts with your first click or key press. The speaker button or `M` turns it off, and the slider under the speaker sets the volume. Your browser remembers both. Studio recordings use the full mix when sound is on.

This is a sonification. Your browser turns the simulated data into sound, much as scientists make [solar vibrations audible](https://science.nasa.gov/svs/sounds-of-the-sun/). Sound cannot travel through a vacuum. The wind, fly-bys and explosions are artistic choices.

| In the simulation     | What you hear                                                              |
| --------------------- | -------------------------------------------------------------------------- |
| Dust gathers          | A low rumble builds until a short pulse marks ignition.                    |
| A star grows          | Its surface rumbles more slowly as gravity at the surface falls.           |
| A busy week           | The rumble gets louder and brighter.                                       |
| GitHub stars gather   | A rush of air builds. Each completed ring lands with a soft thud.          |
| A contributor arrives | Their planet sweeps across the stereo field.                               |
| A major release       | A slow pressure wave spreads out.                                          |
| The core collapses    | The sound narrows to the centre, cuts out briefly and bursts on the flash. |
| A black hole feeds    | The gas grows louder as commits arrive. The sound fades with the disc.     |

Three astronomical observations shape the mix.

- **Stars.** For [solar-like oscillations](https://www.aanda.org/articles/aa/pdf/2014/10/aa24313-14.pdf), the frequency of maximum power scales roughly with surface gravity divided by the square root of temperature. We apply that trend to the simulated stars and compress the range for playback.
- **Pulsars.** The beam sweeps past once every 0.7145 seconds at normal speed. The burst has a strong centre and two weaker shoulders. Their timing follows the [13 cm radio profile of PSR B0329+54](https://arxiv.org/abs/1802.03710). The strengths vary from turn to turn.
- **Black hole mergers.** A six-second chirp rises from 35 Hz to about 150 Hz at merger. It settles near 250 Hz and quickly fades. The frequencies approximate [GW150914](https://dcc.ligo.org/public/0123/G1600220/010/GW150914-FactSheet.pdf), with time stretched for the animation. The sound of gas returns as the new disc forms.

## From a GitHub account to a single file

| [Galaxy](https://harkham.github.io/main-sequence/?galaxy=harkham&demo)                                                                      | [Code map](https://harkham.github.io/main-sequence/?map=harkham/main-sequence)                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Nine public repositories in the galaxy of @harkham](../assets/galaxy.jpg)](https://harkham.github.io/main-sequence/?galaxy=harkham&demo) | [![Folders and files at the root of Main Sequence](../assets/code-map.jpg)](https://harkham.github.io/main-sequence/?map=harkham/main-sequence) |

1. Enter a GitHub username or organization. The film visits the ten repositories with the most GitHub stars, in order of creation. Between equals, your own work comes before forks, then the longest work. The others light up along the way. Beside each star, its GitHub stars are counted first: each one is a point of light that lands in orbit when the counter reaches it, and crowds form rings, one after the other. Then its whole life goes by in about four seconds, or six with an ending, with a running commit count, the spectrum of the repository view and a sentence that says why the star thrives, swells or dies. Meteor trails follow the same clock as the count. Dust gathers around new planets, major releases send out waves and the largest black holes stretch and swallow planets. The film lingers on the weeks with commits, so you can watch a young project gain mass and change colour. A project with fewer than five commits stays a cloud. If GitHub does not send the commits in time, the star gets a portrait drawn from its dates instead. Pause or scrub at any time, and click a star to open it. In the last shot, a path of light joins the visited stars in order.
2. Select **Explore galaxy** for the searchable map of every public repository. The twelve largest show their name, and the others when you point at them. Colour shows the main language and size reflects GitHub stars. **Play account story** takes you back to the film.
3. Click a star or a repository name to play its **Commit history**. To explore the default branch instead, choose **Code map** above the galaxy first. Folders are planets and files are moons. Larger bodies hold more bytes.
4. Pick a planet and choose **Open folder**. Try [the shaders in this project](https://harkham.github.io/main-sequence/?map=harkham/main-sequence&path=src%2Frender), select `star.ts`, then open the file on GitHub. **Copy link** shares the current folder or account.

The flight starts at the star you chose. **Skip flight** keeps the request running. **Cancel** brings you back to your starting point while GitHub is still working. Select **Galaxy** to fly back. The app skips the flight when your device requests reduced motion.

The maps work without WebGL. Each page shows up to 12 repositories or 24 folders and files. Filter the list to find a name across all loaded pages.

## Repository studio

Open a repository and choose a tool above its star, or above its name on a phone. From the home page you can also play Linux or Atom, or choose **Collide** or **Duel** for two repositories. Try React and Svelte or change either field. The stars of the atlas use recorded histories and require no GitHub API calls.

- **Compare** puts two projects in orbit around their common centre of mass. It starts with the star you were watching, and both fields can be changed. Try React with Linux. Drag the shared slider to compare the same fraction of each story, or press **Play both**. The dates can differ. Both need at least five commits, because a cloud has no surface to collide with. **Collide** lets them fall into each other in an 18-second film that you can scrub. **Reset orbits** restores the pair.
- **Duel** in Compare lets the commits decide which star swallows the other. For 28 seconds both stars live through the same weeks, up to 154 of them, in a spiral that gets closer and faster. Each commit adds to the pull of its star and weighs half as much 13 weeks later. The star that pulls harder swells, takes gas from the other one and stays near the middle. The bar shows how the pull is shared at that moment, and the text next to it explains each change of leader with the commits and the releases of those weeks. The calendar slows down when the lead changes, and the last week can still turn everything around. The film then ends like a collision, and names the winner. The unfinished week does not count. Use the space bar to pause, the arrow keys to seek and **Reset orbits** to return to the pair. With reduced motion, press play to start.
- **Cinema** follows the star with a moving camera, in full screen and without any text, and slows down supernovas. Move the mouse to show a thin timeline, or use the space bar and the arrow keys. **Escape** leaves. The round **Record 9:16** button records from the current frame to the end or until you choose **Stop & save**. The browser crops the scene, adds counts and captions and saves a 720 × 1280 WebM or MP4 locally, with the sound if it is on, at full level whatever your volume. This needs WebGL 2, canvas capture and MediaRecorder. Frame rate depends on the device.
- **Planets** visits the most active contributors. Drag or swipe from one to the next, use the arrow keys, or pick one in the row at the bottom. Clicking a planet in the regular view starts from that one. Everyone has one planet, and always the same: living, ocean, desert, ice, lava, cratered or cloud worlds, and gas, ice or hot giants, some with rings. It is drawn from the login alone, so it follows its owner to every repository and every device without anything being stored. Only its size depends on the repository, through the number of commits. Changing your GitHub username changes your planet. **Visit galaxy** opens the contributor’s public projects.
- **Future** appends up to fifty years of hypothetical weekly activity to a copy of the snapshot. Set the rate to zero to see the star run out of fuel. Closing the tool restores the original history.
- **Share** makes a 1080 × 1350 PNG of the star as it is today. The 3D scene is photographed once, with its own camera and three times finer than usual, then the browser adds the name, the counts and the spectrum of the whole life. **Send to…** appears where the system can share files, and **Copy link** opens the same star. Without WebGL 2 the card shows a simple drawing. The longest silence counts only whole inactive weeks between two active weeks.

Meteor trails reconstruct activity from weekly totals. Busy weeks are bundled to bound the number of particles, so the trails do not identify individual commits or their exact times. The recorded highlights include expanding waves for major releases and expanding shells for rewrites. The planet portraits, collision outcomes and future scenarios are artistic simulations.

### When two projects collide

[![Linux tears React apart, two black holes about to merge, and a supernova](../assets/collisions.jpg)](https://harkham.github.io/main-sequence/?repo=torvalds/linux)

What happens depends on what both projects have become, and on their commits put together:

| The pair                                 | The encounter                                                                                        | Try              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------- |
| Two stars, under 40,000 commits together | They circle faster and faster, wind up their gas in one envelope, then burst. A heavier star is left | React × Svelte   |
| Two stars, or a star and a pulsar, above | The merged star cannot hold itself up: supernova, then black hole                                    | React × Atom     |
| Two pulsars                              | A kilonova, golden around the waist, with two jets                                                   | AngularJS × Atom |
| A star and a black hole                  | The star is drawn into a thread that feeds the disc                                                  | Linux × React    |
| Two black holes                          | Nothing burns. The two shadows merge, and gravitational waves bend the picture on their way          | Linux × VS Code  |

## What is true, and what is not

Two rules are invented: the one that turns commits into mass, and the five commits it takes to light a star. From there, the physics is simplified but real.

- Temperature, size and brightness follow the scaling laws of real stars (T ∝ M^0.5, R ∝ M^0.8, Stefan-Boltzmann).
- Colours are those of a black body, only more vivid. White is the white of Vega, as for astronomers, and not the white of a screen. Otherwise the Sun would not be yellow.
- The limits between the three endings are the real ones: 8 and about 20 solar masses.
- A black hole gains the mass that falls in, and its radius follows: 2.95 km for each Sun. On screen it grows with the cube root, or the small ones would be invisible. The size written beside it is the real one.
- The blast of a supernova slows down as it sweeps up matter, r ∝ t^0.4.
- Around the black hole, every pixel follows a ray of light through curved space. Nobody drew the far side of the disc above the shadow, or the thin ring inside it: they come out of the equation. The shadow is within 1% of its exact size.
- In a collision, the orbits shrink as they do when two bodies lose energy, which draws a logarithmic spiral. Two stars about to touch share a surface of equal gravity, solved for each vertex: that is what turns them into drops, then into a peanut.
- A star that passes behind a black hole appears twice, or as a ring. The same rays draw the discs, the star and the thread it becomes, so the bending needs no special case. Around two holes there is no exact solution: their pulls are added, which is a good approximation, except right between them.
- The collisions themselves never happened, and they last 18 seconds instead of thousands of years.
- In a duel, the pull comes from recent commits and not from the mass of the star, so a large but quiet star can lose. The commits and the dates are real. The size that a star gains with the lead is not.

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
- **Maps load independently.** A galaxy fetches every page of 100 repositories, up to 1,000 at a time. A worker renders the spiral arms once per account from a seed based on its name. The stars stay in place as the dust moves behind them. The film fetches every page and identifies a partial result if GitHub interrupts the load. The code map reads paths and sizes from the [Git tree](https://docs.github.com/en/rest/git/trees#get-a-tree) without fetching file contents. When GitHub truncates a tree, the app requests one level and measures folders as you open them.
- **The film is a pure function of time too.** `plotJourney` gives the position, the lens and the roll of the camera at any second, so the timeline can jump anywhere. Tests fly the whole route and check that the camera never cuts nor enters a star. Only the star in the foreground is drawn in full, with the shaders of the repository view. It stays at the origin while a galaxy of 62,000 particles and ray-marched dust moves around it.
- **The film does not wait for commit statistics.** It starts with the list of repositories, and reads the commits of the stars it will visit while the camera dives. `replayAt` then fits a life into one visit. An answer that arrives late never changes a star on screen. When you open a star from a live account, the app reuses its repository details and any statistics already in flight.
- **The sound follows the simulation.** `lifeMix` sets the continuous sounds and `lifeCues` schedules events. A web worker builds seamless loops and short effects, and Web Audio mixes them as the scene changes. The pulsar uses the viewing angle to keep each burst aligned with its beam. Tests measure the signal level, loop seams, burst timing and the frequency of the fading chirp.
- **A 3D flight connects the views.** A perspective camera follows a curved path through 4,200 stars and clouds of dust. Canvas draws their projections, including the other repositories at their positions on the map. The Three.js camera takes over for the final approach to the nebula. Playback waits until arrival.
- **Gas is ray-marched, and still fluid.** All the shaders share one small 3D noise texture, gas is drawn at a lower resolution, and the engine trades pixels for frames when a graphics card cannot keep up. It measures scenes with and without gas separately, so a slow nebula does not blur the next star.
- **It does not depend on the show.** Without WebGL, the timeline and the text still work. Everything works from the keyboard, and reduced motion is respected. Browser tests check all of this, with an accessibility audit.

| Folder       | What is inside                                                        |
| ------------ | --------------------------------------------------------------------- |
| `src/core`   | The physics, the life of a star, its story. No browser, no dependency |
| `src/github` | Requests, aggregation, recorded stars                                 |
| `src/render` | The engine and its shaders                                            |
| `src/audio`  | Sound synthesis, scheduling and the Web Audio mixer                   |
| `src/ui`     | The interface                                                         |

## GitHub API usage

The browser connects directly to GitHub. [GitHub limits anonymous REST requests](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#primary-rate-limit-for-unauthenticated-users) to **60 per hour per public IP address**. People on the same office network can share a quota. Visitors on different public IPs have separate quotas.

| Action                                                                        | Typical API requests                                                          |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Play the recorded demo, open its Main Sequence star or browse the Atlas stars | 0                                                                             |
| Play the film of a live account                                               | 1 per 100 public repositories, plus 1 or 2 for each of the 10 stars it visits |
| Open a new star directly                                                      | 5                                                                             |
| Open a star from a live account                                               | 4, or 3 if contributor statistics are ready in the browser                    |
| Read a code map                                                               | 1 for a complete tree, more if GitHub truncates it                            |

The film and the map share a budget of 24 previews per hour, including at most 20 for the film. The map can prepare a project on hover or keyboard focus. Previews only request contributor statistics and stop when GitHub reports 20 or fewer requests remaining. If GitHub is still counting the commits of a star, the film asks once more. Only opening a star retries further.

The search fields suggest the Atlas stars, the repositories you opened lately and those of the last account you visited without any request. Then they ask GitHub, which counts searches apart: 10 per minute, outside of the 60 per hour. A search with accounts takes two. When that limit is reached, the local suggestions remain.

With browser storage enabled, the budget survives reloads. The app caches repository histories, the commits read for a film, and the last complete account of up to 1,000 repositories for 24 hours. If GitHub reports an exhausted quota, the app remembers the reset time. Cached results, the [recorded account](https://harkham.github.io/main-sequence/?profile=harkham&demo) and the Atlas remain available. Other uncached histories and code maps need GitHub.

## Data limits

- GitHub only dates the commits of the 100 to 500 busiest people. Main Sequence assumes that the others kept the same rhythm. In most projects they are a small part, but in Linux they are more than half.
- From 10,000 commits, GitHub no longer counts lines, so these stars have no novae.
