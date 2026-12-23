// Canvas 2D needs no GPU features. Rasterize convex squares directly, with the
// same depth test and weighted transparency as Render.wgsl.
import { GraphicsFailure } from "./Failure.js"
import { canvas } from "../Canvas.js"
import { projectGuide } from "../Projection.js"
import { faces, intersectsDepth, intersectsScreen, sceneCache } from "./Geometry.js"

/** @typedef {import("../Projection.js").Camera} Camera */
/** @typedef {import("./Geometry.js").Source} Source */
/** @typedef {ReturnType<ReturnType<typeof sceneCache>>} PackedScene */

const corners = Array.from({ length: 16 }, (_, id) =>
	/** @type {Vector4} */ ([0, 1, 2, 3].map(axis => ((id >> axis) & 1) - 0.5)))

/** @param {Camera} camera @param {Vector4} p */
function project(camera, p) {
	const v = projectGuide(camera, p)
	const [x, y, z, w] = v
	v.push(z, w - z, w + x, w - x, w + y, w - y)
	return v
}

/** Clip only the planes crossed by this square, before either perspective divide.
 * @param {number[][]} poly @param {number} mask */
function clip(poly, mask) {
	for (let plane = 4; mask && poly.length; plane++, mask >>>= 1) {
		if (!(mask & 1)) continue
		const next = []
		let a = poly[poly.length - 1]
		for (const b of poly) {
			if ((a[plane] < 0) !== (b[plane] < 0)) {
				const t = a[plane] / (a[plane] - b[plane])
				next.push(a.map((x, i) => x + t * (b[i] - x)))
			}
			if (b[plane] >= 0) next.push(b)
			a = b
		}
		poly = next
	}
	return poly
}

/** @param {Camera} camera @param {PackedScene} scene
 * @param {(poly:number[][], color:Float32Array, offset:number)=>void} paint */
function drawSquares(camera, scene, paint) {
	const words = new Int32Array(scene.data)
	const colors = new Float32Array(scene.data)
	// Projection and signed distances are affine. Transform each corner offset
	// once per frame and each voxel center once, then reuse all 16 vertices.
	const local = { ...camera, eye: /** @type {Vector4} */ ([0, 0, 0, 0]) }
	const origin = project(local, local.eye)
	const offsets = corners.map(p => project(local, p).map((x, i) => x - origin[i]))
	const vertices = offsets.map(v => v.slice())
	const masks = new Uint16Array(16)
	const mid = [0, 0, 0, 0]
	const { view4, parallel, handedness } = camera

	// Evaluate both owners of a shared square using the same physical midpoint.
	/** @param {number} f @param {number} winding */
	function visible(f, winding, blocked = 0) {
		const k = f * 8
		const a = faces[k + 4], b = faces[k + 5]
		let inside = !parallel
		if (!parallel) {
			const first = corners[faces[k]], last = corners[faces[k + 2]]
			for (let i = 0; i < 4; i++)
				if (Math.abs(mid[i] - (first[i] + last[i]) / 2) > 0.5) inside = false
		}
		return (blocked !== 1 && (inside || mid[a >> 1] * (a & 1 ? 1 : -1) < 0) && faces[k + 6] === winding) ||
			(blocked !== 2 && (inside || mid[b >> 1] * (b & 1 ? 1 : -1) < 0) && faces[k + 7] === winding)
	}

	for (let pass = 0; pass <= Number(scene.transparent); pass++) {
		for (let n = 0; n < scene.count * 12; n += 12) {
			const alpha = colors[n + 7]
			if (!alpha || (alpha < 1) !== !!pass) continue
			/** @type {Vector4} */
			const center = [words[n], words[n + 1], words[n + 2], words[n + 3]]
			const base = project(camera, center)
			let outside = -1
			for (let id = 0; id < 16; id++) {
				const v = vertices[id], delta = offsets[id]
				let mask = 0
				for (let j = 0; j < v.length; j++) {
					v[j] = base[j] + delta[j]
					if (j >= 4 && v[j] < 0) mask |= 1 << (j - 4)
				}
				masks[id] = mask
				outside &= mask
			}
			if (outside) continue
			const neighbors = words[n + 8]
			for (let f = 0; f < 24; f++) {
				const k = f * 8
				const blocked = ((neighbors >>> faces[k + 4]) & 1) | (((neighbors >>> faces[k + 5]) & 1) << 1)
				const diagonal = neighbors & (1 << (8 + f))
				if (blocked === 3 || (blocked && !diagonal)) continue
				const a = faces[k], b = faces[k + 1], c = faces[k + 2], d = faces[k + 3]
				if (masks[a] & masks[b] & masks[c] & masks[d]) continue
				const p = vertices[a], q = vertices[b], r = vertices[d]
				const area = p[0] * (q[1]*r[3] - q[3]*r[1]) + p[1] * (q[3]*r[0] - q[0]*r[3]) +
					p[3] * (q[0]*r[1] - q[1]*r[0])
				const winding = Number(area * handedness < 0)
				for (let i = 0; i < 4; i++)
					mid[i] = parallel ? view4[i] : center[i] - camera.eye[i] - view4[i] + (corners[a][i] + corners[c][i]) / 2
				if (!visible(f, winding, blocked)) continue
				if (!blocked && diagonal && visible(f ^ 3, winding)) continue
				const poly = clip([p, q, vertices[c], r], masks[a] | masks[b] | masks[c] | masks[d])
				if (poly.length >= 3) paint(poly, colors, n + 4)
			}
		}
	}
}

/** @param {ImageData} image */
function surface(image) {
	const { width, height, data } = image
	// Shared byte and word views preserve ImageData rounding and native byte order.
	const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height)
	const rgba = new Uint8ClampedArray(4)
	const packed = new Uint32Array(rgba.buffer)
	rgba[3] = 255
	const depth = new Float32Array(width * height)
	let layers = new Float32Array(0)
	// A convex quad gains at most one vertex per clipping plane.
	const xs = new Float64Array(18), ys = new Float64Array(18), zs = new Float64Array(18)

	/** @param {number[][]} poly @param {Float32Array} color @param {number} k */
	function paint(poly, color, k) {
		const red = color[k] * 255, green = color[k+1] * 255, blue = color[k+2] * 255, alpha = color[k+3]
		rgba[0] = red
		rgba[1] = green
		rgba[2] = blue
		const pixel = packed[0]
		let top = height, bottom = 0
		for (let i = 0; i < poly.length; i++) {
			const p = poly[i]
			if (p[3] <= 0) return
			xs[i] = (1 + p[0] / p[3]) * width / 2
			ys[i] = (1 - p[1] / p[3]) * height / 2
			zs[i] = p[2] / p[3]
			top = Math.min(top, ys[i])
			bottom = Math.max(bottom, ys[i])
		}
		// Half-open spans sample pixel centers and cover shared edges only once.
		const end = Math.min(height, Math.ceil(bottom - 0.5))
		for (let y = Math.max(0, Math.ceil(top - 0.5)); y < end; y++) {
			let left = Infinity, right = -Infinity, z0 = 0, z1 = 0
			for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
				if ((ys[i] > y + 0.5) === (ys[j] > y + 0.5)) continue
				const t = (y + 0.5 - ys[i]) / (ys[j] - ys[i])
				const x = xs[i] + t * (xs[j] - xs[i])
				const z = zs[i] + t * (zs[j] - zs[i])
				if (x < left) { left = x; z0 = z }
				if (x > right) { right = x; z1 = z }
			}
			const start = Math.max(0, Math.ceil(left - 0.5))
			const stop = Math.min(width, Math.ceil(right - 0.5))
			if (start >= stop) continue
			const dz = (z1 - z0) / (right - left)
			let z = z0 + (start + 0.5 - left) * dz
			if (alpha === 1) {
				for (let i = y * width + start; i < y * width + stop; i++, z += dz) {
					const d = Math.fround(z)
					if (d > depth[i]) continue
					depth[i] = d
					pixels[i] = pixel
				}
				continue
			}
			for (let i = y * width + start; i < y * width + stop; i++, z += dz) {
				const d = Math.fround(z)
				if (d < depth[i]) {
					const weight = alpha * Math.min(1, Math.max(0.01, (1 - d) ** 3 * 1000))
					layers[5*i] += weight * red
					layers[5*i+1] += weight * green
					layers[5*i+2] += weight * blue
					layers[5*i+3] += weight
					layers[5*i+4] += (1 - layers[5*i+4]) * alpha
				}
			}
		}
	}

	/** @param {Camera} camera @param {PackedScene} scene */
	return function render(camera, scene) {
		data.fill(0)
		depth.fill(1)
		if (scene.transparent) {
			if (!layers.length) layers = new Float32Array(depth.length * 5)
			else layers.fill(0)
		}
		drawSquares(camera, scene, paint)
		if (!scene.transparent) return
		for (let i = 0, j = 0; i < data.length; i += 4, j += 5) {
			const weight = layers[j+3]
			if (!weight) continue
			const alpha = layers[j+4]
			const background = data[i+3] ? 1 - alpha : 0
			for (let c = 0; c < 3; c++)
				data[i+c] = data[i+c] * background + layers[j+c] / weight * (1 - background)
			if (!data[i+3]) data[i+3] = alpha * 255
		}
	}
}

export function createSoftwareRenderer() {
	const context = canvas.getContext("2d")
	if (!context) throw new GraphicsFailure("unsupported")
	const read = sceneCache()
	/** @type {ImageData} */
	let image
	/** @type {ReturnType<typeof surface>} */
	let render
	let cleared = false
	/** @param {Camera} camera @param {Source} source */
	return function draw(camera, source) {
		const scene = read(source)
		if (!scene.count || !intersectsDepth(camera, scene) || !intersectsScreen(camera, scene)) {
			if (!cleared) context.clearRect(0, 0, canvas.width, canvas.height)
			cleared = true
			return
		}
		cleared = false
		if (image?.width !== canvas.width || image.height !== canvas.height) {
			image = context.createImageData(canvas.width, canvas.height)
			render = surface(image)
		}
		render(camera, scene)
		context.putImageData(image, 0, 0)
	}
}
