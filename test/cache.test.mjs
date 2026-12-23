import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { refresh } from "../tools/cache.mjs"

test("the published editor requests current modules and shaders", () => {
	const html = readFileSync(new URL("../index.html", import.meta.url), "utf8")
	assert.match(html, /<script type="importmap">/)
	assert.equal(refresh(html), html, "Run npm run cache to update index.html")
})
