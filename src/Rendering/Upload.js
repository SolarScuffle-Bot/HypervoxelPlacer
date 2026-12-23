import { voxelBytes } from "./Geometry.js"

// Word 0 is the table offset, or zero for nine-word literal records.
// A compact record has four 4-bit coordinates, a 16-bit table index,
// and the original 32 ownership flags. Table entries retain all f32 bits.
export const uploadBytes = (/** @type {number} */ capacity) => 4 + 36 * capacity

/** @param {number} capacity */
export function createUpload(capacity) {
	const words = new Int32Array(uploadBytes(capacity) / 4)
	const table = 1 + 2 * capacity
	// Open addressing with spare space, capped by the 16-bit index.
	const buckets = new Uint32Array(2 ** Math.ceil(Math.log2(Math.min(capacity, 65536) * 2)))
	let size = 0

	/** @param {ArrayBuffer} data @param {number} offset @param {number} count
	 * @param {number} start @param {(word:number, data:Int32Array)=>void} write */
	return function upload(data, offset, count, start, write) {
		if (start >= count) return
		const src = new Int32Array(data, offset * voxelBytes, (count * voxelBytes) / 4)
		if (!start) {
			words[0] = table
			size = 0
			buckets.fill(0)
		}
		const previous = size
		if (words[0]) {
			for (let i = start; i < count; i++) {
				const k = 12 * i
				// Center chunks on multiples of 16 so builds around zero share a base.
				const x = (src[k] + 8) & ~15,
					y = (src[k + 1] + 8) & ~15
				const z = (src[k + 2] + 8) & ~15,
					w = (src[k + 3] + 8) & ~15
				// Mix high bits too, since chunk origins and f32 colors often share low bits.
				let hash =
					Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(w, 2654435761)
				for (let j = 4; j < 8; j++) hash = Math.imul(hash ^ src[k + j], 16777619)
				let slot = (hash ^ (hash >>> 16)) & (buckets.length - 1)
				while (buckets[slot]) {
					const p = table + (buckets[slot] - 1) * 8
					if (
						words[p] === x - 8 &&
						words[p + 1] === y - 8 &&
						words[p + 2] === z - 8 &&
						words[p + 3] === w - 8 &&
						words[p + 4] === src[k + 4] &&
						words[p + 5] === src[k + 5] &&
						words[p + 6] === src[k + 6] &&
						words[p + 7] === src[k + 7]
					)
						break
					slot = (slot + 1) & (buckets.length - 1)
				}
				let id = buckets[slot] - 1
				if (id < 0) {
					id = size
					if (id >= 65536 || (id + 1) * 8 > count * 7) {
						// Unique colors or sparse builds can make the table larger than literals.
						words[0] = 0
						start = 0
						size = 0
						break
					}
					buckets[slot] = ++size
					const p = table + id * 8
					words[p] = x - 8
					words[p + 1] = y - 8
					words[p + 2] = z - 8
					words[p + 3] = w - 8
					words.set(src.subarray(k + 4, k + 8), p + 4)
				}
				words[1 + 2 * i] =
					(src[k] + 8 - x) |
					((src[k + 1] + 8 - y) << 4) |
					((src[k + 2] + 8 - z) << 8) |
					((src[k + 3] + 8 - w) << 12) |
					(id << 16)
				words[2 + 2 * i] = src[k + 8]
			}
		}
		if (!words[0]) {
			for (let i = start; i < count; i++) words.set(src.subarray(12 * i, 12 * i + 9), 1 + 9 * i)
		}
		const stride = words[0] ? 2 : 9
		const first = start ? 1 + stride * start : 0
		write(first, words.subarray(first, 1 + stride * count))
		if (size > previous) {
			const p = table + previous * 8
			write(p, words.subarray(p, table + size * 8))
		}
	}
}
