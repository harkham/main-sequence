# Main Sequence

**Your GitHub account, as a space film.** Enter a username. The camera dives into a galaxy and watches your repositories ignite one after the other, in the order you created them.

[![Adjusting the volume as the camera dives into @harkham’s galaxy. A project with four commits is still a cloud of dust. The camera pulls back to show all nine repositories](assets/profile.webp)](https://harkham.github.io/main-sequence/?profile=harkham&demo)

**[Watch the demo with sound · 37 s, MP4](assets/demo.mp4)** · [Play the full account film](https://harkham.github.io/main-sequence/?profile=harkham&demo) · [Try your own account](https://harkham.github.io/main-sequence/)

## A repository becomes a star

Watch the commit counter as the dust spirals inward. Each commit adds matter until the core lights up. That takes five commits: a smaller project stays a cloud of dust. The contributors become planets and GitHub stars gather in rings. When the commits stop, the star’s mass determines what remains — a white dwarf, a pulsar or a black hole.

[![Atom’s first commits gather into a star. It grows into a red supergiant, loses its rings in a supernova and leaves a spinning pulsar.](assets/life.webp)](https://harkham.github.io/main-sequence/?repo=atom/atom)

**[Replay Atom’s life](https://harkham.github.io/main-sequence/?repo=atom/atom)**. Press `M` and listen for a short burst each time the pulsar’s beam sweeps past.

Astronomers call _main sequence_ the long, steady part of a star's life, when it burns its fuel. In a repository, `main` is a sequence of commits. Here, they are the same thing.

## What is inside

- **A black hole computed for every pixel, in real time.** Each ray of light follows curved space. Nobody drew the far side of the disc above the shadow: it comes out of the equation. [See how big Linux is](https://harkham.github.io/main-sequence/?repo=torvalds/linux).
- **A simulation exact at any instant.** The state of a star is a pure function of time. Drag the timeline anywhere: the picture, the text and the sound can never disagree.
- **Sound computed in the browser.** Commits stir the surface of the star. Its rumble deepens as it expands. When two black holes merge, you hear a rising chirp modelled on [LIGO’s first detection](docs/how-it-works.md#what-it-sounds-like).
- **Tests that look for trouble.** They throw random histories at the simulation, fly the camera along its whole route, listen for clicks in the sound, and audit accessibility in a real browser.

It is written in TypeScript, with React, Three.js, hand-written GLSL and Web Audio. There is no server: your browser asks GitHub, and computes everything.

[![Linux tears React apart, two black holes about to merge, and a supernova](assets/collisions.jpg)](https://harkham.github.io/main-sequence/?repo=torvalds/linux)

You can also let two projects collide or duel in orbit, explore your folders as planets, or look ten years ahead. **[How it all works](docs/how-it-works.md)** has the physics, what is true and what is not, and the limits of the GitHub API.

## Run it

```sh
pnpm install   # with Node 22.18 or later
pnpm dev
```

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
