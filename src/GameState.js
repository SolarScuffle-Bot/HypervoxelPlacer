import * as Spring from "./Math/Spring.js"
import * as M4 from "./Math/Mat4D.js"
import { parseSnapshot, SNAPSHOT_VERSION, gridPoint, validColor } from "./BuildFormat.js"

export const CURRENT_PROJECTION_PERSPECTIVE = 0
export const CURRENT_PROJECTION_ORTHOGONAL = 1
export let currentProjection4 = 0
export let currentProjection5 = 0
export let use_hopf_coordinates = false

export const CURRENT_CAMERA_4 = 0
export const CURRENT_CAMERA_5 = 1

export let currentCamera = CURRENT_CAMERA_4

export const xy3 = Spring.create(Math.PI / 3, 40, 0.5)
export const yz3 = Spring.create(Math.PI / 3, 40, 0.5)
export const distance3 = Spring.create(3, 20, 0.75)

export const xy4 = Spring.create(0, 40, 0.5)
export const yz4 = Spring.create(0, 40, 0.5)
export const zx4 = Spring.create(0, 20, 0.75)
export const wx4 = Spring.create(0, 40, 0.5)
export const wy4 = Spring.create(0, 40, 0.5)
export const wz4 = Spring.create(0, 20, 0.75)

// Avoid recrossing a cell boundary as the projection eye settles.
export const focus4 = Spring.create(M4.ZERO, 40, 1)
export const distance4 = Spring.create(2, 20, 0.75)

export let zeta1 = 0
export let zeta2 = 0
export const eta = Spring.create(Math.PI / 4, 20, 0.75)

/** @type {Map<string, { position: Vector4, color: RGBA }>} */
const hypervoxels = new Map()
export let revision = 0
/** @typedef {{position:Vector4, color:RGBA | null}} Edit */
/** @type {Edit | undefined} */
let lastEdit

// A load, a new renderer or multiple edits between frames require a fresh snapshot.
/** @param {number} since @returns {Edit | import("./BuildFormat.js").Voxel[]} */
export function getSceneChange(since) {
	if (!lastEdit || since !== revision - 1) return getHypervoxels()
	return { position: [...lastEdit.position], color: lastEdit.color && [...lastEdit.color] }
}

export function hasVoxelAtCursor() {
	return hypervoxels.has(focus4.target.join(","))
}

/** @returns {{ position: Vector4, color: RGBA }[]} */
export function getHypervoxels() {
	return Array.from(hypervoxels.values(), voxel => ({
		position: [...voxel.position],
		color: [...voxel.color],
	}))
}

/**
 * Toggle a voxel at a grid position.
 * @param {Vector4} position
 * @param {RGBA} color
 * @returns {"added" | "removed"}
 */
export function toggleHypervoxel(position, color) {
	if (!gridPoint(position) || !validColor(color)) throw new Error("Invalid voxel")
	const key = position.join(",")
	if (hypervoxels.delete(key)) {
		lastEdit = { position: [...position], color: null }
		revision++
		return "removed"
	}
	/** @type {import("./BuildFormat.js").Voxel} */
	const voxel = { position: [...position], color: [...color] }
	lastEdit = voxel
	hypervoxels.set(key, voxel)
	revision++
	return "added"
}

export function hasInvisibleVoxels() {
	for (const voxel of hypervoxels.values()) if (!voxel.color[3]) return true
	return false
}

export let viewRevision = 0
export function switchCamera() {
	viewRevision++
	currentCamera = currentCamera === CURRENT_CAMERA_4 ? CURRENT_CAMERA_5 : CURRENT_CAMERA_4
}
export function toggleHopf() {
	viewRevision++
	use_hopf_coordinates = !use_hopf_coordinates
}
/** @param {number} dx @param {number} dy */
export function rotateHopf(dx, dy) {
	viewRevision++
	zeta1 += dx
	zeta2 += dy
}

/** @param {0|1} projection4 @param {0|1} projection5 */
export function setProjection(projection4, projection5) {
	viewRevision++
	currentProjection4 = projection4
	currentProjection5 = projection5
}

function cameraTargets() {
	return {
		version: SNAPSHOT_VERSION,
		currentCamera, use_hopf_coordinates, currentProjection4, currentProjection5,
		xy3: xy3.target,
		yz3: yz3.target,
		distance3: distance3.target,
		xy4: xy4.target,
		yz4: yz4.target,
		zx4: zx4.target,
		wx4: wx4.target,
		wy4: wy4.target,
		wz4: wz4.target,
		focus4: [...focus4.target],
		distance4: distance4.target,
		zeta1,
		zeta2,
		eta: eta.target,
	}
}

export function getSnapshotState() {
	return { ...cameraTargets(), hypervoxels: getHypervoxels() }
}

let loadSequence = 0
export function cancelLoad() { loadSequence++ }

/** @param {Pick<File,"text">} file */
export async function loadStateFile(file) {
	const sequence = ++loadSequence
	const previousRevision = revision
	const previousView = viewRevision
	const before = JSON.stringify(cameraTargets())
	let text
	try {
		text = await file.text()
	} catch (error) {
		if (sequence !== loadSequence) return false
		throw error
	}
	if (sequence !== loadSequence) return false
	if (previousRevision !== revision || previousView !== viewRevision || before !== JSON.stringify(cameraTargets())) throw new Error("Build changed while loading. Please retry.")
	let parsed
	try {
		parsed = JSON.parse(text)
	} catch {
		throw new Error("The selected file is not valid JSON.")
	}
	const { snapshot, voxels } = parseSnapshot(parsed)
	const camera = { xy3, yz3, distance3, xy4, yz4, zx4, wx4, wy4, wz4, distance4, eta }
	for (const name of /** @type {(keyof typeof camera)[]} */ (Object.keys(camera))) {
		const saved = snapshot[name]
		if (saved === undefined) continue
		camera[name].target = saved
		camera[name].velocity = 0
	}
	focus4.target = snapshot.focus4
	focus4.velocity = [0, 0, 0, 0]
	currentProjection4 = snapshot.currentProjection4
	currentProjection5 = snapshot.currentProjection5
	use_hopf_coordinates = snapshot.use_hopf_coordinates
	currentCamera = snapshot.currentCamera ?? currentCamera
	zeta1 = snapshot.zeta1
	zeta2 = snapshot.zeta2
	lastEdit = undefined
	hypervoxels.clear()
	for (const voxel of voxels) hypervoxels.set(voxel.position.join(","), voxel)
	revision++
	return true
}

export function resetCamera() {
	viewRevision++
	xy4.target = 0
	yz4.target = 0
	zx4.target = 0
	wx4.target = 0
	wy4.target = 0
	wz4.target = 0
	distance4.target = 2
	zeta1 = 0
	zeta2 = 0
	eta.target = Math.PI / 4
}

/** State for rendering between the current spring position and its target. */
export function getRenderState() {
	return {
		use_hopf_coordinates, zeta1, zeta2, eta: eta.position, currentProjection4, currentProjection5,
		xy3: xy3.position,
		yz3: yz3.position,
		distance3: distance3.position > 0 ? distance3.position : distance3.target,
		xy4: xy4.position,
		yz4: yz4.position,
		zx4: zx4.position,
		wx4: wx4.position,
		wy4: wy4.position,
		wz4: wz4.position,
		focus4: /** @type {Vector4} */ ([...focus4.position]),
		distance4: distance4.position > 0 ? distance4.position : distance4.target,
	}
}
