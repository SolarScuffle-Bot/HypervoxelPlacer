import { TESSERACT_QUAD_INDICES as quads } from "../Vertices.js"

/** @typedef {import("../BuildFormat.js").Voxel} Voxel */

// Six axis pairs, four signs each. A square belongs to two cubic cells.
// Keep each cell's original winding relative to the canonical corner order.
export const faces = new Uint32Array(24 * 8)
/** @type {number[][]} */
const directions = []
for (let i = 0; i < 8; i++) {
	const d = [0, 0, 0, 0]
	d[i >> 1] = i % 2 ? 1 : -1
	directions.push(d)
}
for (let a = 0; a < 4; a++) {
	for (let b = a + 1; b < 4; b++) {
		const [u, v] = [1, 2, 4, 8].filter(bit => bit !== 1 << a && bit !== 1 << b)
		for (let signs = 0; signs < 4; signs++) {
			const base = ((signs & 1) << a) | ((signs >> 1) << b)
			const corners = [base, base + u, base + u + v, base + v]
			const i = a * 2 + (signs & 1), j = b * 2 + (signs >> 1)
			/** @param {number} cell */
			function winding(cell) {
				const start = (cell ^ 1) * 24
				for (let q = start; q < start + 24; q += 4) {
					const order = quads.subarray(q, q + 4)
					if (order.every(id => corners.includes(id))) {
						return order[(order.indexOf(base) + 1) % 4] === corners[1] ? 1 : 0
					}
				}
				throw new Error("Incomplete tesseract topology")
			}
			faces.set([...corners, i, j, winding(i), winding(j)], (directions.length - 8) * 8)
			directions.push(directions[i].map((x, k) => x + directions[j][k]))
		}
	}
}

// Each undirected neighbor pair needs just one lookup. Axial pairs differ by
// one sign bit, diagonal pairs by two. Equal opacity favors the lower point.
const pairs = directions.flatMap(([a, b, c, d], bit) =>
	(a || b || c || d) > 0 ? [{ a, b, c, d, bit, opposite: bit ^ (bit < 8 ? 1 : 3) }] : [])

// Around each square there are two axial neighbors and one diagonal.
// With an axial neighbor the diagonal distinguishes a bend from a flat seam.
// Otherwise it breaks ties between voxels touching only along this square.
// Keep the raw masks in CPU padding so one edit can change either relationship.
const incident = new Int32Array(256)
for (let mask = 0; mask < 256; mask++)
	for (let f = 0; f < 24; f++)
		if (mask & ((1 << faces[f*8+4]) | (1 << faces[f*8+5]))) incident[mask] |= 1 << (8 + f)

/** @param {Int32Array} words @param {number} k */
function boundary(words, k) {
	const occupied = words[k + 9]
	const axial = occupied & 255
	const bends = incident[axial]
	words[k + 8] = axial | (occupied & bends) | (words[k + 10] & ~bends & ~255)
}

/** Glass cannot remove an opaque boundary. Invisible placements never occlude.
 * @param {Int32Array} words @param {number} k @param {number} bit
 * @param {number} self @param {number} other @param {boolean} earlier */
function link(words, k, bit, self, other, earlier) {
	if (!other) return
	if (self < 1 || other === 1) words[k + 9] |= bit
	if (other > self || (other === self && earlier)) words[k + 10] |= bit
}

export const voxelBytes = 48
/** Pack integer placement, color and 32 possible neighbors once per edit.
 * @param {Voxel[]} voxels */
export function packVoxels(voxels) {
	const data = new ArrayBuffer(voxels.length * voxelBytes)
	const ints = new Int32Array(data)
	const floats = new Float32Array(data)
	// Stringifying 32 neighbor positions per voxel dominated edit latency.
	// Hash into chains and always compare all coordinates to resolve collisions.
	const heads = new Int32Array(2 ** Math.ceil(Math.log2(Math.max(1, voxels.length * 2)))).fill(-1)
	const next = new Int32Array(voxels.length)
	/** @param {number} x @param {number} y @param {number} z @param {number} w */
	function bucket(x, y, z, w) {
		return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(w, 2654435761)) & (heads.length - 1)
	}
	for (let i = 0; i < voxels.length; i++) {
		const p = voxels[i].position
		ints.set(p, i * 12)
		const h = bucket(p[0], p[1], p[2], p[3])
		next[i] = heads[h]
		heads[h] = i
	}
	const min = [Infinity, Infinity, Infinity, Infinity]
	const max = [-Infinity, -Infinity, -Infinity, -Infinity]
	let transparent = false
	for (const [i, { position, color }] of voxels.entries()) {
		for (let axis = 0; axis < 4; axis++) {
			min[axis] = Math.min(min[axis], position[axis] - 0.5)
			max[axis] = Math.max(max[axis], position[axis] + 0.5)
		}
		const offset = i * 12
		floats.set(color, offset + 4)
		if (color[3] < 1) transparent = true
		if (color[3] === 0) continue
		// Higher priority neighbors own a coincident square only if it faces the camera.
		// Opaque first, then lexicographic grid order, independent of insertion order.
		const [x, y, z, w] = position
		for (const { a, b, c, d, bit, opposite } of pairs) {
			const h = bucket(x + a, y + b, z + c, w + d)
			for (let j = heads[h]; j >= 0; j = next[j]) {
				const k = j * 12
				if (ints[k] !== x + a || ints[k + 1] !== y + b || ints[k + 2] !== z + c || ints[k + 3] !== w + d) continue
				const alpha = voxels[j].color[3]
				if (alpha) {
					link(ints, offset, 1 << bit, color[3], alpha, false)
					link(ints, k, 1 << opposite, alpha, color[3], true)
				}
				break
			}
		}
	}
	for (let k = 0; k < ints.length; k += 12) boundary(ints, k)
	return { data, transparent, min, max }
}

/** Conservative whole-build test before dispatching any GPU work.
 * @param {import("../Projection.js").Camera} camera
 * @param {{min:number[],max:number[]}} bounds */
export function intersectsDepth(camera, { min, max }) {
	let lo = 0, hi = 0
	for (let i = 0; i < 4; i++) {
		const a = camera.forward[i] * (min[i] - camera.eye[i])
		const b = camera.forward[i] * (max[i] - camera.eye[i])
		lo += Math.min(a, b)
		hi += Math.max(a, b)
	}
	return hi >= camera.range[0] && lo <= camera.far
}

// Balanced ternary maps the local 3x3x3x3 neighborhood to 81 slots.
// Negating the offset gives the bit for the same pair in the other voxel.
const neighborBits = new Int32Array(81)
directions.forEach(([x, y, z, w], bit) => {
	neighborBits[40 + x + 3 * y + 9 * z + 27 * w] = 1 << bit
})

/** Keep the GPU record order identical to Map insertion order, even on deletion. */
export function createPacking() {
	let words = new Int32Array(0)
	let colors = new Float32Array(0)
	// Ownership compares the original JS alpha, including ties lost in float32.
	let alpha = new Float64Array(0)
	let count = 0

	/** @param {Voxel[]} voxels */
	function reset(voxels) {
		const packed = packVoxels(voxels)
		count = voxels.length
		words = new Int32Array(packed.data)
		colors = new Float32Array(packed.data)
		alpha = new Float64Array(count)
		for (let i = 0; i < count; i++) alpha[i] = voxels[i].color[3]
		return { ...packed, count, first: 0 }
	}

	/** @param {{position:Vector4, color:RGBA | null}} change */
	function edit({ position, color }) {
		const [x, y, z, w] = position
		const opacity = color?.[3] ?? 0
		const added = new Int32Array(12)
		let first = count, removed = -1
		let transparent = color !== null && opacity < 1
		const min = color ? [...position] : [Infinity, Infinity, Infinity, Infinity]
		const max = color ? [...position] : [-Infinity, -Infinity, -Infinity, -Infinity]

		for (let i = 0; i < count; i++) {
			const k = i * 12
			const dx = words[k] - x, dy = words[k + 1] - y
			const dz = words[k + 2] - z, dw = words[k + 3] - w
			if (!dx && !dy && !dz && !dw) {
				removed = i
				first = Math.min(first, i)
				continue
			}
			if (alpha[i] < 1) transparent = true
			for (let axis = 0; axis < 4; axis++) {
				const value = words[k + axis]
				if (value < min[axis]) min[axis] = value
				if (value > max[axis]) max[axis] = value
			}
			if (!alpha[i] || Math.abs(dx) > 1 || Math.abs(dy) > 1 || Math.abs(dz) > 1 || Math.abs(dw) > 1) continue
			const delta = dx + 3 * dy + 9 * dz + 27 * dw
			const bit = neighborBits[40 - delta]
			if (!bit) continue
			// The first nonzero displacement breaks equal-alpha ties lexicographically.
			const old = words[k + 9], priority = words[k + 10]
			if (!color) {
				words[k + 9] &= ~bit
				words[k + 10] &= ~bit
			} else if (opacity) {
				const earlier = (dx || dy || dz || dw) > 0
				link(words, k, bit, alpha[i], opacity, earlier)
				link(added, 0, neighborBits[40 + delta], opacity, alpha[i], !earlier)
			}
			if (words[k + 9] !== old || words[k + 10] !== priority) {
				boundary(words, k)
				first = Math.min(first, i)
			}
		}
		if (color) {
			if (removed !== -1) throw new Error("Duplicate placement in renderer")
			if (count === alpha.length) {
				const capacity = Math.max(1, count * 2)
				const larger = new Int32Array(capacity * 12)
				larger.set(words)
				words = larger
				colors = new Float32Array(words.buffer)
				const opacityBuffer = new Float64Array(capacity)
				opacityBuffer.set(alpha)
				alpha = opacityBuffer
			}
			words.set(position, count * 12)
			colors.set(color, count * 12 + 4)
			boundary(added, 0)
			words.set(added.subarray(8), count * 12 + 8)
			alpha[count++] = opacity
		} else {
			if (removed === -1) throw new Error("Missing placement in renderer")
			words.copyWithin(removed * 12, (removed + 1) * 12, count * 12)
			alpha.copyWithin(removed, removed + 1, count)
			count--
		}
		for (let axis = 0; axis < 4; axis++) {
			min[axis] -= 0.5
			max[axis] += 0.5
		}
		return { data: words.buffer, count, first, min, max, transparent }
	}
	return { reset, edit }
}

/** Conservative interval test for the six sides of the first projection.
 * @param {import("../Projection.js").Camera} camera
 * @param {{min:number[],max:number[]}} bounds */
export function intersectsScreen(camera, { min, max }) {
	if (!camera.clip4D) return true
	const { screen4, origin4, eye } = camera
	for (let axis = 0; axis < 3; axis++) {
		let low = origin4[axis], high = low, w = origin4[3]
		let scale = Math.abs(low) + Math.abs(w)
		for (let j = 0; j < 4; j++) {
			const a = min[j] - eye[j], b = max[j] - eye[j]
			const x = screen4[4 * j + axis], d = screen4[4 * j + 3]
			low += Math.min(a * x, b * x)
			high += Math.max(a * x, b * x)
			w += Math.max(a * d, b * d)
			scale += Math.max(Math.abs(a), Math.abs(b)) * (Math.abs(x) + Math.abs(d))
		}
		// Leave boundaries to the GPU, including float32 cancellation at large distances.
		const limit = w + 0.000002 * (1 + scale)
		if (low > limit || high < -limit) return false
	}
	return true
}

/** @typedef {Voxel[] | Pick<typeof import("../GameState.js"), "revision" | "getSceneChange">} Source */

// Both renderers consume the same incremental scene records and neighbor masks.
export function sceneCache() {
	const packing = createPacking()
	/** @type {Source | undefined} */
	let previous
	let revision = -1
	/** @type {ReturnType<typeof packing.reset>} */
	let packed
	/** @param {Source} source */
	return function read(source) {
		if (previous !== source || (!Array.isArray(source) && revision !== source.revision)) {
			const change = Array.isArray(source) ? source : source.getSceneChange(previous === source ? revision : -1)
			packed = Array.isArray(change) ? packing.reset(change) : packing.edit(change)
			previous = source
			revision = Array.isArray(source) ? -1 : source.revision
		}
		return packed
	}
}
