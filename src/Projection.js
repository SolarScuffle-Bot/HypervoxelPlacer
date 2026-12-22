import { MAX_COORDINATE } from "./BuildFormat.js"
import * as M3 from "./Math/Mat3D.js"
import * as M4 from "./Math/Mat4D.js"
import * as M5 from "./Math/Mat5D.js"

export const cameraBytes = 240

/** @typedef {ReturnType<typeof cameraMatrices>} Camera */
/** @typedef {ReturnType<import("./GameState.js").getRenderState>} View */

/** @param {View} state @returns {Matrix5} */
function orbit(state) {
	const d = -state.distance4
	if (state.use_hopf_coordinates) {
		const a = d * Math.sin(state.eta), b = d * Math.cos(state.eta)
		return M5.lookAt([a * Math.cos(state.zeta1), a * Math.sin(state.zeta1),
		b * Math.cos(state.zeta2), b * Math.sin(state.zeta2)], M4.ZERO)
	}
	return M5.mul_5x5s(
		M5.translate(state.focus4),
		M5.rotate_xy(state.xy4), M5.rotate_yz(state.yz4), M5.rotate_zx(state.zx4),
		M5.rotate_wz(state.wz4), M5.rotate_wy(state.wy4), M5.rotate_wx(state.wx4),
		M5.lookAt([d, d, d, d], M4.ZERO),
	)
}

/** @param {View} state @param {number} width @param {number} height */
export function cameraMatrices(state, width, height, clip4D = true) {
	const camera5 = orbit(state)
	const eye = M5.getPosition4(camera5)
	const forward = M5.getForward4(camera5)
	const camera4 = M4.mul_4x4s(M4.rotate_xy(state.xy3), M4.rotate_yz(state.yz3),
		M4.lookAt([0, 0, state.distance3], M3.ZERO))
	const distance = state.distance4 * (state.use_hopf_coordinates ? 1 : 2)
	const near = Math.min(1, distance / 2)
	const far = Math.max(20, distance + 10)
	const f = Math.max(20, state.distance3 + 10)
	const n = Math.min(0.1, state.distance3 / 2)
	const unit = 2 * Math.min(width, height)
	const x = unit / width, y = unit / height
	// The original Canvas renderer divided by projected Z at each step.
	// Put that denominator in clip.w and use a separate monotone depth for WebGPU.
	const a = f / (f - n)
	const shear = Math.SQRT1_2
	// Shear relative to the focus plane so orthogonal modes keep the cursor centered.
	/** @type {Matrix4} */
	const lens = state.currentProjection4
		? [x, 0, 0, 0, 0, y, 0, 0, x * shear, y * shear, 1 / f, 0, -x * shear * state.distance3, -y * shear * state.distance3, 0, 1]
		: [x, 0, 0, 0, 0, y, 0, 0, 0, 0, a, a, 0, 0, -n * (a + 1), -n * a]
	const project3 = M4.mul_4x4(lens, M4.inverse(camera4))
	const basis = M5.trim_4x4(camera5)
	const rotation = /** @type {Matrix4} */ (basis.map((_, i) => basis[4 * (i % 4) + Math.floor(i / 4)]))
	const k = far / (far - near)
	/** @type {Matrix4} */
	const lens4 = state.currentProjection5
		? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, shear, -shear, 0, 0]
		: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k]
	const screen4 = M4.mul_4x4(lens4, rotation)
	/** @type {Vector4} */
	const origin4 = state.currentProjection5
		? [-distance * shear, distance * shear, 0, 1] : [0, 0, 0, -near * k]
	const clip = M4.mul_4x4(project3, screen4)
	const offset = M4.mul_4x4_4x1(project3, origin4)
	// Subtract the integer part before converting to floats, including in the shader.
	const uniforms = new ArrayBuffer(cameraBytes)
	const transforms = new Float32Array(uniforms, 0, 28)
	const anchor = new Int32Array(uniforms, 112, 4)
	const range = new Float32Array(uniforms, 128, 2)
	const count = new Uint32Array(uniforms, 136, 1)
	// The perspective denominator vanishes at the near plane, ahead of the orbit eye.
	// Orthogonal rays are parallel to the kernel of the sheared lens.
	const view4 = new Float32Array(uniforms, 224, 4)
	for (let i = 0; i < 4; i++)
		view4[i] = state.currentProjection5 ? forward[i] + shear * (basis[i + 4] - basis[i]) : near * forward[i]
	// Hopf lookAt can select either handedness. Expand the determinant along
	// the largest forward component (the basis is orthonormal).
	const row = forward.map(Math.abs).indexOf(Math.max(...forward.map(Math.abs)))
	/** @param {number} col */
	const minor = col => /** @type {Vector3} */ (basis.slice(col, col + 4).filter((_, i) => i !== row))
	const handedness = Math.sign((-1) ** (row + 3) * forward[row] * M3.dot(minor(0), M3.cross(minor(4), minor(8))))
	new Float32Array(uniforms, 140, 1)[0] = handedness * (state.currentProjection5 ? 2 : 1)
	transforms.set(clip)
	transforms.set(offset, 16)
	transforms.set(forward, 20)
	for (let i = 0; i < 4; i++) {
		anchor[i] = Math.max(-MAX_COORDINATE, Math.min(MAX_COORDINATE, Math.round(eye[i])))
		transforms[24 + i] = eye[i] - anchor[i]
	}
	range[0] = near
	range[1] = far
	// With clipping disabled the six side distances are constant and positive.
	const screen = new Float32Array(uniforms, 144, 20)
	if (clip4D) {
		screen.set(screen4)
		screen.set(origin4, 16)
	} else screen[19] = 1
	const focus = state.use_hopf_coordinates ? M4.ZERO : state.focus4
	const focusScale = state.currentProjection5 ? 1 : k * (distance - near)
	return { view4, handedness, parallel: !!state.currentProjection5, focus, focusScale, project3, clip4D, screen4, origin4, clip, eye, forward, near, far, offset, uniforms, count, transforms, anchor, range }
}

/** @param {Camera} camera @param {Vector4} position */
export function projectGuide(camera, position) {
	const relative = M4.sub(position, camera.eye)
	const depth = M4.dot(camera.forward, relative)
	const point = [...M4.add(M4.mul_4x4_4x1(camera.clip, relative), camera.offset), depth - camera.near, camera.far - depth]
	if (camera.clip4D) {
		const [x, y, z, w] = M4.add(M4.mul_4x4_4x1(camera.screen4, relative), camera.origin4)
		point.push(w + x, w - x, w + y, w - y, w + z, w - z)
	}
	return point
}

/** @param {number[]} a @param {number[]} b */
// Clip before dividing by w so an axis can cross the near plane without disappearing.
export function clipGuide(a, b) {
	let start = 0, end = 1
	/** @param {number} x @param {number} y */
	function plane(x, y) {
		if (x < 0 && y < 0) return false
		if (x < 0) start = Math.max(start, x / (x - y))
		if (y < 0) end = Math.min(end, x / (x - y))
		return start <= end
	}
	if (!plane(a[2], b[2]) || !plane(a[3] - a[2], b[3] - b[2])) return null
	for (let i = 4; i < a.length; i++) if (!plane(a[i], b[i])) return null
	/** @param {number} t */
	const point = t => a.slice(0, 4).map((x, i) => x + t * (b[i] - x))
	return [point(start), point(end)]
}

/** Choose a 1–2–5 interval from the world scale at the focal plane.
 * @param {Camera} camera @param {number} pixels */
export function gridScale(camera, pixels) {
	const radius = camera.focusScale
	const w = radius * camera.project3[15]
	// Target about 105 CSS pixels per interval at the focal plane, down to one voxel.
	const desired = Math.max(1, 105 * w / pixels)
	const decade = 10 ** Math.floor(Math.log10(desired))
	const fraction = desired / decade
	const step = decade * (fraction < 1.5 ? 1 : fraction < 3.5 ? 2 : fraction < 7.5 ? 5 : 10)
	return { step, radius }
}

/** Voxel centers are integers. Keep every grid level on half-integer boundaries.
 * Each additional coordinate multiplies the number of lines in the other axes.
 * @param {number} center @param {number} step */
export function gridTicks(center, step) {
	const phase = -0.5
	const first = Math.ceil((center - phase) / step - 2)
	const last = Math.floor((center - phase) / step + 2)
	const ticks = []
	for (let i = first; i <= last; i++) ticks.push(phase + i * step)
	return ticks
}

/** Intersect a projected 4D lattice line with the intermediate cube.
 * @param {Camera} camera @param {Vector4} point @param {number} axis */
export function gridSegment(camera, point, axis) {
	const q = M4.add(M4.mul_4x4_4x1(camera.screen4, M4.sub(point, camera.eye)), camera.origin4)
	const d = camera.screen4.slice(4 * axis, 4 * axis + 4)
	// q + t*d describes the line in homogeneous coordinates. Eliminate t
	// to get its direction after division, even if q itself lies at w=0.
	const direction = [0, 1, 2].map(i => d[i] * q[3] - q[i] * d[3])
	const magnitude = direction.map(Math.abs)
	const pivot = magnitude.indexOf(Math.max(...magnitude))
	if (!direction[pivot]) return null
	// Anchor the line where its strongest component crosses zero.
	const origin = direction.map((_, i) => (q[i] * d[pivot] - d[i] * q[pivot]) / direction[pivot])
	let low = -Infinity, high = Infinity
	for (let i = 0; i < 3; i++) {
		if (direction[i] === 0) {
			if (Math.abs(origin[i]) > 1) return null
			continue
		}
		const a = (-1 - origin[i]) / direction[i]
		const b = (1 - origin[i]) / direction[i]
		low = Math.max(low, Math.min(a, b))
		high = Math.min(high, Math.max(a, b))
		if (low >= high) return null
	}
	/** @param {number} t @returns {Vector4} */
	const endpoint = t => [origin[0] + t * direction[0], origin[1] + t * direction[1], origin[2] + t * direction[2], 1]
	return [endpoint(low), endpoint(high)]
}
