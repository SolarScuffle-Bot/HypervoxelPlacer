export const SNAPSHOT_VERSION = 1
// The GPU subtracts integer coordinates before converting to float. Leave one sign bit for the difference.
export const MAX_COORDINATE = 0x3fffffff
// Below normal f32 range the GPU can flush a positive perspective divisor to zero.
export const MIN_DISTANCE = 2 ** -126
export const MAX_DISTANCE = 2 ** 30
/** @typedef {{position: Vector4, color: RGBA}} Voxel */

/** @param {unknown} value @returns {value is number} */
function finite(value) {
	return typeof value === "number" && Number.isFinite(value)
}

/** @param {unknown} value @returns {value is Vector4} */
export function gridPoint(value) {
	return Array.isArray(value) && value.length === 4 &&
		value.every(n => Number.isInteger(n) && Math.abs(n) <= MAX_COORDINATE)
}

/** @param {unknown} value @returns {value is RGBA} */
export function validColor(value) {
	return Array.isArray(value) && value.length === 4 && value.every(n => finite(n) && n >= 0 && n <= 1)
}

/** @param {unknown} value @returns {RGBA | null} */
function normalizedColor(value) {
	if (validColor(value)) return [...value]

	if (typeof value === "string") {
		const legacy = /^hsla\(([\d.e+-]+),\s*([\d.e+-]+)%,\s*([\d.e+-]+)%,\s*([\d.e+-]+)\)$/i.exec(value)
		if (legacy) {
			const [h, s, l, a] = legacy.slice(1).map(Number)
			if (h >= 0 && h <= 360 && s >= 0 && s <= 100 && l >= 0 && l <= 100 && a >= 0 && a <= 1)
				return hslaToRgba(h, s, l, a)
			return null
		}
		const match = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(value)
		if (match) {
			let hex = match[1]
			if (hex.length <= 4) hex = Array.from(hex, digit => digit + digit).join("")
			if (hex.length === 6) hex += "ff"
			return /** @type {RGBA} */ ([0, 2, 4, 6].map(index => parseInt(hex.slice(index, index + 2), 16) / 255))
		}
	}
	return null
}

/** CSS for the original Canvas reader, exact channels for the WebGPU reader.
 * @param {RGBA} color */
function cssColor(color) {
	return "#" + color.map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("")
}

/** @param {{hypervoxels: Voxel[]}} state */
export function serializeSnapshot(state) {
	return JSON.stringify({
		...state, hypervoxels: state.hypervoxels.map(({ position, color }) =>
			({ position, color: cssColor(color), rgba: color }))
	})
}

/** @param {unknown} raw @param {number} index @param {boolean} legacy @returns {Voxel} */
function parseVoxel(raw, index, legacy) {
	if (legacy && gridPoint(raw)) return { position: [...raw], color: [1, 1, 1, 68 / 255] }
	if (!raw || typeof raw !== "object" || !("position" in raw) || !("color" in raw) || !gridPoint(raw.position))
		throw new Error("Invalid hypervoxel at index " + index)
	const color = normalizedColor(raw.color)
	if (!color) throw new Error("Invalid color at index " + index)
	if ("rgba" in raw) {
		if (!validColor(raw.rgba) || cssColor(raw.rgba) !== raw.color)
			throw new Error("Inconsistent color at index " + index)
		return { position: [...raw.position], color: [...raw.rgba] }
	}
	return { position: [...raw.position], color }
}

/** @param {unknown} value */
export function parseSnapshot(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a build object.")
	const data = /** @type {Record<string, unknown>} */ (value)
	const legacy = data.version === undefined || data.version === 0
	if (!legacy && data.version !== SNAPSHOT_VERSION) throw new Error("Unsupported build version.")
	if (!Array.isArray(data.hypervoxels)) throw new Error("Missing hypervoxels.")
	if (!gridPoint(data.focus4)) throw new Error("Invalid focus4 position.")

	/** @param {string} key */
	function angle(key) {
		const n = data[key]
		if (!finite(n)) throw new Error("Invalid or missing " + key)
		// Reduce only values that would overflow the spring integrator.
		return Math.abs(n) > Number.MAX_VALUE / 1e6 ? n % (2 * Math.PI) : n
	}
	/** @param {string} key */
	function distance(key) {
		const n = data[key]
		if (!finite(n) || n < MIN_DISTANCE || n > MAX_DISTANCE) throw new Error("Invalid " + key)
		return n
	}
	/** @param {string} key */
	function mode(key) {
		const n = data[key]
		if (n !== 0 && n !== 1) throw new Error("Invalid " + key)
		return n
	}
	const hopf = data.use_hopf_coordinates === undefined ? false : data.use_hopf_coordinates
	if (typeof hopf !== "boolean") throw new Error("Invalid Hopf mode.")
	const snapshot = {
		xy4: angle("xy4"), yz4: angle("yz4"), zx4: angle("zx4"),
		wx4: angle("wx4"), wy4: angle("wy4"), wz4: angle("wz4"),
		zeta1: angle("zeta1"), zeta2: angle("zeta2"), eta: angle("eta"),
		focus4: data.focus4, distance4: distance("distance4"),
		currentCamera: legacy && data.currentCamera === undefined ? undefined : mode("currentCamera"),
		xy3: legacy && data.xy3 === undefined ? undefined : angle("xy3"),
		yz3: legacy && data.yz3 === undefined ? undefined : angle("yz3"),
		distance3: legacy && data.distance3 === undefined ? undefined : distance("distance3"),
		currentProjection4: data.currentProjection4 === undefined ? 0 : mode("currentProjection4"),
		currentProjection5: data.currentProjection5 === undefined ? 0 : mode("currentProjection5"),
		use_hopf_coordinates: hopf,
	}
	const positions = new Set()
	const voxels = data.hypervoxels.map((raw, index) => {
		const voxel = parseVoxel(raw, index, legacy)
		const key = voxel.position.join()
		if (positions.has(key)) throw new Error("Duplicate position at " + key)
		positions.add(key)
		return voxel
	})
	return { snapshot, voxels }
}

/** @param {number} hue @param {number} saturation @param {number} lightness @param {number} alpha @returns {RGBA} */
export function hslaToRgba(hue, saturation, lightness, alpha) {
	const l = lightness / 100
	const chroma = saturation / 100 * Math.min(l, 1 - l)
	/** @param {number} offset */
	function channel(offset) {
		const k = (offset + hue / 30) % 12
		return l - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))
	}
	return [channel(0), channel(8), channel(4), alpha]
}
