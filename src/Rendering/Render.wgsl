struct Camera {
	clip: mat4x4f,
	offset: vec4f,
	forward: vec4f,
	fraction: vec4f,
	anchor: vec4i,
	range4: vec2f,
	count: u32,
	orientation: f32, // sign = basis handedness, magnitude 2 for parallel rays
	screen4: mat4x4f,
	origin4: vec4f,
	view4: vec4f,
}
struct Voxel {
	center: vec4i,
	color: vec4f,
	neighbors: u32,
}
struct Face {
	corners: vec4u,
	// Two normal directions followed by their winding bits.
	cells: vec4u,
}
struct Draw {
	vertices: u32,
	instances: atomic<u32>,
	firstVertex: u32,
	firstInstance: u32,
}
@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<storage, read> voxels: array<u32>;
@group(0) @binding(2) var<storage, read> faces: array<Face>;
@group(0) @binding(3) var<storage, read_write> instances: array<u32>;
@group(0) @binding(4) var<storage, read_write> draws: array<Draw, 2>;

fn relative(center: vec4i) -> vec4f {
	return vec4f(center - camera.anchor) - camera.fraction;
}
// See Upload.js. Scalar storage avoids vec4 alignment padding.
fn read4(i: u32) -> vec4u {
	return vec4u(voxels[i], voxels[i+1u], voxels[i+2u], voxels[i+3u]);
}
fn decode(i: u32) -> Voxel {
	let table = voxels[0];
	if (table == 0u) {
		let p = 1u + 9u*i;
		return Voxel(bitcast<vec4i>(read4(p)), bitcast<vec4f>(read4(p+4u)), voxels[p+8u]);
	}
	let record = voxels[1u+2u*i];
	let p = table + 8u*(record >> 16u);
	let local = (vec4u(record) >> vec4u(0u,4u,8u,12u)) & vec4u(15u);
	return Voxel(bitcast<vec4i>(read4(p)) + vec4i(local),
		bitcast<vec4f>(read4(p+4u)), voxels[2u+2u*i]);
}

fn corner(id: u32) -> vec4f {
	return vec4f((vec4u(id) >> vec4u(0,1,2,3)) & vec4u(1)) - vec4f(0.5);
}
fn project(p: vec4f) -> vec4f {
	return camera.clip * p + camera.offset;
}
fn visible(face: u32, mid: vec4f, winding: u32, blocked: u32) -> bool {
	let parallel = abs(camera.orientation) == 2.;
	let p = select(mid - camera.view4, camera.view4, parallel);
	let cells = faces[face].cells;
	let a = p[cells.x >> 1u] * select(-1.,1.,(cells.x & 1u) != 0u);
	let b = p[cells.y >> 1u] * select(-1.,1.,(cells.y & 1u) != 0u);
	// A camera inside a cell must also participate in shared-square ownership.
	let center = p - 0.5*(corner(faces[face].corners.x)+corner(faces[face].corners.z));
	let inside = !parallel && all(abs(center)<=vec4f(0.5));
	return (blocked != 1u && (inside || a < 0) && cells.z == winding) ||
		(blocked != 2u && (inside || b < 0) && cells.w == winding);
}

// Compact only visible squares. Each stream gets a disjoint slice of the instance buffer.
@compute @workgroup_size(64)
fn collect(@builtin(global_invocation_id) id: vec3u) {
	let i = id.x / 24u;
	if (i >= camera.count) { return; }
	let voxel = decode(i);
	if (voxel.color.a == 0) { return; }
	let f = id.x % 24u;
	let face = faces[f];
	// A flat join or fully surrounded square has no exterior ridge.
	let mask = voxel.neighbors;
	let blocked = ((mask >> face.cells.x) & 1u) | (((mask >> face.cells.y) & 1u) << 1u);
	let diagonal = (mask & (1u << (8u + f))) != 0u;
	if (blocked == 3u || (blocked != 0u && !diagonal)) { return; }
	let center = relative(voxel.center);
	let p = center + corner(face.corners.x);
	let u = corner(face.corners.y) - corner(face.corners.x);
	let v = corner(face.corners.w) - corner(face.corners.x);
	let mid = p + (u+v)*0.5;
	let depth = dot(camera.forward, mid);
	let radius = dot(abs(camera.forward),u+v)*0.5;
	if (depth+radius < camera.range4.x || depth-radius > camera.range4.y) { return; }

	let a = project(p);
	let du = camera.clip*u;
	let dv = camera.clip*v;
	let lo = a + min(du,vec4f(0)) + min(dv,vec4f(0));
	let hi = a + max(du,vec4f(0)) + max(dv,vec4f(0));
	if (hi.w <= 0 || hi.z < 0 || lo.z > hi.w || any(lo.xy > hi.ww) || any(hi.xy < -hi.ww)) { return; }

	// Homogeneous signed area remains valid when a corner crosses the near plane.
	let area = dot(a.xyw, cross(du.xyw, dv.xyw));
	// The 3D view reverses handedness. A reflected 4D basis cancels it.
	let winding = select(0u,1u,area * camera.orientation < 0);
	if (!visible(f, mid, winding, blocked)) { return; }
	if (blocked == 0u && diagonal && visible(f ^ 3u, mid, winding, 0u)) { return; }

	// An affine plane distance reaches its maximum at a corner.
	// Cull only if every corner is beyond the same 4D projection boundary.
	let q = camera.screen4 * mid + camera.origin4;
	let x = camera.screen4 * u;
	let y = camera.screen4 * v;
	let plus = q.www + q.xyz + 0.5*(abs(x.www+x.xyz)+abs(y.www+y.xyz));
	let minus = q.www - q.xyz + 0.5*(abs(x.www-x.xyz)+abs(y.www-y.xyz));
	let margin = 1e-5 * max(1.,max(abs(q.w),length(q.xyz)));
	if (any(min(plus,minus) < vec3f(-margin))) { return; }
	let stream = select(0u,1u,voxel.color.a < 1);
	let slot = atomicAdd(&draws[stream].instances,1u);
	instances[stream*camera.count*24u + slot] = id.x;
}

struct Geometry {
	p: vec4f,
	color: vec4f,
}
fn geometry(vertex: u32, instance: u32) -> Geometry {
	let voxel = decode(instance/24u);
	let id = faces[instance%24u].corners[vertex ^ (vertex >> 1u)];
	return Geometry(relative(voxel.center) + corner(id), voxel.color);
}

// Portable path for devices without user clip distances.
struct Vertex {
	@builtin(position) position: vec4f,
	@location(0) color: vec4f,
	@location(1) depth4: f32,
	@location(2) screen4: vec4f,
}
@vertex
fn vertex_main(@builtin(vertex_index) vertex: u32, @location(0) instance: u32) -> Vertex {
	let v = geometry(vertex, instance);
	return Vertex(project(v.p), v.color, dot(camera.forward,v.p), camera.screen4 * v.p + camera.origin4);
}

fn clipDepth(depth: f32) {
	if (depth < camera.range4.x || depth > camera.range4.y) { discard; }
}
fn clip4(depth: f32, q: vec4f) {
	clipDepth(depth);
	if (any(abs(q.xyz) > q.www)) { discard; }
}
@fragment
fn opaque(input: Vertex) -> @location(0) vec4f {
	clip4(input.depth4, input.screen4);
	return input.color;
}

struct Layers {
	@location(0) sum: vec4f,
	@location(1) transmission: f32,
}
@fragment
fn glass(input: Vertex) -> Layers {
	clip4(input.depth4, input.screen4);
	return accumulate(input.color, input.position.z);
}
fn accumulate(color: vec4f, depth: f32) -> Layers {
	let alpha = color.a;
	let weight = alpha * clamp(pow(1.-depth,3.)*1000.,0.01,1.);
	return Layers(vec4f(color.rgb,1.) * weight, alpha);
}

@group(0) @binding(5) var sums: texture_2d<f32>;
@group(0) @binding(6) var transmission: texture_2d<f32>;
@vertex
fn screen(@builtin(vertex_index) id: u32) -> @builtin(position) vec4f {
	return vec4f(select(-1.,3.,id==1),select(-1.,3.,id==2),0.,1.);
}
@fragment
fn combine(@builtin(position) p: vec4f) -> @location(0) vec4f {
	let pixel = vec2i(p.xy);
	let sum = textureLoad(sums,pixel,0);
	let alpha = 1.-textureLoad(transmission,pixel,0).r;
	return vec4f(sum.rgb / max(sum.a,0.000001),alpha);
}
