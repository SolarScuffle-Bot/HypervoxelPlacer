import { Session } from "node:inspector/promises"
import { writeFileSync } from "node:fs"
import * as game from "../src/GameState.js"
import * as geometry from "../src/Rendering/Geometry.js"

const output = process.argv[2]
if (!output) throw new Error("Usage: node tools/profile.mjs output.cpuprofile")
const grid = Array.from({ length: 10000 }, (_, i) => ({
	position: [i % 8 - 4, (i >> 3) % 8 - 4, (i >> 6) % 8 - 4, (i >> 9) - 2],
	color: [0.2, 0.6, 0.8, i % 2 ? 1 : 0.45],
}))
for (const v of grid) game.toggleHypervoxel(v.position, v.color)
// The same harness can also run in the pre-optimization tree.
const packing = geometry.createPacking?.()
packing?.reset(game.getHypervoxels())
function step(i) {
	const v = grid[Math.floor(i / 2) * 137 % grid.length]
	const previous = game.revision
	game.toggleHypervoxel(v.position, v.color)
	if (packing) packing.edit(game.getSceneChange(previous))
	else geometry.packVoxels(game.getHypervoxels())
}

for (let i = 0; i < 40; i++) step(i)
const session = new Session()
session.connect()
try {
	await session.post("Profiler.enable")
	await session.post("Profiler.setSamplingInterval", { interval: 100 })
	await session.post("Profiler.start")
	const start = performance.now()
	for (let i = 0; i < 400; i++) step(i)
	console.log("400 CPU edits, ms", performance.now() - start)
	const { profile } = await session.post("Profiler.stop")
	writeFileSync(output, JSON.stringify(profile), { flag: "wx" })
	for (const node of profile.nodes.sort((a, b) => b.hitCount - a.hitCount).slice(0, 6)) {
		const { functionName, url } = node.callFrame
		const lines = node.positionTicks?.sort((a, b) => b.ticks - a.ticks).slice(0, 4)
		console.log(functionName, url.split("/").pop(), node.hitCount, "of", profile.samples.length, lines)
	}
} finally {
	session.disconnect()
}
