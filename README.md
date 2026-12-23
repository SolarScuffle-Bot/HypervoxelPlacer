# Hypervoxel Placer

Run `npm run dev` with Node 24, then open [the editor](http://127.0.0.1:5173/) in a current browser. No runtime packages are required. The server binds to loopback. Opening the HTML from disk does not load the modules or shader.

## Browser compatibility

[Open the editor](https://solarscuffle-bot.github.io/HypervoxelPlacer/) in a current version of Chrome, Edge, Firefox, Safari or Opera. The editor uses WebGPU when available. If the browser lacks WebGPU, cannot prepare the shaders or repeatedly loses its graphics device, the editor switches to Canvas 2D automatically. The Canvas renderer uses the CPU and can be slower with large builds or high resolutions.

If your browser starts normally but shows missing faces or unexpected colors, try the [Canvas version](https://solarscuffle-bot.github.io/HypervoxelPlacer/?renderer=canvas). This bypasses the WebGPU driver for that page. Save your build before switching links. Both versions use the same controls and JSON files. Editing requires a keyboard and pointing device.

See the [WebGPU review](WEBGPU.md) for rendering choices, compatibility limits and measurements.

## Controls

| Input | Action |
|---|---|
| D / A, W / S, E / Q, R / F | Move along X, Y, Z and W. D moves once per press as in the slider commit |
| Space | Place the chosen color or remove the voxel at the cursor |
| Four sliders | Hue, saturation, lightness and transparency. Release to snap |
| Z | Switch 3D and 4D camera controls |
| Drag / wheel in 3D | Orbit / zoom |
| Drag / wheel in 4D | Rotate XY and YZ / rotate ZX |
| Left Shift with drag / wheel in 4D | Rotate WX and WY / rotate WZ |
| Up / Down | Zoom the 4D camera in either mode |
| Left Ctrl / right Ctrl | Reorient 4D / recenter immediately on press |
| H | Toggle the historical Hopf camera around the world origin |
| 1, 2, 3, 4 | Toggle HUD, origin axes, cursor style and axis labels |
| 5 | Toggle 4D clipping (on by default) |
| 6 | Toggle projected 4D grid (off by default). Lines follow voxel edges and extend to the projection boundary. Spacing stays at one voxel at every zoom. |
| 9 / 0 | Download JSON / open a JSON build |

Ctrl acts on key-down, so pressing Ctrl as part of a browser shortcut can reset or recenter the camera. Wheel input over the sliders still controls the camera. The orthogonal projections are available through `GameState.setProjection(projection4, projection5)`. The first argument controls 3D-to-2D, the second 4D-to-3D. Use 0 for perspective or 1 for orthogonal. The HUD shows the current clipping state. See [4D clipping and measurements](CLIPPING.md).

## Files

Save before reloading or closing the page. A successful load replaces the build. A canceled selection, a failed parse, or a superseded read leaves it alone. A camera or voxel edit during a read blocks the stale load. Loaded spring targets animate into place.

- Bare positions from the public build get the original white color with alpha 68/255.
- Unversioned and version 0 files accept the slider editor's HSLA strings. Version 1 supports normalized RGBA arrays and hexadecimal colors.
- New files include a CSS hex color for the original slider reader and precise RGBA channels for this editor. The earlier position-only reader cannot open the object format. A valid fully transparent voxel is preserved and the editor warns on load.
- Coordinates are unique integers within ±1,073,741,823 so integer camera subtraction fits signed 32-bit storage. Zoom accepts positive distances from 2⁻¹²⁶ through 2³⁰. Builds have no fixed voxel count limit. Browser memory, GPU resources and file size still matter.

## Verification

- Run `npm run cache` after changing JavaScript or WGSL to refresh the versioned URLs in index.html.
- `npm test` runs the Node regression tests.
- `npm ci` then `npm run check` runs strict JavaScript type checking using the locked development tools. It covers the active app, local server and Node tests. The standalone historical Math.js and Render_OLD.js experiments are excluded. Browser fixture scripts and WGSL run in the browser.
- [Browser tests](http://127.0.0.1:5173/test/browser.html) run in a separate tab. Use [the Canvas tests](http://127.0.0.1:5173/test/browser.html?renderer=canvas) to exercise the fallback explicitly. Both check rotating faces, axis colors, clipping, transparency, editing and file operations. The WebGPU tests also destroy the graphics device once to verify recovery.
- [Benchmark](http://127.0.0.1:5173/test/benchmark.html) measures 2,048 voxels. Use [the larger run](http://127.0.0.1:5173/test/benchmark.html?size=10000) for 10,000.

For single edits, run the [edit benchmark](http://127.0.0.1:5173/test/edits.html?size=10000) and see [the CPU and GPU profiles](PROFILING.md). The older benchmark replaces the whole scene.

See [the measurements and design decisions](PERFORMANCE.md) and [remaining checks](ROADMAP.md).
