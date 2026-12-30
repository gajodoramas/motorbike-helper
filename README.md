# srv125-garage

Interactive 3D teardown of my motorcycle, a QJMotor SRV 125: 130 parts and 162 fasteners you can explode, remove, X-ray and search, in English or Spanish.

I made it to get to know my motorcycle a little better, so that I can learn to maintain and repair it.

**Demo: https://gajodoramas.github.io/srv125-garage/**

> [!WARNING]
> This project is made by AI (Claude, by Anthropic): the code, the 3D model and the texts. It may contain mistakes and comes with no liability of any kind. Do not use it as a workshop manual.

## Run it

Double click `src/index.html`. No server or installation needed.

The 3D model (`src/model.js`) is stored in [Git LFS](https://git-lfs.com), so install it before cloning. If you already cloned, run `git lfs pull`.

Tests: `node --test`

## Sources

Technical data comes mostly from the official QJMotor owner's manuals, the rest from the motorcycle press and general mechanical knowledge. The 3D model is approximate, not an official CAD.

Unofficial project, not affiliated with QJMotor. Uses [three.js](https://threejs.org) and [Draco](https://github.com/google/draco), see [licenses](src/LICENSES.txt).
