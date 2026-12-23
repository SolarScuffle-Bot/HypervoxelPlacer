import assert from "node:assert/strict"
import test from "node:test"
import { createUpload, uploadBytes } from "../src/Rendering/Upload.js"
import { createPacking, packVoxels } from "../src/Rendering/Geometry.js"

/** @param {number} capacity */
function mirror(capacity) {
	const gpu = new Int32Array(uploadBytes(capacity) / 4)
	const encode = createUpload(capacity)
	/** @param {{data:ArrayBuffer, first?:number}} scene @param {number} count */
	return ({ data, first = 0 }, count, offset = 0) => {
		let bytes = 0
		encode(data, offset, count, Math.max(0, first - offset), (word, chunk) => {
			gpu.set(chunk, word)
			bytes += chunk.byteLength
		})
		const src = new Int32Array(data)
		for (let i = 0; i < count; i++) {
			const base = (offset + i) * 12
			const record = gpu[1 + i * 2]
			const p = gpu[0] ? gpu[0] + (record >>> 16) * 8 : 1 + i * 9
			for (let j = 0; j < 8; j++) {
				const local = gpu[0] && j < 4 ? (record >>> (4 * j)) & 15 : 0
				assert.equal(gpu[p + j] + local, src[base + j])
			}
			assert.equal(gpu[gpu[0] ? 2 + i * 2 : p + 8], src[base + 8])
		}
		return bytes
	}
}
/** @type {RGBA} */
const color = [0.123456, 0.61, 0.8, 0.99999]

test("GPU upload shares chunk and color without quantization", () => {
	const block = Array.from({ length: 625 }, (_, i) => ({
		position: /** @type {Vector4} */ ([0, 1, 2, 3].map((j) => (Math.floor(i / 5 ** j) % 5) - 2)),
		color,
	}))
	const upload = mirror(1024)
	assert.equal(upload(packVoxels(block), 625), 4 + 625 * 8 + 32)
	assert.equal(upload(packVoxels(block), 400, 200), 4 + 400 * 8 + 32)
})

test("GPU edits preserve masks, signed extremes, literal fallback and table resets", () => {
	const pack = createPacking(),
		upload = mirror(128)
	const voxels = Array.from({ length: 24 }, (_, i) => ({
		position: /** @type {Vector4} */ ([i - 12, -1073741823, 1073741823, -8]),
		color,
	}))
	let scene = pack.reset(voxels)
	upload(scene, scene.count)
	for (let i = 0; i < 24; i++) {
		const position = voxels[i].position
		scene = pack.edit({ position, color: null })
		upload(scene, scene.count)
		scene = pack.edit({ position, color: [i / 24, 0, 1, 1] })
		upload(scene, scene.count)
	}
	assert.equal(upload({ ...scene, first: 0 }, 24), 4 + 24 * 36)
	scene = pack.reset(voxels)
	assert.equal(upload(scene, 24), 4 + 24 * 8 + 3 * 32)
})

test("GPU table overflow switches to literal records without truncating IDs", () => {
	const count = 75000
	const data = new ArrayBuffer(count * 48)
	const words = new Int32Array(data)
	for (let i = 0; i < count; i++) words[12 * i] = Math.min(i, 65536) * 16
	assert.equal(mirror(count)({ data }, count), 4 + 36 * count)
})

test("GPU appends send only new records and new table entries", () => {
	const pack = createPacking(),
		upload = mirror(64)
	/** @type {import("../src/BuildFormat.js").Voxel[]} */
	const voxels = []
	for (let i = -8; i < 8; i += 2) voxels.push({ position: [i, 0, 0, 0], color })
	const scene = pack.reset(voxels)
	assert.equal(upload(scene, 8), 100)
	assert.equal(upload(pack.edit({ position: [0, 4, 0, 0], color }), 9), 8)
	assert.equal(upload(pack.edit({ position: [100, 4, 0, 0], color }), 10), 40)
	assert.equal(upload(pack.edit({ position: [100, 4, 0, 0], color: null }), 9), 0)
})
