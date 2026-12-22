import * as Canvas from "./Canvas.js"
import * as Input from "./Input.js"
import * as Ui from "./Ui.js"
import * as M4 from "./Math/Mat4D.js"
import * as Sound from "./Sound.js"
import { MAX_COORDINATE, MIN_DISTANCE, MAX_DISTANCE, serializeSnapshot } from "./BuildFormat.js"
import {
	currentCamera, CURRENT_CAMERA_4, CURRENT_CAMERA_5, switchCamera, rotateHopf, toggleHopf, resetCamera,
	xy3, yz3, distance3, xy4, yz4, zx4, wx4, wy4, wz4, eta, focus4, distance4,
	toggleHypervoxel, loadStateFile, getSnapshotState, hasInvisibleVoxels,
} from "./GameState.js"

export function saveState() {
	const snapshot = getSnapshotState()
	const link = document.createElement("a")
	const file = new Blob([serializeSnapshot(snapshot)], { type: "application/json" })
	const url = URL.createObjectURL(file)
	link.href = url
	link.download = "hypervoxel_build.json"
	try {
		link.click()
	} finally {
		setTimeout(() => URL.revokeObjectURL(url), 0)
	}
}

Input.connect_keydownonce(() => {
	switchCamera()
	Sound.SUCCESS_SOUND.play()
	if (Input.keys_down.has("ShiftLeft")) Sound.SOFT_CLICK_SOUND.play()
}, "KeyZ")

/** @type {[string, Vector4][]} */
const moveKeys = [
	["KeyD", [1, 0, 0, 0]], ["KeyA", [-1, 0, 0, 0]],
	["KeyW", [0, 1, 0, 0]], ["KeyS", [0, -1, 0, 0]],
	["KeyE", [0, 0, 1, 0]], ["KeyQ", [0, 0, -1, 0]],
	["KeyR", [0, 0, 0, 1]], ["KeyF", [0, 0, 0, -1]],
]
for (const [key, delta] of moveKeys) {
	// The slider-era bindings intentionally remain one-shot for D.
	const connect = key === "KeyD" ? Input.connect_keydownonce : Input.connect_keydown
	connect(() => {
		const next = M4.add(focus4.target, delta)
		if (next.some(x => Math.abs(x) > MAX_COORDINATE)) return Ui.setMessage("Grid limit reached.")
		focus4.target = next
		Sound.playRandomSoundFrom(Sound.MOVE_SOUNDS)
	}, key)
}

Input.connect_keydown(e => {
	if (e.code !== "ArrowUp" && e.code !== "ArrowDown") return
	const direction = e.code === "ArrowUp" ? -1 : 1
	distance4.target = zoom(distance4.target, direction)
	if (!Sound.ZOOM_SOUND.audio.loop) {
		Sound.ZOOM_SOUND.audio.loop = true
		Sound.ZOOM_SOUND.play()
	}
}, "ArrowUp", "ArrowDown")
Input.connect_keyup(() => { Sound.ZOOM_SOUND.audio.loop = false }, "ArrowUp", "ArrowDown")

Input.connect_keydownonce(() => {
	toggleHypervoxel(focus4.target, Ui.getPlacementColor())
	Sound.HARD_CLICK_SOUND.play()
}, "Space")

Input.connect_keydownonce(() => {
	resetCamera()
	Sound.playRandomSoundFrom(Sound.RESET_MOVE_SOUNDS)
}, "ControlLeft")
Input.connect_keydownonce(() => {
	focus4.target = M4.ZERO
	Sound.playRandomSoundFrom(Sound.RESET_MOVE_SOUNDS)
}, "ControlRight")
Input.connect_keyup(() => {
	if (currentCamera === CURRENT_CAMERA_5) Sound.SOFT_CLICK_SOUND.play()
}, "ShiftLeft")

Input.connect_keydownonce(toggleHopf, "KeyH")
Input.connect_keydownonce(saveState, "Digit9")
Input.connect_keydownonce(() => {
	const input = document.createElement("input")
	input.type = "file"
	input.accept = "application/json,.json"
	input.onchange = () => {
		const file = input.files?.[0]
		if (!file || !Input.isEnabled()) return
		void loadStateFile(file).then(loaded => {
			if (loaded) Ui.setMessage(hasInvisibleVoxels() ? "Loaded build contains invisible voxels." : "")
		}).catch(error => Ui.setMessage(error.message ?? String(error)))
	}
	input.click()
}, "Digit0")

/** @type {(() => void) | null} */
let stopDragging = null
Input.connect_mousedown(event => {
	if (event.target !== Canvas.canvas || Ui.get_guitype_hovered(null)) return
	stopDragging?.()
	stopDragging = Input.connect_mousemove(() => {
		const dx = Input.mouse[0] - Input.lastMouse[0]
		const dy = Input.mouse[1] - Input.lastMouse[1]
		const pointerScale = Math.min(Canvas.canvas.clientWidth, Canvas.canvas.clientHeight)
		const scale = pointerScale > 0 ? 1 / pointerScale : 0
		if (currentCamera === CURRENT_CAMERA_4) {
			xy3.target += dx * scale
			yz3.target = Math.max(0, Math.min(Math.PI, yz3.target - dy * scale))
		} else {
			if (Input.keys_down.has("ShiftLeft")) {
				wx4.target += dx * scale
				wy4.target -= dy * scale
			} else {
				xy4.target += dx * scale
				yz4.target += dy * scale
			}
			rotateHopf(dx * scale, -dy * scale)
		}
	})
}, "left")
Input.connect_mouseup(() => {
	stopDragging?.()
	stopDragging = null
}, "left")

/** @param {number} distance @param {number} direction */
function zoom(distance, direction) {
	const next = distance * 1.1 ** direction
	return next >= MIN_DISTANCE && next <= MAX_DISTANCE ? next : distance
}

Input.connect_wheel(event => {
	const direction = Math.sign(event.deltaY)
	if (!direction) return
	if (currentCamera === CURRENT_CAMERA_4) {
		distance3.target = zoom(distance3.target, direction)
	} else {
		const plane = Input.keys_down.has("ShiftLeft") ? wz4 : zx4
		plane.target += Math.PI / 16 * direction
		eta.target = Math.max(0, Math.min(Math.PI / 2, eta.target + Math.PI / 32 * direction))
	}
})
