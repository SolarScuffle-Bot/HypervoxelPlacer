import { createReadStream, statSync } from "node:fs"
import { createServer } from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.PORT ?? 5173)
const contentTypes = new Map([
	[".html", "text/html; charset=utf-8"],
	[".js", "text/javascript; charset=utf-8"],
	[".json", "application/json; charset=utf-8"],
	[".wgsl", "text/plain; charset=utf-8"],
	[".mp3", "audio/mpeg"],
])

createServer((request, response) => {
	let pathname
	try {
		pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname)
	} catch {
		response.writeHead(400).end("Bad request")
		return
	}

	const filePath = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`)
	if (pathname.split(/[\\/]/).some(part => part.startsWith(".") || part === "node_modules") || !filePath.startsWith(`${root}${path.sep}`)) {
		response.writeHead(403).end("Forbidden")
		return
	}

	let isFile
	try {
		isFile = statSync(filePath).isFile()
	} catch {
		isFile = false
	}
	if (!isFile) {
		response.writeHead(404).end("Not found")
		return
	}

	response.writeHead(200, {
		"Content-Type": contentTypes.get(path.extname(filePath)) ?? "application/octet-stream",
	})
	createReadStream(filePath).on("error", () => response.destroy()).pipe(response)
}).listen(port, "127.0.0.1", () => {
	console.log(`Hypervoxel Placer: http://127.0.0.1:${port}`)
})
