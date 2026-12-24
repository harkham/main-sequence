# Main Sequence

**Your GitHub account, as a space film.** Enter a username. The camera dives into a galaxy and watches your repositories ignite one after the other, in the order you created them.

[![The camera dives into the galaxy of @harkham, brushes past its first stars as they ignite, then pulls back to show all nine](assets/profile.webp)](https://harkham.github.io/main-sequence/?profile=harkham&demo)

**[Play the whole film](https://harkham.github.io/main-sequence/?profile=harkham&demo)**, with the sound on if you can · **[Try your own account](https://harkham.github.io/main-sequence/)**

## A repository becomes a star

Commits are its mass and its fuel, contributors are its planets, and GitHub stars gather in rings around it. When the commits stop, it dies as its mass decides: a white dwarf, a pulsar or a black hole.

[![Atom ignites, burns blue, expands into a red giant and leaves a pulsar](assets/life.webp)](https://harkham.github.io/main-sequence/?repo=atom/atom)

**[Replay Atom’s life](https://harkham.github.io/main-sequence/?repo=atom/atom)**, or paste any `owner/name`.

Astronomers call _main sequence_ the long, steady part of a star's life, when it burns its fuel. In a repository, `main` is a sequence of commits. Here, they are the same thing.

## What is inside

- **A black hole computed for every pixel, in real time.** Each ray of light follows curved space. Nobody drew the far side of the disc above the shadow: it comes out of the equation. [See how big Linux is](https://harkham.github.io/main-sequence/?repo=torvalds/linux).
- **A simulation exact at any instant.** The state of a star is a pure function of time. Drag the timeline anywhere: the picture, the text and the sound can never disagree.
- **A soundtrack without a single audio file.** Every instrument is an equation. The commits play the tune, and it is tuned to the note of a real black hole.
- **Tests that look for trouble.** They throw random histories at the simulation, fly the camera along its whole route, listen for clicks in the sound, and audit accessibility in a real browser.

It is written in TypeScript, with React, Three.js, hand-written GLSL and Web Audio. There is no server: your browser asks GitHub, and computes everything.

[![Linux tears React apart, two black holes about to merge, and a supernova](assets/collisions.jpg)](https://harkham.github.io/main-sequence/?repo=torvalds/linux)

You can also let two projects collide, explore your folders as planets, or look ten years ahead. **[How it all works](docs/how-it-works.md)** has the physics, what is true and what is not, and the limits of the GitHub API.

## Run it

```sh
pnpm install   # with Node 22.18 or later
pnpm dev
```

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
