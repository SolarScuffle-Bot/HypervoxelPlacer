# Hypervoxel Placer edit profile

The baseline is the reviewed WebGPU editor immediately before incremental edits. PERFORMANCE.md covers the earlier renderer rewrite. All values below are local measurements. Run the two versions separately on the same machine.

## Browser results

The edit fixture calls toggleHypervoxel, obtains the scene or change, builds the camera, submits the frame and waits for queue.onSubmittedWorkDone(). Each row covers five warmups followed by 60 samples. Both versions draw the same mixed-opacity 8 x 8 x 8 grid extended along W, rotating XY by 0.01 radians per sample at 800 x 450. Local edits toggle the final position. Scattered edits delete then restore positions with a stride of 137. Some W slices are clipped. CPU time ends at submission. Completion includes CPU time and GPU queue wait. Neither measures HUD, DOM events, display presentation or FPS.

| Voxels and location | CPU median before / after (ms) | Completion median before / after (ms) | Completion p95 before / after (ms) | Mean voxel bytes before / after |
|---|---:|---:|---:|---:|
| 2,048 local | 2.4 / 0.3 | 6.0 / 3.9 | 8.6 / 5.2 | 98,280 / 24,648 |
| 2,048 scattered | 2.6 / 0.3 | 6.5 / 4.1 | 9.3 / 5.3 | 98,280 / 70,678 |
| 10,000 local | 11.0 / 0.4 | 14.8 / 4.1 | 16.8 / 5.3 | 479,976 / 24,648 |
| 10,000 scattered | 10.8 / 0.7 | 14.8 / 4.3 | 18.0 / 5.2 | 479,976 / 392,017 |

Reversing the 10,000 run order gave 14.3 / 4.2 ms medians for both cases. Local p95 was 16.6 / 5.1 ms and scattered p95 was 16.0 / 5.5 ms. First frames varied widely. The scattered run's initial frame took 28.9 to 29.3 ms after versus 13.2 to 13.9 ms before. It reloads a whole scene and is excluded from steady-state results.

The older benchmark's edit row replaces the entire array, bypassing the new incremental path. At 10,000 this measured 14.0 / 13.5 ms median and 16.5 / 17.0 ms p95. Camera-only medians for opaque, mixed and transparent scenes were 4.3 / 4.1, 4.1 / 4.3 and 4.2 / 4.2 ms respectively. There is no clear camera-only gain.

## CPU investigation

Node 24 V8 Inspector sampled 400 identical toggles after 40 warmups on 10,000 voxels. In the baseline, packVoxels had 7,304 of 8,490 samples (86%). Geometry.js lines 85, 84 and 82 accounted for 1,576, 929 and 905 ticks in neighbor comparison and traversal. Snapshot copying had 678 samples and garbage collection had 305. The profiled CPU loop took 5,073 ms before and 85 ms after. The much shorter second trace has only 140 samples, 128 in edit, so precise percentages there would be misleading. GPU work is absent from these profiles.

- Reading neighbor coordinates from the packed Int32Array instead of following object references reduced dense full-pack medians from 10.2–10.8 to 7.9–9.3 ms in a separate Node trial. Sparse runs overlapped. Full packing retains collision checks.
- Single edits reuse a contiguous buffer. A scan checks positions against 81 possible local offsets. Only 32 offsets can affect ownership, represented by one bit each. The scan still costs O(n). It also computes exact bounds and detects transparency. Conditional extrema updates took about 0.15 ms median in a 10,000-voxel trial versus 0.20–0.22 with Math.min/max or 0.19–0.20 with typed bounds.
- Each batch uploads the suffix beginning at its first changed record. The full-upload control with incremental masks gave 4.4 ms local and 4.3 ms scattered median versus 4.2 and 4.4 with suffixes in the intermediate build. Most latency savings came from avoiding the rebuild. Suffixes mainly save transfer volume.
- The cache reserves 48 bytes per slot plus eight for original alpha, doubling on growth. Deletion compacts in insertion order. A load, skipped revision, renderer replacement or different source triggers a full reset. Save data remains owned by GameState. No permanent profiling hooks run in the editor.

## GPU experiments

The separate lab requests timestamp-query and resolves four pairs of timestamps after submission work is encoded. It reads them back between frames. Each pass median covers 50 samples after five warmups on 10,000 voxels. Timer quantization can report zero for a short pass. The instrumented timing is useful for comparing passes, and adds overhead to frame measurements.

Culling was about 0.07 ms. All-glass accumulation took 1.77–2.36 ms, versus about 0.07 ms in the mixed workload. Explicit cubic multiplication gave 1.70 and 2.69 ms, too variable to justify a shader change. Direct source-over blending for a single-color glass scene took 0.46–0.72 ms. It changes precision and gives order-dependent results for different colors. Neither variant ships in the editor. The original weighted blending approximation is unchanged.

## Reproduction

Run npm run dev from the project and open /test/edits.html?size=10000 or /test/edits.html?size=2048. Run node tools/profile.mjs local.cpuprofile with a fresh output name. Load the file in Chrome DevTools Performance. Run npm test and npm run check after npm ci, then run /test/browser.html.

The companion archive contains the two captured profiles and a lab directory. Run node dev-server.mjs from lab on a different PORT. Its /test/edits.html uses the previous renderer, /test/full.html the intermediate full-upload control, /test/time.html the timestamp baseline, /test/Cube.html and /test/Direct.html the experimental shaders. Direct is restricted to the provided single-color glass fixture. /test/tiny.html forces eight voxels per batch and compares incremental and rebuilt pixels through 20 removals and additions. The lab is for measurements only.

The tests compare 600 edits against complete rebuilds including bounds, unchanged prefixes, float32 alpha ties and every active byte. The browser checks cover shared faces, deletion, empty scenes, buffer growth, sliders, load races and GPU recovery. Other adapters, physical input-to-display latency and sustained editing on real user builds remain unmeasured.
