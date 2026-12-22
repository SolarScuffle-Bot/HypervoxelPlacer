enable clip_distances;

// The first projection and the final clip position are both affine in p.
// Hardware can therefore split the same triangles against both sets of planes.
struct ClippedVertex {
	@builtin(position) position: vec4f,
	@location(0) color: vec4f,
	@location(1) depth: f32,
	@builtin(clip_distances) distances: array<f32, 6>,
}
@vertex
fn clipped(@builtin(vertex_index) vertex: u32, @location(0) instance: u32) -> ClippedVertex {
	let v = geometry(vertex, instance);
	let q = camera.screen4 * v.p + camera.origin4;
	let lo = q.www + q.xyz;
	let hi = q.www - q.xyz;
	let depth = dot(camera.forward, v.p);
	return ClippedVertex(project(v.p), v.color, depth, array<f32, 6>(
		lo.x, hi.x, lo.y, hi.y, lo.z, hi.z));
}

@fragment
fn solid_clipped(@location(1) depth: f32, @location(0) color: vec4f) -> @location(0) vec4f {
	clipDepth(depth);
	return color;
}

@fragment
fn glass_clipped(@location(1) depth: f32, @location(0) color: vec4f, @builtin(position) pos: vec4f) -> Layers {
	clipDepth(depth);
	return accumulate(color, pos.z);
}
