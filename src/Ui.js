import * as Canvas from "./Canvas.js"
import * as Spring from "./Math/Spring.js"
import * as Sound from "./Sound.js"
import * as Input from "./Input.js"
import * as GameState from "./GameState.js"

import { hslaToRgba } from "./BuildFormat.js"

const C = Canvas.hud

export let cameraDisplaySizeSpring = Spring.create(0, 10, 0.5)

export let renderOriginAxes = true
export let render4DCursor = true
export let renderCoordinateLabels = false
export let clip4D = true
export let renderGrid = false
export let renderUi = true

export const UI_SLIDER = 0

const TAU = 2 * Math.PI

/**
 * @typedef {UI_SLIDER} GuiType
 * @typedef {{
* 	minX: number,
* 	minY: number,
* 	maxX: number,
* 	maxY: number,
* 	alpha: number,
* 	width: number,
* 	diameter: number,
* 	stroke: number,
* 	steps: number,
* 	color: ((alpha: number) => string),
*   guitype: GuiType,
* }} Slider
 */

const gui = {
	/** @type {Slider[]} */
	sliders: [],
}

/**
 * @param {{
* 	minX: number,
* 	minY: number,
* 	maxX: number,
* 	maxY: number,
* 	alpha: number,
* 	width: number,
* 	diameter: number,
* 	stroke: number,
* 	steps: number,
* 	color: ((alpha: number) => string),
* }} slider
* @return {Slider}
*/
function new_slider(slider) {
	/** @type {Slider} */
	const newSlider = { ...slider, guitype: UI_SLIDER }
	gui.sliders.push(newSlider)
	round_slider_alpha(newSlider)
	return newSlider
}

/**
 * @param {Slider} slider
 */
export function remove_slider(slider) {
	const i = gui.sliders.lastIndexOf(slider)
	if (i === -1) return

	if (dragged === slider) disconnect_dragging()
	gui.sliders.splice(i, 1)
	revision++
}

/** @param {number} left */
function sliderBounds(left) {
	return {
		minX: -Canvas.uw * left, maxX: -Canvas.uw * left,
		minY: Canvas.uh * 20, maxY: -Canvas.uh * 20,
		width: Canvas.umin * 2, diameter: Canvas.umin * 3,
	}
}

const hueSteps = 15
const hueScale = 360 * (hueSteps - 1) / hueSteps
let sliderHue = 0
export const hue_slider = new_slider({
	...sliderBounds(45),
	alpha: 0,
	stroke: 2,
	steps: hueSteps,
	color: a => { return `hsl(${hueScale * a}, 50%, 50%)` }
})

let sliderSaturation = 0
export const saturation_slider = new_slider({
	...sliderBounds(42.5),
	alpha: 0.5,
	stroke: 2,
	steps: 6,
	color: a => { return `hsl(${sliderHue}, ${100 * a}%, 50%)` }
})

let sliderLightness = 0
export const lightness_slider = new_slider({
	...sliderBounds(40),
	alpha: 0.5,
	stroke: 2,
	steps: 8,
	color: a => { return `hsl(${sliderHue}, ${sliderSaturation}%, ${100 * a}%)` }
})

const alphaScale = 0.95
export const alpha_slider = new_slider({
	...sliderBounds(37.5),
	alpha: 0.75, // Center of the fifth of six bars (76% transparency).
	stroke: 2,
	steps: 6,
	color: a => { return `hsla(${sliderHue}, ${sliderSaturation}%, ${sliderLightness}%, ${1 - alphaScale * a})` }
})

export function get_all_gui_hovered_over() {
	const [mouseX, mouseY] = Input.mouse

	/** @type {(Slider)[]} */
	const hovered = []
	if (!renderUi) return hovered
	for (const slider of gui.sliders) {
		{
			const bx = (slider.maxX - slider.minX) * slider.alpha + slider.minX
			const by = (slider.maxY - slider.minY) * slider.alpha + slider.minY
			const mx = mouseX - bx
			const my = mouseY - by
			const distance = Math.hypot(mx, my)
			if (distance < slider.diameter * 0.5) {
				hovered.push(slider)
				continue
			}
		}

		{
			const mx = mouseX - slider.minX
			const my = mouseY - slider.minY
			const dx = slider.maxX - slider.minX
			const dy = slider.maxY - slider.minY
			const alpha = (mx * dx + my * dy) / (dx * dx + dy * dy)

			const tx = mx - dx * alpha
			const ty = my - dy * alpha
			const beta = Math.hypot(tx, ty)

			if (0 <= alpha && alpha <= 1 && 0 <= beta && beta <= slider.width * 0.5) {
				hovered.push(slider)
				continue
			}
		}
	}

	return hovered
}

/**
 * @param {?GuiType} guitype
 * @param {true} [behindOthers]
 */
export function get_guitype_hovered(guitype, behindOthers) {
	const hovered = get_all_gui_hovered_over()
	if (hovered.length === 0) return null
	if (guitype === null || hovered[0].guitype == guitype) return hovered[0]
	if (behindOthers === true) {
		for (let i = 1; i < hovered.length; i++) {
			if (hovered[i].guitype == guitype) return hovered[i]
		}
	}
	return null
}

/**
 * @param {Slider} slider
 * @param {number} targetX
 * @param {number} targetY
 */
function drag_slider(slider, targetX, targetY) {
	const deltaX = slider.maxX - slider.minX
	const deltaY = slider.maxY - slider.minY
	const offsetX = targetX - slider.minX
	const offsetY = targetY - slider.minY

	const dot = offsetX * deltaX + offsetY * deltaY
	const magsqr = 1 / (deltaX * deltaX + deltaY * deltaY)
	const projAlpha = Math.max(0, Math.min(1, dot * magsqr))
	slider.alpha = projAlpha
}
/**
 * @param {Slider} slider
 */
function round_slider_alpha(slider) {
	const steps = slider.steps
	const scaled = Math.floor(slider.alpha * steps)
	const clamped = Math.max(0, Math.min(steps - 1, scaled))
	const newAlpha = (clamped + 0.5) / steps
	slider.alpha = newAlpha
}

/**
 * @param {Slider} slider
 */
export function get_slider_color_alpha(slider) {
	const buttonColorAlpha = slider.steps === 1 ? 0 : (slider.alpha - 0.5) * slider.steps / (slider.steps - 1) + 0.5
	const clampedButtonColorAlpha = Math.max(0, Math.min(1, buttonColorAlpha))
	return clampedButtonColorAlpha
}

/**
 * @param {Slider} slider
 */
function render_slider(slider) {
	const sliderRadius = slider.width * 0.5
	const buttonRadius = slider.diameter * 0.5

	C.fillStyle = "#FFF"
	C.strokeStyle = "#FFF"
	C.lineWidth = slider.width + 2 * slider.stroke

	C.beginPath()
	C.ellipse(slider.minX, slider.minY, sliderRadius + slider.stroke, sliderRadius + slider.stroke, 0, 0, TAU)
	C.ellipse(slider.maxX, slider.maxY, sliderRadius + slider.stroke, sliderRadius + slider.stroke, 0, 0, TAU)
	C.fill()

	C.beginPath()
	C.moveTo(slider.minX, slider.minY)
	C.lineTo(slider.maxX, slider.maxY)
	C.stroke()

	const minColor = slider.color(0)
	C.fillStyle = minColor
	C.beginPath()
	C.ellipse(slider.minX, slider.minY, sliderRadius, sliderRadius, 0, 0, TAU)
	C.fill()

	if (slider.steps === 1) {
		C.beginPath()
		C.ellipse(slider.maxX, slider.maxY, sliderRadius, sliderRadius, 0, 0, TAU)
		C.fill()

		C.strokeStyle = minColor
		C.beginPath()
		C.moveTo(slider.minX, slider.minY)
		C.lineTo(slider.maxX, slider.maxY)
		C.stroke()

	} else {
		const maxColor = slider.color(1)
		C.fillStyle = maxColor
		C.beginPath()
		C.ellipse(slider.maxX, slider.maxY, sliderRadius, sliderRadius, 0, 0, TAU)
		C.fill()

		C.lineWidth = slider.width
		for (let i = 0; i < slider.steps; i++) {
			const lastAlpha = i / slider.steps
			const nextAlpha = (i + 1) / slider.steps
			const lastX = (slider.maxX - slider.minX) * lastAlpha + slider.minX
			const lastY = (slider.maxY - slider.minY) * lastAlpha + slider.minY
			const nextX = (slider.maxX - slider.minX) * nextAlpha + slider.minX
			const nextY = (slider.maxY - slider.minY) * nextAlpha + slider.minY

			const colorAlpha = i / (slider.steps - 1)
			const stepColor = slider.color(colorAlpha)
			C.strokeStyle = stepColor

			C.beginPath()
			C.moveTo(lastX, lastY)
			C.lineTo(nextX, nextY)
			C.stroke()
		}
	}

	const buttonX = (slider.maxX - slider.minX) * slider.alpha + slider.minX
	const buttonY = (slider.maxY - slider.minY) * slider.alpha + slider.minY

	C.fillStyle = "#FFF"
	C.beginPath()
	C.ellipse(buttonX, buttonY, buttonRadius + slider.stroke, buttonRadius + slider.stroke, 0, 0, TAU)
	C.fill()

	const buttonAlpha = get_slider_color_alpha(slider)
	const buttonColor = slider.color(buttonAlpha)
	C.fillStyle = buttonColor
	C.beginPath()
	C.ellipse(buttonX, buttonY, buttonRadius, buttonRadius, 0, 0, TAU)
	C.fill()
}

Input.connect_keydownonce(() => {
    cameraDisplaySizeSpring.velocity = 50
}, "KeyZ")

Input.connect_keydownonce(() => {
	disconnect_dragging()
	renderUi = !renderUi
	updateCursor()
	if (!renderUi) setMessage("")
    Sound.SOFT_CLICK_SOUND.play()
}, "Digit1")

Input.connect_keydownonce(() => {
    renderOriginAxes = !renderOriginAxes
    Sound.SOFT_CLICK_SOUND.play()
}, "Digit2")

Input.connect_keydownonce(() => {
    render4DCursor = !render4DCursor
    Sound.SOFT_CLICK_SOUND.play()
}, "Digit3")

Input.connect_keydownonce(() => {
    renderCoordinateLabels = !renderCoordinateLabels
    Sound.SOFT_CLICK_SOUND.play()
}, "Digit4")

Input.connect_keydownonce(() => {
    clip4D = !clip4D
    Sound.SOFT_CLICK_SOUND.play()
}, "Digit5")

Input.connect_keydownonce(() => {
    renderGrid = !renderGrid
    Sound.SOFT_CLICK_SOUND.play()
}, "Digit6")

/** @type {null | (() => void)} */
let dragging = null
/** @type {null | Slider} */
let dragged = null
function disconnect_dragging() {
	if (dragging === null) return

	dragging()
	dragging = null

	switch (dragged?.guitype) {
		case UI_SLIDER:
			round_slider_alpha(dragged)
			break
	}

	dragged = null
}

let rotating = false
export function updateCursor() {
	const cursor = !Input.isEnabled() ? "default"
		: dragged ? "grabbing"
		: !rotating && get_guitype_hovered(null) ? "grab" : "move"
	if (Canvas.canvas.style.cursor !== cursor) Canvas.canvas.style.cursor = cursor
}

// Input updates the pointer first. Hover alone should not invalidate the scene.
document.addEventListener("mousemove", updateCursor)

Input.connect_mousedown(e => {
	if (e.target !== Canvas.canvas) return

	disconnect_dragging()
	const gui = get_guitype_hovered(null)
	rotating = gui === null
	if (gui === null) {
		updateCursor()
		return
	}

	switch (gui.guitype) {
		case UI_SLIDER:
			dragging = Input.connect_mousemove(() => {
				drag_slider(gui, ...Input.mouse)
			})
			drag_slider(gui, ...Input.mouse)
			break
	}

	dragged = gui
	updateCursor()
}, "left")

Input.connect_mouseup(() => {
	rotating = false
	disconnect_dragging()
	updateCursor()
}, "left")

export function renderAll() {
	C.fillStyle = "#FFF"
	C.strokeStyle = Canvas.DEFAULT_COLOR
	C.lineWidth = 10

	const PADDING = 45

	C.textBaseline = "top"
	C.textAlign = "left"

	{
		const fontSize = Math.round(0.048 * Canvas.min) + cameraDisplaySizeSpring.position
		C.font = (GameState.currentCamera == GameState.CURRENT_CAMERA_5 ? "italic " : "") + `${fontSize}px cambria`

		const text = `${GameState.currentCamera == GameState.CURRENT_CAMERA_4 ? "3D Camera" : "4D Camera"}`
		const x = -Canvas.uw * PADDING
		const y = -Canvas.uh * (PADDING)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
	}

	C.font = `${0.024 * Canvas.min}px cambria`
	C.textAlign = "right"

	let topRightListOffset = 0

	{
		const text = `Toggle UI [1]`
		const x = Canvas.uw * PADDING
		const y = -Canvas.uh * (PADDING - topRightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		topRightListOffset += 5
	}

	{
		const text = `Toggle Origin Axes [2]`
		const x = Canvas.uw * PADDING
		const y = -Canvas.uh * (PADDING - topRightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		topRightListOffset += 5
	}

	{
		const text = `Toggle Cursor [3]`
		const x = Canvas.uw * PADDING
		const y = -Canvas.uh * (PADDING - topRightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		topRightListOffset += 5
	}

	{
		const text = `Show Axis Labels [4]`
		const x = Canvas.uw * PADDING
		const y = -Canvas.uh * (PADDING - topRightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		topRightListOffset += 5
	}

	for (const text of [
		`4D Clipping ${clip4D ? "On" : "Off"} [5]`,
		`4D Grid ${renderGrid ? "On" : "Off"} [6]`,
	]) {
		const x = Canvas.uw * PADDING
		const y = -Canvas.uh * (PADDING - topRightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		topRightListOffset += 5
	}

	{
		const text = `Save [9]`
		const x = Canvas.uw * PADDING
		const y = -Canvas.uh * (PADDING - topRightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		topRightListOffset += 5
	}

	{
		const text = `Load [0]`
		const x = Canvas.uw * PADDING
		const y = -Canvas.uh * (PADDING - topRightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		topRightListOffset += 5
	}

	C.font = `${Math.round(0.036 * Canvas.min)}px cambria`
	C.textBaseline = "bottom"
	C.textAlign = "left"

	let leftListOffset = 0

	{
		const text = `[LeftCtrl] Reorient 4D`
		const x = -Canvas.uw * PADDING
		const y = Canvas.uh * (PADDING - leftListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		leftListOffset += 5
	}

	if (GameState.currentCamera == GameState.CURRENT_CAMERA_5) {
		const text = `[Shift] Change Rotations`
		const x = -Canvas.uw * PADDING
		const y = Canvas.uh * (PADDING - leftListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		leftListOffset += 5
	}

	{
		const text = `[Space] ${GameState.hasVoxelAtCursor() ? "Delete" : "Place"}`
		const x = -Canvas.uw * PADDING
		const y = Canvas.uh * (PADDING - leftListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		leftListOffset += 5
	}

	{
		const text = `[Z] Switch Camera`
		const x = -Canvas.uw * PADDING
		const y = Canvas.uh * (PADDING - leftListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		leftListOffset += 5
	}

	C.textAlign = "center"

	{
		C.font = `${Math.round(0.048 * Canvas.min)}px cambria`
		C.textAlign = "center"
		C.textBaseline = "bottom"

		const text = `(${GameState.focus4.target[0]}, ${GameState.focus4.target[1]}, ${GameState.focus4.target[2]}, ${GameState.focus4.target[3]})`
		const x = 0
		const y = Canvas.uh * PADDING
		C.strokeText(text, x, y);
		C.fillText(text, x, y)
	}

	{
		C.font = `${Math.round(0.036 * Canvas.min)}px cambria`

		const text = `${(Math.round(GameState.distance4.position * 1000) / 1000).toFixed(3)}`
		const x = 0
		const y = Canvas.uh * (PADDING - 5)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
	}

	C.textAlign = "right"

	let rightListOffset = 0

	{
		const text = `Recenter [RightCtrl]`
		const x = Canvas.uw * PADDING
		const y = Canvas.uh * (PADDING - rightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		rightListOffset += 5
	}

	{
		const text = `Move [DAWSEQRF]`
		const x = Canvas.uw * PADDING
		const y = Canvas.uh * (PADDING - rightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		rightListOffset += 5
	}

	{
		const text = `Zoom 4D [↑↓]`
		const x = Canvas.uw * PADDING
		const y = Canvas.uh * (PADDING - rightListOffset)
		C.strokeText(text, x, y)
		C.fillText(text, x, y)
		rightListOffset += 5
	}

	updateColors()

	for (const slider of gui.sliders)
		render_slider(slider)
}
// Preserve the WebGPU branch's normalized slider readings.
export { normalizedHue as sliderHue, normalizedSaturation as sliderSaturation, normalizedLightness as sliderLightness }
let normalizedHue = 0, normalizedSaturation = 0, normalizedLightness = 0
export let sliderAlpha = 0
updateColors()
function updateColors() {
	const hueAlpha = get_slider_color_alpha(hue_slider)
	sliderHue = hueScale * hueAlpha

	const saturationAlpha = get_slider_color_alpha(saturation_slider)
	sliderSaturation = 100 * saturationAlpha

	const lightnessAlpha = get_slider_color_alpha(lightness_slider)
	sliderLightness = 100 * lightnessAlpha
	normalizedHue = sliderHue / 360
	normalizedSaturation = saturationAlpha
	normalizedLightness = lightnessAlpha
	sliderAlpha = alphaScale * get_slider_color_alpha(alpha_slider)
}

export function getPlacementColor() {
	updateColors()
	return hslaToRgba(sliderHue, sliderSaturation, sliderLightness, 1 - sliderAlpha)
}

window.addEventListener("resize", () => {
	Object.assign(hue_slider, sliderBounds(45))
	Object.assign(saturation_slider, sliderBounds(42.5))
	Object.assign(lightness_slider, sliderBounds(40))
	Object.assign(alpha_slider, sliderBounds(37.5))
})

export let revision = 0
/** @type {number | undefined} */
let clearMessage
let fatal = false
/** @param {string} message */
export function setMessage(message, persistent = false) {
	if (fatal && !persistent) return
	fatal = persistent && message !== ""
	const output = document.getElementById("message")
	if (!output) throw new Error("Missing status output")
	clearTimeout(clearMessage)
	output.textContent = persistent || renderUi ? message : ""
	if (!persistent && message) clearMessage = window.setTimeout(() => { output.textContent = "" }, 4000)
}

/** @param {string[]} message */
export function showGraphicsError([title, body]) {
	// Keep a screen-reader announcement without duplicating the canvas text.
	setMessage(title + ". " + body, true)
	document.getElementById("message")?.classList.add("canvas-message")
	function paint() {
		C.save()
		C.fillStyle = Canvas.DEFAULT_COLOR
		C.fillRect(Canvas.left, Canvas.top, Canvas.cw, Canvas.ch)
		C.textAlign = "center"
		C.textBaseline = "middle"
		C.fillStyle = "#fff"
		const size = Math.min(24, Math.max(16, Canvas.min * 0.04))
		const width = Math.min(Canvas.cw * 0.84, size * 25)
		C.font = size + "px Cambria, serif"
		const lines = [""]
		for (const word of body.split(" ")) {
			const line = lines[lines.length - 1]
			const next = line ? line + " " + word : word
			if (line && C.measureText(next).width > width) lines.push(word)
			else lines[lines.length - 1] = next
		}
		const height = (2.5 + 1.4 * lines.length) * size
		const scale = Math.min(1, 0.9 * Canvas.ch / height)
		C.scale(scale, scale)
		let y = -height / 2 + size
		C.font = "italic " + size * 1.6 + "px Cambria, serif"
		C.fillText(title, 0, y, width)
		y += 2.2 * size
		C.font = size + "px Cambria, serif"
		for (const line of lines) {
			C.fillText(line, 0, y, width)
			y += 1.4 * size
		}
		C.restore()
	}
	paint()
	window.addEventListener("resize", paint)
}
