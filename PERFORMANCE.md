# Renderer decisions and measurements

This is the historical WebGPU rewrite comparison. See [the later incremental edit investigation](PROFILING.md) for current measurements.

## Why change the renderer

The starting workspace built and sorted transparent squares on the CPU on every camera change. With 2,048 transparent voxels the baseline spent 23.6 ms just preparing and submitting a median frame in the final comparison. The older WebGPU branch at 273ce96 contains the intended compute stages, but its entry point, unfinished placement handler and missing shader dependencies prevent an equivalent timing run.

The editor now uses the original tesseract corner indices and both cell windings. A GPU compute pass culls squares and collects indices for two indirect triangle-strip draws. The CPU only rebuilds adjacency on edits. Each voxel uses 48 bytes of input and reserves up to 192 bytes of instance storage before capacity rounding. Batches respect dispatch and storage binding limits. Removing 16-bit indexing removes the reason for a fixed build cap.

CPU neighbor lookup initially built 32 string keys per voxel. Later full uploads took about 35–42 ms at 2,048 voxels. The current code uses 16 undirected lookups per voxel, checks all four coordinates on hash collisions and tracks both occupancy and ownership in the existing CPU record. The 32 GPU flags encode eight axial neighbors and 24 diagonal relationships. An axial neighbor suppresses a flat seam. A diagonal neighbor can turn that seam into a concave ridge, where only exposed cells contribute. For diagonal-only contact, higher opacity takes precedence, then lower lexicographic position. Invisible placements never occlude, and glass leaves the opaque boundary intact. A whole-build depth check skips compute and drawing after an empty frame has already cleared the scene.

Opaque surfaces write depth. Transparent surfaces test against that depth, accumulate weighted color and multiply transmission per pixel. The resolve pass uses the resulting opacity. This avoids face-center sort changes and double blending shared squares. Weighted color is an approximation for overlapping colors, especially at high opacity. It does not reproduce exact sorted source-over compositing. The original sort experiments are retained for comparison. A global face sort cannot express different front-to-back orders at different pixels of intersecting faces.

## Reproduce

Run the included test/benchmark.html on each server separately in the same WebGPU browser. The baseline package contains the pre-change renderer with its device exposed to the harness for queue timing. Use the same browser and GPU, leave the tab visible, avoid concurrent GPU-heavy work and repeat runs in both orders.

Both versions rendered to an 800 × 450 backing buffer. Each workload has five warmups and 30 measured frames at successive XY angles spaced by 0.01 radians. The grid is 8 × 8 × 8 with additional W slices. The edit workload alternates between the full array and one fewer voxel. The off-screen workload shifts W by 500. The timer starts before camera construction and ends after queue.onSubmittedWorkDone(). It includes CPU submission and waiting for the queue. It excludes the HUD, browser presentation, reading files and the editor's Map-to-array copy. These are renderer measurements on this machine, not FPS guarantees.

## Final comparison

All values are milliseconds. Baseline is the runnable implementation immediately before this revision.

| 2,048 voxels | CPU median before / after | Completed median before / after | Completed p95 before / after |
|---|---:|---:|---:|
| Opaque | 2.7 / 0.2 | 6.1 / 4.0 | 7.8 / 6.2 |
| Mixed | 9.8 / 0.3 | 13.5 / 4.9 | 20.6 / 8.1 |
| Transparent | 23.6 / 0.3 | 27.1 / 4.6 | 44.9 / 10.5 |
| Outside view | 0.2 / 0.1 | 4.0 / 0.2 | 4.9 / 0.7 |
| Repeated edits | 10.9 / 3.2 | 14.2 / 6.8 | 19.3 / 9.4 |

There is real run-to-run variation. Earlier baseline mixed medians ranged from 14.9 to 23.4 ms. The first opaque frame took 33.8 ms in the final build versus 29.0 ms in the baseline. The first off-screen upload also cost more, 7.0 versus 4.1 ms. Subsequent fully rejected frames skip submission after clearing. The change primarily benefits sustained movement and transparency.

| 10,000 voxels | First frame | CPU median | Completed median | Completed p95 |
|---|---:|---:|---:|---:|
| Opaque | 97.2 | 0.2 | 4.3 | 8.5 |
| Mixed | 51.0 | 0.2 | 4.2 | 5.6 |
| Transparent | 47.9 | 0.2 | 4.4 | 6.5 |
| Outside view | 29.0 | 0.1 or less | 0.2 | 0.8 |
| Repeated edits | 13.9 | 11.6 | 16.4 | 19.6 |

The larger grid extends along W, so some additional geometry is clipped. The starting workspace rejects that size. The main remaining cost is rebuilding the complete neighbor map for an edit.

## Preservation

The slider drawing, drag, snapping and stepped color functions come from d906e72. The historical comparison ran from a scratch copy with the missing hypervoxel export restored. Correcting the swapped 5D inverse entries in that copy reproduced the new default silhouette, apart from rasterization differences. The original projection denominator is retained, with separate WebGPU depth and near clipping. The orthogonal shear is centered on the focus plane. Three canvases keep the guides behind WebGPU and the original 2D HUD above it, at the historical CSS pixel resolution.

Controls and file selection live in Controls.js. GameState.js owns the editable state and accepts file-like reads without importing the UI. A failed device stops input, invalidates old callbacks and pending reads, and retries initialization once. Persistent failure leaves editing disabled. The historical renderer and GPU-owned Canvas exports are preserved in the original source archive, not presented as interchangeable live APIs.
