import * as Canvas from "./Canvas.js"
import * as M4 from "./Math/Mat4D.js"
import { projectGuide, clipGuide, gridScale, gridTicks, gridSegment } from "./Projection.js"

const colors = ["#F00", "#0F0", "#00F", "#FF0"]
const cursor = ["#F99", "#9F9", "#99F", "#FF9"]

/** @param {number[]} point */
function screen(point) {
	if (point[3] <= 0) return null
	return [point[0] * Canvas.cw / (2 * point[3]), -point[1] * Canvas.ch / (2 * point[3])]
}

/** @param {import("./Projection.js").Camera} camera */
export function drawClipCube(camera) {
	if (!camera.clip4D) return
	// The cube is already in the 4D lens's output space. Only the 3D camera moves it.
	const corners = Array.from({ length: 8 }, (_, i) => M4.mul_4x4_4x1(camera.project3, [
		i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, 1,
	]))
	const c = Canvas.hud
	c.save()
	c.beginPath()
	for (let i = 0; i < 8; i++) {
		for (const bit of [1, 2, 4]) {
			if (i & bit) continue
			const segment = clipGuide(corners[i], corners[i | bit])
			if (!segment) continue
			const [a, b] = segment.map(screen)
			if (!a || !b) continue
			c.moveTo(a[0], a[1])
			c.lineTo(b[0], b[1])
		}
	}
	c.lineWidth = 0.65
	c.strokeStyle = "rgba(255, 255, 255, 0.24)"
	c.stroke()
	c.restore()
}

/** @param {import("./Projection.js").Camera} camera @param {Vector4} target @param {typeof import("./Ui.js")} ui */
export function drawGuides(camera, target, ui) {
	const c = Canvas.guideContext
	c.clearRect(-Canvas.cw / 2, -Canvas.ch / 2, Canvas.cw, Canvas.ch)
	/** @param {number[]} point */
	const project = point => projectGuide(camera, /** @type {Vector4} */ (point))
	/** @param {number[]} from @param {number[]} to @param {string} color */
	function line(from, to, color, shaft = false) {
		const segment = clipGuide(from, to)
		if (!segment) return
		const [a, b] = segment.map(screen)
		if (!a || !b) return
		c.strokeStyle = color
		c.beginPath()
		c.moveTo(a[0], a[1])
		c.lineTo(b[0], b[1])
		if (shaft) {
			// Clear the underlying guide at crossings so antialiased colors
			// don't mix. Only this transparent guide layer is affected.
			c.globalCompositeOperation = "destination-out"
			c.lineWidth = 2.5
			c.stroke()
			c.globalCompositeOperation = "source-over"
		}
		c.lineWidth = shaft ? 1.5 : 1
		c.stroke()
	}
	/** @param {number[]} origin @param {number} length @param {(point:number[])=>number[]} transform */
	function axes(origin, length, transform) {
		const start = transform(origin)
		const tips = origin.map((_, axis) => {
			const tip = origin.slice()
			tip[axis] += length
			return tip
		})
		const ends = tips.map(transform)
		for (const [axis, tip] of tips.entries()) {
			const tipClip = ends[axis]
			for (let j = 0; j < origin.length; j++) {
				if (j === axis) continue
				const tick = tip.slice()
				tick[j] += 0.1
				line(tipClip, transform(tick), origin.length === 3 ? colors[axis] : colors[j])
			}
		}
		// Draw the longer shafts over the short ticks, then draw labels last.
		ends.forEach((end, axis) => line(start, end, colors[axis], true))
		if (origin.length === 4 && ui.renderCoordinateLabels) {
			for (const [axis, tipClip] of ends.entries()) {
				if (!clipGuide(tipClip, tipClip)) continue
				const end = screen(tipClip)
				if (!end) continue
				c.font = "24px arial"
				c.textAlign = "center"
				c.textBaseline = "bottom"
				c.lineWidth = 0.21 * 24
				c.strokeStyle = Canvas.DEFAULT_COLOR
				c.fillStyle = colors[axis]
				c.strokeText("XYZW"[axis], end[0], end[1])
				c.fillText("XYZW"[axis], end[0], end[1])
			}
		}
	}
	if (ui.renderOriginAxes) {
		axes([-1, -1, 0], 1, p => M4.mul_4x4_4x1(camera.project3, [p[0],p[1],p[2],1]))
		axes(M4.ZERO, 1, project)
	}
	if (ui.render4DCursor) {
		for (let i = 0; i < 4; i++) {
			/** @type {Vector4} */
			const delta = [0, 0, 0, 0]
			delta[i] = 0.5
			line(project(M4.sub(target, delta)), project(M4.add(target, delta)), cursor[i])
		}
	} else axes(target, 10, project)
}

/** @param {import("./Projection.js").Camera} camera */
export function drawGrid(camera) {
	// Keep the wireframe visible over solid voxels, like the clipping border.
	const c = Canvas.hud
	const { step } = gridScale(camera, Canvas.min)
	const focus = camera.focus
	const ticks = focus.map(x => gridTicks(x, step))
	c.save()
	c.lineWidth = 0.65
	for (let axis = 0; axis < 4; axis++) {
		const [u, v, w] = [0, 1, 2, 3].filter(i => i !== axis)
		const inner = new Path2D(), outer = new Path2D()
		for (const i of ticks[u]) for (const j of ticks[v]) for (const k of ticks[w]) {
			// Limit the number of parallel rows, never the length of a line.
			const distance = Math.hypot(i - focus[u], j - focus[v], k - focus[w]) / step
			if (distance > 2) continue
			const path = distance > 1.25 ? outer : inner
			/** @type {Vector4} */
			const p = [...focus]
			p[u] = i
			p[v] = j
			p[w] = k
			const ends = gridSegment(camera, p, axis)
			if (!ends) continue
			const segment = clipGuide(M4.mul_4x4_4x1(camera.project3, ends[0]), M4.mul_4x4_4x1(camera.project3, ends[1]))
			if (!segment) continue
			const [a, b] = segment.map(screen)
			if (!a || !b) continue
			path.moveTo(a[0], a[1])
			path.lineTo(b[0], b[1])
		}
		c.strokeStyle = cursor[axis]
		c.globalAlpha = 0.24
		c.stroke(inner)
		c.globalAlpha = 0.115
		c.stroke(outer)
	}
	c.restore()
}
