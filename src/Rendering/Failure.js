const messages = {
	insecure: ["A secure connection is needed", "Your browser only allows these graphics on a secure page. Open the HTTPS version of this site."],
	unsupported: ["Graphics unavailable", "This browser or device doesn’t provide WebGPU, the graphics feature this editor needs. Try an updated browser or another device."],
	device: ["Graphics couldn’t start", "The browser couldn’t connect to your device’s graphics system. Close other apps and reload the page."],
	download: ["Graphics didn’t load", "The editor couldn’t download the files it needs to draw. Check your connection and reload the page."],
	shader: ["Graphics couldn’t start", "Your browser couldn’t prepare the instructions for drawing the scene. Try updating your browser or opening the editor on another device."],
	memory: ["Not enough graphics memory", "Your device ran out of space to draw the scene. Close other apps or tabs and reload the page."],
	lost: ["Graphics interrupted", "The browser lost its connection to your device’s graphics system. Close other apps and reload the page."],
	unknown: ["The editor stopped drawing", "Something went wrong while drawing the scene. Reload the page to try again."],
}

export class GraphicsFailure extends Error {
	/** @param {keyof typeof messages} kind @param {unknown} [cause] */
	constructor(kind, cause) {
		super(messages[kind][0], { cause })
		this.kind = kind
	}
}

/** @param {unknown} error */
export function graphicsMessage(error) {
	return messages[error instanceof GraphicsFailure ? error.kind : "unknown"]
}
