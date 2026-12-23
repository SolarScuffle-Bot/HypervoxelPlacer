import { createUpload, uploadBytes } from "./Upload.js"
import { GraphicsFailure } from "./Failure.js"
import { cameraBytes } from "../Projection.js"
import { canvas } from "../Canvas.js"
import { faces, intersectsScreen, intersectsDepth, sceneCache } from "./Geometry.js"

/** @typedef {import("../BuildFormat.js").Voxel} Voxel */
/** @typedef {Pick<typeof import("../GameState.js"), "revision" | "getSceneChange">} Scene */
/** @typedef {import("../Projection.js").Camera} Camera */

/** @param {(error:Error) => void} onFailure */
export async function createRenderer(onFailure, portable = false) {
	if (!window.isSecureContext) throw new GraphicsFailure("insecure")
	const adapter = await navigator.gpu?.requestAdapter()
		.catch(error => { throw new GraphicsFailure("device", error) })
	if (!adapter) throw new GraphicsFailure("unsupported")
	const native = !portable && adapter.features.has("clip-distances")
	const device = await adapter.requestDevice({ requiredFeatures: native ? ["clip-distances"] : [] })
		.catch(error => { throw new GraphicsFailure("device", error) })
	try {
		/** @param {string} name */
		async function shader(name) {
			try {
				const url = new URL(name, import.meta.url)
				url.search = new URL(import.meta.url).search
				const response = await fetch(url)
				if (!response.ok) throw new Error(name + " HTTP " + response.status)
				return await response.text()
			} catch (error) {
				throw new GraphicsFailure("download", error)
			}
		}
		const [prefix, common] = await Promise.all([native ? shader("./Clip.wgsl") : "", shader("./Render.wgsl")])
		const module = device.createShaderModule({ code: prefix + common })
		const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === "error")
		if (errors.length) throw new GraphicsFailure("shader", errors)
		const render = await setup(device, module)
		device.lost.then(info => onFailure(new GraphicsFailure("lost", info)))
		device.addEventListener("uncapturederror", event => {
			const error = /** @type {GPUUncapturedErrorEvent} */(event).error
			onFailure(new GraphicsFailure(typeof GPUOutOfMemoryError !== "undefined" && error instanceof GPUOutOfMemoryError ? "memory" : "unknown", error))
		})
		return Object.assign(render, { device })
	} catch (error) {
		device.destroy()
		if (error instanceof GraphicsFailure) throw error
		if (error instanceof Error && error.name === "GPUPipelineError")
			throw new GraphicsFailure("shader", error)
		throw error
	}
}

/** @param {GPUDevice} device @param {GPUShaderModule} module */
async function setup(device, module) {
	const native = device.features.has("clip-distances")
	const context = canvas.getContext("webgpu")
	if (!context) throw new GraphicsFailure("device")
	const format = navigator.gpu.getPreferredCanvasFormat()
	context.configure({ device, format, alphaMode: "premultiplied" })
	/** @type {GPUBlendState} */
	const blend = {
		color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
		alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
	}
	/** @type {GPUBlendComponent} */
	const add = { srcFactor: "one", dstFactor: "one" }
	/** @type {GPUColorTargetState[]} */
	const targets = [
		{ format: "rgba16float", blend: { color: add, alpha: add } },
		{ format: "r16float", blend: { color: { srcFactor: "zero", dstFactor: "one-minus-src" }, alpha: {} } },
	]
	/** @param {boolean} glass */
	function geometry(glass) {
		const solidEntry = native ? "solid_clipped" : "opaque"
		const glassEntry = native ? "glass_clipped" : "glass"
		return device.createRenderPipelineAsync({
			layout: "auto",
			vertex: {
				module, entryPoint: native ? "clipped" : "vertex_main", buffers: [{
					arrayStride: 4, stepMode: "instance", attributes: [{ shaderLocation: 0, offset: 0, format: "uint32" }],
				}]
			},
			primitive: { topology: "triangle-strip" },
			fragment: {
				module, entryPoint: glass ? glassEntry : solidEntry,
				targets: glass ? targets : [{ format }],
			},
			depthStencil: { format: "depth24plus", depthWriteEnabled: !glass, depthCompare: glass ? "less" : "less-equal" },
		})
	}
	const [collect, opaque, glass, combine] = await Promise.all([
		device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint: "collect" } }),
		geometry(false), geometry(true),
		device.createRenderPipelineAsync({
			layout: "auto", vertex: { module, entryPoint: "screen" },
			fragment: { module, entryPoint: "combine", targets: [{ format, blend }] },
		}),
	])
	/** @param {number} size @param {number} usage */
	function buffer(size, usage) {
		return device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
	}
	const storage = GPUBufferUsage.STORAGE
	const topology = buffer(faces.byteLength, storage)
	device.queue.writeBuffer(topology, 0, faces)
	const commands = new Uint32Array([4, 0, 0, 0, 4, 0, 0, 0])
	const limit = Math.min(Math.floor(device.limits.maxComputeWorkgroupsPerDimension * 64 / 24),
		Math.floor(device.limits.maxStorageBufferBindingSize / (24 * 8)))

	/** @param {number} capacity */
	function batch(capacity) {
		const uniform = buffer(cameraBytes, GPUBufferUsage.UNIFORM)
		const voxels = buffer(uploadBytes(capacity), storage)
		const encode = createUpload(capacity)
		const instances = buffer(capacity * 24 * 8, storage | GPUBufferUsage.VERTEX)
		const indirect = buffer(32, storage | GPUBufferUsage.INDIRECT)
		/** @param {GPUComputePipeline | GPURenderPipeline} pipeline */
		function group(pipeline) {
			const buffers = [uniform, voxels, topology]
			if (pipeline === collect) buffers.push(instances, indirect)
			return device.createBindGroup({
				layout: pipeline.getBindGroupLayout(0),
				entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
			})
		}
		const compute = group(collect), solid = group(opaque), translucent = group(glass)
		let count = 0
		return {
			capacity,
			destroy() { for (const b of [uniform, voxels, instances, indirect]) b.destroy() },
			/** @param {ArrayBuffer} data @param {number} offset @param {number} length @param {number} first */
			upload(data, offset, length, first) {
				count = length
				const start = Math.max(0, first - offset)
				encode(data, offset, count, start, (word, bytes) => {
					device.queue.writeBuffer(voxels, word * 4, bytes.buffer, bytes.byteOffset, bytes.byteLength)
				})
			},
			/** @param {GPUComputePassEncoder} pass @param {Camera} camera */
			cull(pass, camera) {
				// The count follows range4 in the WGSL camera uniform.
				camera.count[0] = count
				device.queue.writeBuffer(uniform, 0, camera.uniforms)
				device.queue.writeBuffer(indirect, 0, commands)
				pass.setBindGroup(0, compute)
				pass.dispatchWorkgroups(Math.ceil(count * 24 / 64))
			},
			/** @param {GPURenderPassEncoder} pass @param {boolean} transparent */
			draw(pass, transparent) {
				pass.setBindGroup(0, transparent ? translucent : solid)
				pass.setVertexBuffer(0, instances, transparent ? count * 24 * 4 : 0)
				pass.drawIndirect(indirect, transparent ? 16 : 0)
			},
		}
	}

	/** @type {ReturnType<typeof batch>[]} */
	const batches = []
	const read = sceneCache()
	/** @type {ReturnType<typeof read> | undefined} */
	let previous
	let cleared = false
	/** @param {ReturnType<typeof read>} packed */
	function upload(packed) {
		let i = 0
		for (let offset = 0; offset < packed.count; offset += limit, i++) {
			const count = Math.min(limit, packed.count - offset)
			let first = packed.first
			if (!batches[i] || batches[i].capacity < count) {
				first = 0
				batches[i]?.destroy()
				batches[i] = batch(Math.min(limit, 2 ** Math.ceil(Math.log2(count))))
			}
			batches[i].upload(packed.data, offset, count, first)
		}
		for (const b of batches.splice(i)) b.destroy()
		previous = packed
	}

	/** @param {GPUTextureFormat} format */
	function texture(format, extraUsage = GPUTextureUsage.TEXTURE_BINDING) {
		return device.createTexture({
			format, size: [canvas.width, canvas.height],
			usage: GPUTextureUsage.RENDER_ATTACHMENT | extraUsage
		})
	}
	function layers() {
		const sum = texture("rgba16float"), transmission = texture("r16float")
		const group = device.createBindGroup({
			layout: combine.getBindGroupLayout(0), entries: [
				{ binding: 5, resource: sum.createView() }, { binding: 6, resource: transmission.createView() },
			]
		})
		return { sum, transmission, group, destroy() { sum.destroy(); transmission.destroy() } }
	}
	/** @type {GPUTexture} */
	let depth
	/** @type {ReturnType<typeof layers> | undefined} */
	let accumulation
	/** @param {Camera} camera @param {Voxel[] | Scene} voxels */
	return function render(camera, voxels) {
		const bounds = read(voxels)
		if (previous !== bounds) upload(bounds)
		const visible = batches.length > 0 && intersectsDepth(camera, bounds) && intersectsScreen(camera, bounds)
		if (!visible && cleared) return
		cleared = !visible
		const encoder = device.createCommandEncoder()
		const view = context.getCurrentTexture().createView()
		/** @type {GPURenderPassColorAttachment} */
		const color = { view, loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }
		if (!visible) {
			encoder.beginRenderPass({ colorAttachments: [color] }).end()
			device.queue.submit([encoder.finish()])
			return
		}

		// Only the glass pass reads depth after the solid pass. On tile GPUs
		// opaque-only scenes can keep depth entirely in on-chip memory.
		const transient = bounds.transparent ? 0 : (GPUTextureUsage.TRANSIENT_ATTACHMENT ?? 0)
		const resized = depth?.width !== canvas.width || depth?.height !== canvas.height
		if (resized || depth.usage !== (GPUTextureUsage.RENDER_ATTACHMENT | transient)) {
			depth?.destroy()
			depth = texture("depth24plus", transient)
		}
		if (resized) {
			accumulation?.destroy()
			accumulation = undefined
		}
		const compute = encoder.beginComputePass()
		compute.setPipeline(collect)
		for (const b of batches) b.cull(compute, camera)
		compute.end()
		const depthView = depth.createView()
		const solid = encoder.beginRenderPass({
			colorAttachments: [color],
			depthStencilAttachment: {
				view: depthView, depthClearValue: 1, depthLoadOp: "clear",
				depthStoreOp: bounds.transparent ? "store" : "discard",
			},
		})
		solid.setPipeline(opaque)
		for (const b of batches) b.draw(solid, false)
		solid.end()
		if (bounds.transparent) {
			accumulation ??= layers()
			const pass = encoder.beginRenderPass({
				colorAttachments: [
					{ view: accumulation.sum.createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] },
					{ view: accumulation.transmission.createView(), loadOp: "clear", storeOp: "store", clearValue: [1, 1, 1, 1] },
				],
				depthStencilAttachment: { view: depthView, depthReadOnly: true },
			})
			pass.setPipeline(glass)
			for (const b of batches) b.draw(pass, true)
			pass.end()
			const resolve = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: "load", storeOp: "store" }] })
			resolve.setPipeline(combine)
			resolve.setBindGroup(0, accumulation.group)
			resolve.draw(3)
			resolve.end()
		}
		device.queue.submit([encoder.finish()])
	}
}
