# WebGPU review · 22 December 2026

Reviewed the renderer against the 21 December [WebGPU](https://gpuweb.github.io/gpuweb/) and [WGSL](https://gpuweb.github.io/gpuweb/wgsl/) editor’s drafts. Browser support varies. The editor detects optional capabilities at runtime.

## Changes

- Empty or wholly clipped builds clear color once and skip the depth attachment. Subsequent empty frames skip submission.
- For opaque builds, depth is cleared at the start of the pass and discarded at the end. When available, `TRANSIENT_ATTACHMENT` lets tile GPUs keep it on chip. The only other usage is `RENDER_ATTACHMENT`. The texture uses the default view, with no alternate formats or resolve target.
- For transparent builds, the solid pass stores depth so the glass pass can read it. The two accumulation textures remain sampleable for the final composite. Changing scene opacity can require replacing the depth texture. The browser tests now check an opaque → mixed → opaque transition.

See [Chrome 146 on transient attachments](https://developer.chrome.com/blog/new-in-webgpu-146#transient_attachments) and [the tightened validation rules in Chrome 149–150](https://developer.chrome.com/blog/new-in-webgpu-149-150#stricter_validation_for_transient_attachments).

## Decisions

| Area | Reasoning |
| --- | --- |
| Adapter selection | Keep the default core request. [Compatibility mode](https://webgpufundamentals.org/webgpu/lessons/webgpu-compatibility-mode.html) can provide zero vertex storage buffers. Our vertex shader reads two. Compatibility mode also requires identical blend states across targets, whereas the glass pass adds weighted colors and multiplies transmission. Supporting that subset would require another rendering strategy. |
| Browser coverage | [Safari 26 ships WebGPU](https://webkit.org/blog/17312/webkit-features-in-safari-26-0/), but availability still depends on the device and embedding app. [Chrome 157–160](https://developer.chrome.com/blog/new-in-webgpu-157-160#android-webview) documents WebViews that disable both WebGPU and WebGL. Canvas 2D covers missing adapters and repeated initialization failures. Use [Canvas directly](https://solarscuffle-bot.github.io/HypervoxelPlacer/?renderer=canvas) if a driver renders incorrect pixels without reporting an error. |
| Clipping | The optional clip-distances shader uses six of the [eight permitted distances](https://gpuweb.github.io/gpuweb/wgsl/#clip-distances-builtin-value). The portable WebGPU path applies the same six side planes in the fragment stage. The two paths can disagree on boundary samples. |
| Buffers | Keep the 240-byte camera uniform and incremental scene uploads. The default immediate-data limit is 64 bytes. [Immediates](https://developer.chrome.com/blog/new-in-webgpu-149-150#immediates) would require splitting the camera data and adding another shader path. |
| Scheduling | Keep asynchronous pipeline creation, indirect draws and a single queue submission per rendered frame. The interactive loop performs no GPU readback or queue wait. Tests and benchmarks can wait for completion. |

## Measurement and limits

Compared the depth change with commit `d22ed09` in Chromium 156 on SwiftShader. The workload used the first 32 opaque voxels from the benchmark layout at 800 × 450, rotating XY by 0.013 radians per frame. Each of six runs per version discarded five warmups and measured 30 frames through queue completion. Median frame times across those runs ranged from 6.9 to 8.7 ms before and 6.8 to 7.6 ms after. The ranges overlap. These measurements do not establish a speedup or quantify mobile memory savings.

Use the [benchmark](https://solarscuffle-bot.github.io/HypervoxelPlacer/test/benchmark.html) and [edit benchmark](https://solarscuffle-bot.github.io/HypervoxelPlacer/test/edits.html) on representative hardware before making further performance claims. Compare opaque and mixed scenes separately, especially on mobile tile GPUs. See [WebGPU Speed and Optimization](https://webgpufundamentals.org/webgpu/lessons/webgpu-optimization.html).

The Canvas regression suite passed at 800 × 450 in Playwright Chromium, Firefox and WebKit. WebGPU tests used Chromium with direct texture readback because the headless canvas copy returned empty pixels. Both clipping paths passed at 320 × 180, with 64 × 36 and slower frame scheduling for the 10,000-voxel recovery test. Another pass simulated an unavailable transient flag. These are correctness checks. Playwright WebKit does not substitute for testing Safari on a physical Apple device.
