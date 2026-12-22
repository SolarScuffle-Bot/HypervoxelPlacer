import { GraphicsFailure, graphicsMessage } from "./src/Rendering/Failure.js"
import * as Canvas from "./src/Canvas.js"
import * as GameState from "./src/GameState.js"
import * as Input from "./src/Input.js"
import * as Ui from "./src/Ui.js"
import "./src/Controls.js"
import { updateAllSprings } from "./src/Math/Spring.js"
import { cameraMatrices } from "./src/Projection.js"
import { drawClipCube, drawGuides } from "./src/Guides.js"
import { createRenderer } from "./src/Rendering/Render.js"

/** @type {Awaited<ReturnType<typeof createRenderer>> | undefined} */
export let renderer
let generation = 0

/** @param {boolean} retry */
async function start(retry, portable = false) {
	const token = ++generation
	/** @param {unknown} error */
	function fail(error) {
		if (token !== generation) return
		generation++
		Input.setEnabled(false)
		GameState.cancelLoad()
		renderer?.device.destroy()
		renderer = undefined
		if (retry) {
			// Some drivers advertise clip distances but reject the shader.
			return start(false, error instanceof GraphicsFailure && error.kind === "shader")
		}
		console.error(error)
		Ui.showGraphicsError(graphicsMessage(error))
	}
	try {
		const draw = await createRenderer(fail, portable)
		if (token !== generation) {
			draw.device.destroy()
			return
		}
		renderer = draw
		Input.setEnabled(true)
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

export const ready = start(true)
