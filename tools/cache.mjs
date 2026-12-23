// GitHub Pages caches modules separately from the HTML that imports them.
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

const root = new URL("../", import.meta.url)
const page = new URL("index.html", root)
function version(path) {
	const hash = createHash("sha256").update(readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n"))
	// The renderer passes its own version to both shader fetches.
	if (path === "./src/Rendering/Render.js")
		for (const file of ["Render", "Clip"]) hash.update(version("./src/Rendering/" + file + ".wgsl"))
	return path + "?v=" + hash.digest("hex").slice(0, 12)
}

export function refresh(html) {
	const imports = {}
	for (const file of readdirSync(new URL("src/", root), { recursive: true }).sort()) {
		if (!file.endsWith(".js")) continue
		const path = "./src/" + file.replaceAll("\\", "/")
		imports[path] = version(path)
	}
	const map = JSON.stringify({ imports }, null, "\t").replaceAll("\n", "\n\t")
	return html.replace(/<script type="importmap">[^]*?<\/script>/, '<script type="importmap">\n\t' + map + '\n\t</script>')
		.replace(/src="\.\/index\.js[^"]*"/, 'src="' + version("./index.js") + '"')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
	writeFileSync(page, refresh(readFileSync(page, "utf8")))
