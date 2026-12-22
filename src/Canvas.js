export let canvas = /** @type {HTMLCanvasElement} */ (document.getElementById("Canvas"))
const overlay = /** @type {HTMLCanvasElement} */ (document.getElementById("Hud"))
const guides = /** @type {HTMLCanvasElement} */ (document.getElementById("Guides"))
const guide = guides.getContext("2d")
if (!guide) throw new Error("Could not create guide canvas.")
export const guideContext = guide
const context = overlay.getContext("2d")
if (!context) throw new Error("Could not create the HUD canvas.")
export const hud = context
export const DEFAULT_COLOR = "#111122"

export let cw = 0, ch = 0, uw = 0, uh = 0, min = 0, umin = 0
export let revision = 0
export let max = 0, umax = 0, left = 0, right = 0, top = 0, bottom = 0
export const c = hud

// Keep the original centered CSS pixel coordinates at every backing resolution.
export function resize() {
	cw = canvas.clientWidth || 1
	ch = canvas.clientHeight || 1
	uw = cw / 100
	uh = ch / 100
	min = Math.min(cw, ch)
	umin = min / 100
	max = Math.max(cw, ch)
	umax = max / 100
	right = cw / 2
	left = -right
	bottom = ch / 2
	top = -bottom
	const scale = Math.min(1, 8192 / Math.max(cw, ch))
	for (const layer of [canvas, overlay, guides]) {
		layer.width = Math.max(1, Math.round(cw * scale))
		layer.height = Math.max(1, Math.round(ch * scale))
	}
	hud.setTransform(overlay.width / cw, 0, 0, overlay.height / ch, overlay.width / 2, overlay.height / 2)
	guideContext.setTransform(hud.getTransform())
	revision++
}

resize()
window.addEventListener("resize", resize)

// Canvas context types are permanent. Input handlers use the live module binding.
export function replaceSurface() {
	const next = /** @type {HTMLCanvasElement} */ (canvas.cloneNode(false))
	canvas.replaceWith(next)
	canvas = next
	resize()
}
