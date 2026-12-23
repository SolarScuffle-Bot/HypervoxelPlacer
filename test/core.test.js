import { GraphicsFailure, graphicsMessage } from "../src/Rendering/Failure.js"
import { createPacking, faces, intersectsDepth, intersectsScreen, packVoxels } from "../src/Rendering/Geometry.js"
import * as game from "../src/GameState.js"
import test from "node:test"
import assert from "node:assert/strict"
import * as M4 from "../src/Math/Mat4D.js"
import * as M5 from "../src/Math/Mat5D.js"
import * as Spring from "../src/Math/Spring.js"
import * as M3 from "../src/Math/Mat3D.js"
import { cameraMatrices, projectGuide, clipGuide, gridTicks, gridSegment } from "../src/Projection.js"
import { serializeSnapshot, parseSnapshot } from "../src/BuildFormat.js"

test("lookAlong basis getters match the basis and position in each matrix", () => {
	/** @type {Vector3} */	const position3 = [2, 3, 4]
	const camera3 = M4.lookAlong(position3, M3.norm([1, 2, 3]), M3.Y)
	assert.deepEqual(M4.getRight3(camera3), camera3.slice(0, 3))
	assert.deepEqual(M4.getUp3(camera3), camera3.slice(4, 7))
	assert.deepEqual(M4.getForward3(camera3), camera3.slice(8, 11))
	assert.deepEqual(M4.getPosition3(camera3), position3)

	/** @type {Vector4} */
	const position4 = [2, 3, 4, 5]
	const camera4 = M5.lookAlong(position4, M4.norm([1, 2, 3, 4]))
	assert.deepEqual(M5.getRight4(camera4), camera4.slice(0, 4))
	assert.deepEqual(M5.getUp4(camera4), camera4.slice(5, 9))
	assert.deepEqual(M5.getAna4(camera4), camera4.slice(10, 14))
	assert.deepEqual(M5.getForward4(camera4), camera4.slice(15, 19))
	assert.deepEqual(M5.getPosition4(camera4), position4)
})

test("number and vector springs advance toward targets with finite state", () => {
	const number = Spring.create(0, 20, 0.7)
	const vector = Spring.create([0, 0, 0, 0], 20, 0.7)
	number.target = 1
	vector.target = [1, 2, 3, 4]
	for (let frame = 0; frame < 120; frame++) Spring.updateAllSprings(frame % 4 ? 1 / 90 : 0.1)
	assert.ok(number.position > 0.99 && number.position < 1.01)
	assert.deepEqual(vector.position.map(value => Number(value.toFixed(2))), [1, 2, 3, 4])
	assert.ok(Number.isFinite(number.velocity))
	assert.ok(vector.velocity.every(Number.isFinite))
})

const state = game.getRenderState()

/** @param {number} a @param {number} b */
function close(a, b) {
	assert.ok(Math.abs(a - b) < 1e-8, a + " differs from " + b)
}

test("camera bases are orthonormal and the inverse takes the eye to the origin", () => {
	/** @type {Vector4} */	const eye = [-3, 1, 4, -2]
	const m = M5.lookAt(eye, M4.ZERO)
	const basis = [M5.getRight4(m), M5.getUp4(m), M5.getAna4(m), M5.getForward4(m)]
	for (const a of basis) for (const b of basis) close(M4.dot(a, b), a === b ? 1 : 0)
	close(M4.dot(basis[3], M4.norm(eye)), -1)
	const inverse = M5.inverse(m)
	M5.mul_5x5_5x1(inverse, [...eye, 1]).forEach((x, i) => close(x, +(i === 4)))
	M5.mul_5x5(m, inverse).forEach((x, i) => close(x, +(i % 6 === 0)))
	const camera = M4.lookAt([2, 3, 4], M3.ZERO)
	close(M3.dot(M4.getForward3(camera), M3.norm([2, 3, 4])), -1)
	close(M3.dot(M4.getRight3(camera), M4.getUp3(camera)), 0)
})

/** @param {Partial<typeof state>} [overrides] */
const view = overrides => cameraMatrices({ ...state, ...overrides }, 800, 600)
/** @type {import("../src/BuildFormat.js").Voxel} */
const voxel = { position: [0, 0, 0, 0], color: [1, 0, 0, 1] }

test("focus remains centered after translating, rotating and zooming", () => {
	for (const distance4 of [0.3, 2, 11]) {
		/** @type {Vector4} */		const focus4 = [4, -2, 1, 6]
		const camera = view({ focus4, xy4: 0.7, wy4: -0.3, distance4 })
		const [x, y, z, w] = projectGuide(camera, focus4)
		close(x, 0)
		close(y, 0)
		assert.ok(w > z && z > 0)
	}
	/** @type {Vector4} */	const pt = [1, 0, 0, 0]
	assert.notDeepEqual(projectGuide(view({ xy4: 0.4 }), pt), projectGuide(view(), pt))
})

test("saved builds validate fully and normalize legacy colors", () => {
	const saved = parseSnapshot({
		...state, version: 1,
		currentCamera: 1,
		xy4: 0, yz4: 0, zx4: 0, wx4: 0, wy4: 0, wz4: 0,
		zeta1: 0, zeta2: 0, eta: 0.5,
		focus4: [0, 1, 2, 3], distance4: 2,
		hypervoxels: [{ position: [1, 2, 3, 4], color: "#f80c" }],
	})
	assert.deepEqual(saved.voxels, [{ position: [1, 2, 3, 4], color: [1, 136 / 255, 0, 204 / 255] }])
	assert.throws(() => parseSnapshot({ ...saved.snapshot, hypervoxels: [{ position: [0, 0], color: [1, 0, 0, 1] }] }))
	assert.throws(() => parseSnapshot({ ...saved.snapshot, version: 9 }))
})

test("legacy slider output survives conversion and malformed builds are rejected", () => {
	const item = { ...voxel, color: "hsla(120, 100%, 50%, 0.050000000000000044)" }
	const legacy = { ...state, eta: 0.5, zeta1: 0, zeta2: 0, hypervoxels: [item] }
	assert.deepEqual(parseSnapshot(legacy).voxels[0].color, [0, 1, 0, 0.050000000000000044])
	for (const change of [
		{ hypervoxels: [item, item] },
		{ hypervoxels: [{ ...item, color: [0, 0, 0, -1] }] },
		{ hypervoxels: [{ ...item, position: [1.5, 0, 0, 0] }] },
		{ distance4: 0 }, { xy4: Infinity }, { focus4: [0, 1e300, 0, 0] },
	]) assert.throws(() => parseSnapshot({ ...legacy, ...change }))
})

test("guide segments crossing either near plane retain their visible portion", () => {
	const tip = [1, 0, 1, 2, 2, 1]
	assert.deepEqual(clipGuide([-1, 0, -1, 2, 1, 1], tip)?.[0], [0, 0, 0, 2])
	assert.deepEqual(clipGuide([-1, 0, 1, 2, -2, 1], tip)?.[0], [0, 0, 1, 2])
	assert.equal(clipGuide([0, 0, -1, 1], [0, 0, -2, 1]), null)
})

test("public positions, later HSLA, version 1 and new saves round-trip without quantization", () => {
	const legacy = { ...state, hypervoxels: [[1, 2, 3, 4]], distance4: 2 / 1.1 ** 56 }
	assert.deepEqual(parseSnapshot(legacy).voxels[0].color, [1, 1, 1, 68 / 255])
	const build = game.getSnapshotState()
	build.xy4 = 10000000.138888888
	for (let i = 0; i < 10000; i++) build.hypervoxels.push({ position: [i, 0, 0, 0], color: [1 / 3, 0.1, 1, 0.12345] })
	const encoded = JSON.parse(serializeSnapshot(build))
	assert.match(encoded.hypervoxels[0].color, /^#[0-9a-f]{8}$/)
	const { snapshot, voxels } = parseSnapshot(encoded)
	assert.deepEqual(voxels, build.hypervoxels)
	assert.equal(snapshot.xy4, build.xy4)
	assert.throws(() => parseSnapshot({ ...encoded, xy3: undefined }))
	assert.throws(() => parseSnapshot({ ...encoded, currentCamera: undefined }))
	encoded.hypervoxels[0].rgba[0] = 0
	assert.throws(() => parseSnapshot(encoded))
})

test("near-axis, custom orientation and deterministic camera directions stay orthonormal", () => {
	for (let i = 0; i < 64; i++) {
		const direction = M4.norm(i === 0 ? [0.01, 0.01, 0, 1] : [Math.sin(i), Math.cos(i * 2), Math.sin(i * 3), 1])
		const m = M5.lookAlong([5, 5, 5, 5], direction, M4.norm([0, 0, 1, 1]), [1, 0, 0, 0])
		const axes = [M5.getRight4(m), M5.getUp4(m), M5.getAna4(m), M5.getForward4(m)]
		for (const a of axes) for (const b of axes) close(M4.dot(a, b), a === b ? 1 : 0)
		M5.mul_5x5(m, M5.inverse(m)).forEach((x, j) => close(x, +(j % 6 === 0)))
	}
})

test("Hopf and both orthogonal stages change the projected scene", () => {
	const point = M4.X
	const base = projectGuide(view(), point)
	for (const mode of [{ use_hopf_coordinates: true }, { currentProjection4: 1 }, { currentProjection5: 1 }]) {
		const p = projectGuide(view(mode), point)
		assert.ok(p.every(Number.isFinite))
		assert.notDeepEqual(p, base)
	}
})

test("24 unique squares and both winding references come from the source topology", () => {
	const geometry = new Set()
	for (let i = 0; i < faces.length; i += 8) {
		const [a, b, c, d, x, y, w1, w2] = faces.slice(i, i + 8)
		assert.equal(a ^ b, c ^ d)
		assert.equal(a ^ d, b ^ c)
		assert.ok((x >> 1) !== (y >> 1) && w1 <= 1 && w2 <= 1)
		assert.notEqual(w1, w2, "adjacent cells must traverse a shared square in opposite directions")
		geometry.add([a, b, c, d].sort().join())
	}
	assert.equal(geometry.size, 24)
})

test("face ownership accounts for all direct and diagonal neighbors independent of insertion order", () => {
	/** @type {import("../src/BuildFormat.js").Voxel[]} */
	const neighbors = []
	for (let n = 0; n < 81; n++) {
		const position = /** @type {Vector4} */ ([1, 3, 9, 27].map(m => Math.floor(n / m) % 3 - 1))
		if ([1, 2].includes(position.filter(Boolean).length)) neighbors.push({ position, color: [1, 1, 1, 1] })
	}
	/** @type {import("../src/BuildFormat.js").Voxel} */
	const center = { position: [0, 0, 0, 0], color: [1, 0, 0, 0.4] }
	assert.equal(new Uint32Array(packVoxels([center, ...neighbors]).data)[8], 0xffffffff)
	assert.equal(new Uint32Array(packVoxels([...neighbors, center]).data)[32 * 12 + 8], 0xffffffff)
	assert.equal(new Uint32Array(packVoxels([center]).data)[8], 0)
})

test("springs cap a stalled frame at one historical step", () => {
	const s = Spring.create(0, 40, 0.5)
	s.target = 1
	Spring.updateAllSprings(0.1)
	close(s.position, 1 + Spring.rungeKuttaNumber(1 / 60, -1, 0, 40, 0.5)[0])
})

test("loading is atomic across camera edits, read failures and superseding loads", async () => {
	const initial = game.getSnapshotState()
	const delayed = Promise.withResolvers()
	const pending = game.loadStateFile({ text: () => delayed.promise })
	game.xy4.target += 1
	delayed.resolve(JSON.stringify(initial))
	await assert.rejects(pending, /changed/)
	assert.equal(game.xy4.target, initial.xy4 + 1)
	const older = Promise.withResolvers()
	const stale = game.loadStateFile({ text: () => older.promise })
	await game.loadStateFile({ text: async () => JSON.stringify(initial) })
	older.reject(new Error("late read failure"))
	assert.equal(await stale, false)
	await assert.rejects(game.loadStateFile({ text: async () => "{" }), /valid JSON/)
	assert.deepEqual(game.getSnapshotState(), initial)
})

test("the default focus stays centered in every projection pair", () => {
	for (const currentProjection4 of [0, 1]) for (const currentProjection5 of [0, 1]) {
		const [x, y, z, w] = projectGuide(view({ currentProjection4, currentProjection5 }), M4.ZERO)
		close(x / w, 0)
		close(y / w, 0)
		assert.ok(z > 0 && z < w)
	}
})

test("axial occupancy is symmetric and unrelated hash collisions never hide a square", () => {
	/** @type {import("../src/BuildFormat.js").Voxel} */
	const other = { position: [1, 0, 0, 0], color: [0, 1, 0, 1] }
	for (const scene of [[voxel, other], [other, voxel]]) {
		const ints = new Uint32Array(packVoxels(scene).data)
		assert.equal(ints[scene.indexOf(voxel) * 12 + 8], 2)
		assert.equal(ints[scene.indexOf(other) * 12 + 8], 1)
	}
	other.position = [5, 0, 0, 0]
	assert.equal(new Uint32Array(packVoxels([voxel, other]).data)[20], 0)
})

test("extreme valid camera values and malformed colors cannot poison later edits", async () => {
	const original = game.getSnapshotState()
	const extreme = { ...original, xy4: Number.MAX_VALUE, distance4: 0.005 }
	await game.loadStateFile({ text: async () => JSON.stringify(extreme) })
	for (let i = 0; i < 120; i++) {
		Spring.updateAllSprings(1 / 60)
		const camera = cameraMatrices(game.getRenderState(), 800, 600)
		assert.ok(camera.transforms.every(Number.isFinite))
		assert.ok(camera.range.every(Number.isFinite))
		for (let j = 0; j < 4; j++) {
			assert.ok(Math.abs(camera.anchor[j] + camera.transforms[j + 24] - camera.eye[j]) < 1e-6)
		}
	}
	const invalid = { ...original, hypervoxels: [{ position: [0, 0, 0, 0], color: "#fff", rgba: [0, 1, 1, 1] }] }
	await assert.rejects(game.loadStateFile({ text: async () => JSON.stringify(invalid) }))
	assert.equal(game.distance4.target, 0.005)
	await game.loadStateFile({ text: async () => JSON.stringify(original) })
})

test("edits are copied and invalid data cannot remove an occupied voxel", () => {
	game.toggleHypervoxel(voxel.position, voxel.color)
	const copy = game.getHypervoxels()
	copy[0].position[0] = 8
	copy[0].color[0] = 0
	assert.throws(() => game.toggleHypervoxel(voxel.position, [0, 0, 0, -1]))
	assert.deepEqual(game.getHypervoxels(), [voxel])
	assert.equal(game.toggleHypervoxel(voxel.position, voxel.color), "removed")
})

test("whole-build rejection keeps crossing geometry and rotated bounds", () => {
	const far = packVoxels([{ ...voxel, position: [500, 500, 500, 500] }])
	assert.equal(intersectsDepth(view(), far), false)
	assert.equal(intersectsDepth(view({ focus4: [500,500,500,500] }), far), true)
	assert.equal(intersectsDepth(view(), packVoxels([{ ...voxel, position: [-2,-2,-2,-1] }])), true)
	for (const xy4 of [0, 1.5, 3.2, 5.4]) {
		assert.equal(intersectsDepth(view({ xy4 }), packVoxels([voxel])), true)
	}
})

test("incremental edits preserve every packed byte, metadata and unchanged prefix", () => {
	const packing = createPacking()
	/** @type {import("../src/BuildFormat.js").Voxel[]} */
	const voxels = []
	let before = packing.reset(voxels).data
	let seed = 123
	const next = () => seed = Math.imul(seed, 1664525) + 1013904223 >>> 0
	for (let i = 0; i < 600; i++) {
		if (i === 300) before = packing.reset(voxels).data
		const key = next() % 81
		/** @type {Vector4} */
		const position = [key % 3, Math.floor(key / 3) % 3, Math.floor(key / 9) % 3, Math.floor(key / 27)]
		const index = voxels.findIndex(v => v.position.join() === position.join())
		/** @type {RGBA | null} */
		const color = index < 0 ? [1, 0.3, 0, [0, 0.5, 0.5000000001, 1][next() >>> 30]] : null
		if (color) voxels.push({ position, color })
		else voxels.splice(index, 1)
		const { data, first, count, ...meta } = packing.edit({ position, color })
		assert.equal(count, voxels.length)
		assert.deepEqual(data.slice(0, first * 48), before.slice(0, first * 48))
		before = data.slice(0, count * 48)
		assert.deepEqual({ data: before, ...meta }, packVoxels(voxels))
	}
})

test("scene changes are isolated and skipped revisions force a complete snapshot", () => {
	const since = game.revision
	/** @type {Vector4} */
	const p = [120034, 0, 0, 0]
	game.toggleHypervoxel(p, [1, 0, 0, 1])
	const edit = game.getSceneChange(since)
	assert.ok(!Array.isArray(edit) && edit.color)
	edit.color[0] = 0
	edit.position[0] = 0
	assert.deepEqual(game.getSceneChange(since), { position: p, color: [1, 0, 0, 1] })
	game.toggleHypervoxel(p, [1, 0, 0, 1])
	assert.deepEqual(game.getSceneChange(since), game.getHypervoxels())
	assert.deepEqual(game.getSceneChange(since + 1), { position: p, color: null })
})

test("all six intermediate planes trim guide lines and reject only wholly outside segments", () => {
	for (let side = 0; side < 6; side++) {
		const a = [0, 0, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1]
		const b = [...a]
		b[0] = 2
		a[6 + side] = -1
		assert.deepEqual(clipGuide(a, b), [[1, 0, 1, 2], [2, 0, 1, 2]])
		assert.equal(clipGuide(a, a), null)
		b[6 + side] = 0
		assert.ok(clipGuide(b, b))
	}
})

test("4D clipping is optional, leaves the final transform intact and keeps crossing bounds", () => {
	const outside = { min: [39, -41, -1, -1], max: [41, -39, 1, 1] }
	const on = view()
	const off = cameraMatrices(state, 800, 600, false)
	assert.equal(intersectsDepth(on, outside), true)
	assert.equal(intersectsScreen(on, outside), false)
	assert.equal(intersectsScreen(off, outside), true)
	assert.deepEqual(on.clip, off.clip)
	assert.deepEqual(on.offset, off.offset)
	assert.equal(projectGuide(off, M4.ZERO).length, 6)
	for (const currentProjection5 of [0, 1]) for (const xy4 of [0, 0.7, 2.1]) {
		const camera = view({ currentProjection5, xy4 })
		assert.ok(intersectsScreen(camera, { min: [-50,-50,-50,-50], max: [50,50,50,50] }))
		const point = projectGuide(camera, M4.ZERO)
		assert.equal(point.length, 12)
		assert.ok(point.slice(6).every(n => n > 0))
	}
})

test("unit grid follows voxel corners and never subdivides them", () => {
	for (const center of [-10000000, -1, 0, 4, 10000000])
		assert.deepEqual(gridTicks(center), [center - 1.5, center - 0.5, center + 0.5, center + 1.5])
})

test("both depth ranges scale with orbit radius across exponential zoom", () => {
	for (const currentProjection4 of [0, 1]) for (const currentProjection5 of [0, 1]) {
		for (const scale of [2 ** -126, 1.1 ** -80, 1, 1.1 ** 80, 2 ** 30]) {
			const camera = cameraMatrices({ ...state, currentProjection4, currentProjection5,
				xy3: 0, yz3: 0, distance3: scale, distance4: scale }, 800, 600)
			close(camera.near / scale, 0.5)
			close(camera.far / scale, 10)
			for (const [ratio, expected] of [[1 / 15, 0], [20 / 3, 1]]) {
				const [, , z, w] = M4.mul_4x4_4x1(camera.project3, [0, 0, scale * (1 - ratio), 1])
				assert.ok(w > 0)
				close(z / w, expected)
			}
		}
	}
})

test("close 3D orbits keep the focused voxel and its grid corners inside the depth range", () => {
	for (const distance3 of [0.21, 0.2, 0.19, 0.1]) {
		for (const xy3 of [0, 0.6, 1.8]) {
			const camera = cameraMatrices({ ...state, distance4: 82.29, distance3, xy3 }, 900, 700)
			for (let i = 0; i < 16; i++) {
				/** @type {Vector4} */
				const p = [(i & 1) - 0.5, ((i >> 1) & 1) - 0.5, ((i >> 2) & 1) - 0.5, (i >> 3) - 0.5]
				const corner = projectGuide(camera, p)
				assert.ok(corner[2] > 0 && corner[2] < corner[3])
			}
		}
	}
})

test("zoom never changes grid spacing or removes neighboring rows", () => {
	for (const distance4 of [0.001, 0.933, 1.026, 2, 30, 1e8]) {
		for (const distance3 of [0.5, 3, 1e6]) {
			const camera = cameraMatrices({ ...state, distance4, distance3 }, 900, 700)
			for (const center of camera.focus)
				assert.deepEqual(gridTicks(center), [-1.5, -0.5, 0.5, 1.5])
		}
	}
})

test("grid lines cross voxel edges and reach both cube faces after rotation", () => {
	for (const currentProjection5 of [0, 1]) for (const xy4 of [0, 0.34, 1.7]) {
		const camera = cameraMatrices({ ...state, currentProjection5, xy4, wz4: 0.61 }, 900, 700, false)
		for (let axis = 0; axis < 4; axis++) {
			/** @type {Vector4} */
			const p = [0.5, -0.5, 0.5, -0.5]
			const ends = gridSegment(camera, p, axis)
			assert.ok(ends)
			for (const end of [ends.start, ends.end]) close(Math.max(...end.slice(0, 3).map(Math.abs)), 1)
			const {start: a, end: b} = ends
			const delta = M3.sub([b[0], b[1], b[2]], [a[0], a[1], a[2]])
			for (const x of [-0.5, 0.5]) {
				p[axis] = x
				const q = M4.add(M4.mul_4x4_4x1(camera.screen4, M4.sub(p, camera.eye)), camera.origin4)
				close(M3.mag(M3.cross(delta, [q[0]/q[3] - a[0], q[1]/q[3] - a[1], q[2]/q[3] - a[2]])), 0)
			}
		}
	}
})

test("a grid line through the projection center cannot flash across the cube", () => {
	for (const xy4 of [-1e-6, 0, 1e-6]) {
		// Each eye coordinate advances by distance4/4 toward the focus.
		for (const distance4 of [2/3 - 1e-6, 2/3, 2/3 + 1e-6]) {
			const camera = cameraMatrices({ ...state, xy4, distance4 }, 900, 700)
			assert.equal(gridSegment(camera, [0, -0.5, -0.5, -0.5], 0), null)
			assert.equal(gridSegment(camera, [0, 0.5, 0.5, 0.5], 0)?.opacity, 1)
		}
	}
})

test("graphics failures give distinct advice without exposing driver diagnostics", () => {
	const raw = new Error("WGSL line 42: raw driver output")
	const shader = new GraphicsFailure("shader", raw)
	assert.equal(shader.cause, raw)
	assert.doesNotMatch(graphicsMessage(shader).join(" "), /WGSL|driver output/)
	assert.doesNotMatch(graphicsMessage(raw).join(" "), /WGSL|driver output/)
	assert.notDeepEqual(graphicsMessage(shader), graphicsMessage(new GraphicsFailure("unsupported")))
	assert.match(graphicsMessage(new GraphicsFailure("download"))[1], /connection/)
})

test("camera handedness uses a right-handed cross product", () => {
	assert.deepEqual(M3.cross([0, 0, 1], [1, 0, 0]), [0, 1, 0])
})

test("flat joins hide six squares per side and bends keep their exterior ridge", () => {
	const glass = /** @type {RGBA} */ ([1, 0, 0, 0.5])
	/** @param {Vector4} position */
	const cell = position => ({position, color: glass})
	const origin = cell([0, 0, 0, 0])
	for (let axis = 0; axis < 4; axis++) {
		const position = /** @type {Vector4} */ ([0, 0, 0, 0])
		position[axis] = 1
		const pair = new Uint32Array(packVoxels([origin, cell(position)]).data)
		for (const [offset, direction] of [[8, 2*axis + 1], [20, 2*axis]]) {
			assert.equal(pair[offset], 1 << direction)
			let hidden = 0
			for (let f = 0; f < 24; f++) {
				const axes = (1 << faces[8*f+4]) | (1 << faces[8*f+5])
				if (pair[offset] & axes) hidden++
			}
			assert.equal(hidden, 6)
		}
	}
	const x = cell([1, 0, 0, 0]), xy = cell([1, 1, 0, 0])
	const packing = createPacking()
	packing.reset([origin, x])
	const bend = packing.edit(xy)
	const ridge = 1 << (8 + 3) // +X, +Y
	assert.ok(new Uint32Array(bend.data)[8] & ridge)
	const flat = packing.edit({position:xy.position, color:null})
	assert.equal(new Uint32Array(flat.data)[8], 2)
	assert.equal(new Uint32Array(packVoxels([origin, {...x, color:[0,0,0,0]}]).data)[8], 0)
	assert.equal(new Uint32Array(packVoxels([voxel, x]).data)[8], 0)
})

test("focus settles without repeatedly crossing the target cell boundary", () => {
	const spring = Spring.create([1,0,0,0], game.focus4.frequency, game.focus4.damping)
	spring.target = [0,0,0,0]
	for (let i = 0; i < 60; i++) {
		Spring.updateAllSprings(1/60)
		assert.ok(spring.position[0] >= 0)
	}
	assert.equal(spring.position[0], 0)
})

test("adjacent transparent colors keep separate exterior materials and hide the shared cube", () => {
	for (let axis = 0; axis < 4; axis++) for (const alpha of [0.24, 0.5, 0.75]) {
		/** @type {import("../src/BuildFormat.js").Voxel} */
		const red = { position: [0,0,0,0], color: [1,0,0,0.5] }
		/** @type {import("../src/BuildFormat.js").Voxel} */
		const blue = { position: [0,0,0,0], color: [0,0,1,alpha] }
		blue.position[axis] = 1
		for (const [first, second] of [[red, blue], [blue, red]]) {
			const packing = createPacking()
			packing.reset([first])
			const {data} = packing.edit(second)
			assert.deepEqual(data.slice(0,96), packVoxels([first, second]).data)
			for (const [i, cell] of [first, second].entries()) {
				assert.deepEqual(new Float32Array(data, i*48+16, 4), new Float32Array(cell.color))
				assert.equal(new Uint32Array(data)[i*12+8], 1 << (2*axis + Number(cell === red)))
			}
			const removed = packing.edit({position:second.position, color:null})
			assert.deepEqual(removed.data.slice(0,48), packVoxels([first]).data)
		}
	}
})
