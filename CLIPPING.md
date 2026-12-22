# 4D clipping and performance

Press 5 to toggle the six intermediate side planes. Clipping starts enabled. A faint white wireframe traces the boundary, following the 3D camera even when the HUD is hidden. This is a local display preference, so loading a build leaves it alone. Save files are unchanged. The original depth limits and final 3D camera remain active in both modes.

## What is clipped

The existing 4D lens produces homogeneous coordinates q before the 3D camera. I used the normalized cube with x, y and z each in [-1, 1] after division. The six signed distances are q.w plus or minus each of q.x, q.y and q.z. Computing them before division keeps intersections well defined. The camera's shear and focus-plane offset also apply in orthogonal mode. Guides, labels and the 4D cursor follow the same planes. The separate 3D axes and HUD remain in their original spaces.

Where available, WebGPU clips triangles with six user clip distances. The six distances and final clip coordinates are affine in the same camera-relative point, so one rasterizer can trim both volumes. The portable path uses perspective-correct interpolation and rejects fragments outside the same planes. It does not generate split geometry. See the [WGSL clip distance specification](https://www.w3.org/TR/WGSL/#builtin-values-clip_distances).

A conservative CPU interval test rejects whole builds beyond any side before dispatch. The first empty frame clears the previous image. Subsequent empty frames skip submission. Overlapping bounds go to the GPU. The test includes slack for floating-point roundoff. The renderer's original shared-face ownership, transparency and near/far handling are unchanged.

## Image checks

The comparison uses 16 scenes at 800 by 450, with 144 voxels, all four projection combinations, distances 2 and 0.85, and solid or translucent colors. Covered pixels are counted across frames where either image had nonzero alpha.

- The trial moving all eight planes to native clipping changed 1,954 pixels by more than three channel levels with side clipping off. I kept the prior depth checks and moved only the new sides into hardware.
- Final off versus previous renderer had zero such differences among 5,587,304 covered pixels. Maximum channel difference was one in the final run, also observed comparing the original to itself.
- Final on versus forced portable had 484 such differences among 4,045,319 covered pixels (0.012%). All were within two pixels of an alpha transition in at least one image. A sample at an edge can switch between fully covered and uncovered. This is not a bit-exact guarantee across GPUs.
- Both paths passed the independent CPU polygon clipping checks for three partially visible translucent placements, along with slider, placement, projection, large-coordinate and device recovery tests. The in-bounds opaque reference was pixel-identical with clipping on and off. The browser tested both paths on one adapter.

## Measurements

Same machine and browser, 10,000 voxels at 800 by 450. The camera moves through the same angles for each implementation. Each run starts with five warmups. Values are medians in milliseconds through GPU queue completion. They exclude HUD, presentation and input latency. The camera runs use 30 samples and the edit and lateral runs use 60. Ranges show two separate runs. The first frame, which includes uploads and initialization, is excluded.

| Workload | Previous | Final clipping on |
|---|---:|---:|
| Opaque | 3.9–4.0 | 4.0–4.1 |
| Mixed | 4.0–4.1 | 4.1 |
| Transparent | 4.1–5.4 | 4.0–4.2 |
| Outside depth range | 0.2 | 0.2 |
| Local edits | 4.1 | 4.1 |
| Scattered edits | 4.2 | 4.1 |

Scattered edit p95 was 5.4 ms before and 6.0 ms after in one run. There is no clear general frame-time improvement. For an entirely lateral build, six-plane clipping alone took 4.0–4.1 ms, falling to 0.2 ms with the interval test. The previous editor took 3.7 ms in that scenario.

GPU timestamp queries on 50 samples measured transparent accumulation at 1.84 ms before and 0.52 ms with six hardware planes. With the closer camera it was 2.03 and 0.33 ms. The new volume removes overdraw as well as visible geometry. This gain depends on the scene. Two per-square compute tests, before projection and after face ownership, did not consistently improve completion time. Neither ships.

## Reproduction

Use npm run dev for the editor. Run /test/browser.html, /test/benchmark.html?size=10000 and /test/edits.html?size=10000. For the optional comparison archive, extract and run node dev-server.mjs with a different PORT. Open /compare.html. Compare /old/test/benchmark.html?size=10000 with /final/test/benchmark.html?size=10000. Use the same paths with edits.html for placement. The comparison fixture reports coverage, differing pixels, differences over three levels, maximum difference and differences over three away from edges.

For pass timings use /six/test/time.html with timestamp-query support. Replace six with old, native (eight planes), portable, early or late. Compare /six/test/outside.html with /bounds/test/outside.html for lateral rejection. Use /fallback/test/browser.html for the portable regression suite. Experimental versions are isolated from the editor.
