import { GraphicsFailure, graphicsMessage } from "./src/Rendering/Failure.js"
import * as Canvas from "./src/Canvas.js"
import * as GameState from "./src/GameState.js"
import * as Input from "./src/Input.js"
import * as Ui from "./src/Ui.js"
import "./src/Controls.js"
import { updateAllSprings } from "./src/Math/Spring.js"
import { cameraMatrices } from "./src/Projection.js"
import { drawClipCube, drawGrid, drawGuides } from "./src/Guides.js"
import { createRenderer } from "./src/Rendering/Render.js"

/** @typedef {ReturnType<typeof import("./src/Rendering/Software.js").createSoftwareRenderer>} SoftwareDraw */
/** @typedef {SoftwareDraw & {device?:GPUDevice}} Renderer */
/** @type {Renderer | undefined} */
export let renderer
let generation = 0

/** @param {"gpu" | "retry" | "canvas"} mode */
async function start(mode, portable = false) {
	const token = ++generation
	/** @param {unknown} error */
	function fail(error) {
		if (token !== generation) return
		generation++
		Input.setEnabled(false)
		GameState.cancelLoad()
		renderer?.device?.destroy()
		renderer = undefined
		if (mode !== "canvas") {
			const kind = error instanceof GraphicsFailure ? error.kind : "unknown"
			if (mode === "gpu" && !["unsupported", "insecure", "download"].includes(kind))
				return start("retry", kind === "shader")
			console.warn("Switching to Canvas 2D", error)
			Canvas.replaceSurface()
			return start("canvas")
		}
		console.error(error)
		Ui.showGraphicsError(graphicsMessage(error))
	}
	try {
		/** @type {Renderer} */
		let draw
		if (mode === "canvas") {
			const software = await import("./src/Rendering/Software.js")
				.catch(error => { throw new GraphicsFailure("download", error) })
			draw = software.createSoftwareRenderer()
		} else draw = await createRenderer(fail, portable)
		if (token !== generation) {
			draw.device?.destroy()
			return
		}
		renderer = draw
		Input.setEnabled(true)
		Ui.updateCursor()
		Ui.setMessage("", true)
		let previousTime = performance.now()
		let scene = -1, input = -1, viewport = -1, hud = -1, view = -1
		let moving = true
		/** @param {number} time */
		function frame(time) {
			if (token !== generation) return
			try {
				if (moving || input !== Input.revision || viewport !== Canvas.revision ||
					hud !== Ui.revision || view !== GameState.viewRevision || scene !== GameState.revision) {
					scene = GameState.revision
					input = Input.revision
					viewport = Canvas.revision
					hud = Ui.revision
					view = GameState.viewRevision
					const camera = cameraMatrices(GameState.getRenderState(), Canvas.cw, Canvas.ch, Ui.clip4D)
					draw(camera, GameState)
					drawGuides(camera, GameState.focus4.target, Ui)
					Canvas.hud.clearRect(-Canvas.cw / 2, -Canvas.ch / 2, Canvas.cw, Canvas.ch)
					if (Ui.renderGrid) drawGrid(camera)
					drawClipCube(camera)
					if (Ui.renderUi) Ui.renderAll()
				}
				// Preserve the original draw-before-integration order and one-step cap.
				moving = updateAllSprings(Math.max(0, (time - previousTime) / 1000))
				previousTime = time
				requestAnimationFrame(frame)
			} catch (error) {
				fail(error)
			}
		}
		requestAnimationFrame(frame)
	} catch (error) {
		await fail(error)
	}
}

const software = new URLSearchParams(location.search).get("renderer") === "canvas"
export const ready = start(software || !navigator.gpu || !window.isSecureContext ? "canvas" : "gpu")
