/**
 * @typedef {{ frequency:number, damping:number, target:number, position:number, velocity:number }} ScalarSpring
 * @typedef {{ frequency:number, damping:number, target:Vector4, position:Vector4, velocity:Vector4 }} VectorSpring
 */
/** @type {(ScalarSpring | VectorSpring)[]} */
const springs = []
export { springs as handledSprings }

/** @overload
 * @param {number} initial
 * @param {number} frequency
 * @param {number} damping
 * @returns {ScalarSpring}
 */
/** @overload
 * @param {Vector4} initial
 * @param {number} frequency
 * @param {number} damping
 * @returns {VectorSpring}
 */
/** @param {Vector4 | number} initial @param {number} frequency @param {number} damping */
export function create(initial, frequency, damping) {
	/** @type {ScalarSpring | VectorSpring} */
	const spring = typeof initial === "number"
		? { frequency, damping, target: initial, position: initial, velocity: 0 }
		: { frequency, damping, target: [...initial], position: [...initial], velocity: [0, 0, 0, 0] }
	springs.push(spring)
	return spring
}

/**
 * @param {number} dt
 * @param {number} position
 * @param {number} velocity
 * @param {number} frequency
 * @param {number} damping
 */
export function rungeKuttaNumber(dt, position, velocity, frequency, damping) {
	const w = frequency;
	const d = -2 * damping;
	const w2 = w ** 2;
	const dt2 = 0.5 * dt;
	const dt6 = dt / 6;

	const k1x = velocity;
	const k1v = d * w * velocity - w2 * position;

	const k2x = velocity + k1v * dt2;
	const k2v = d * w * (velocity + k1v * dt2) - w2 * (position + k1x * dt2);

	const k3x = velocity + k2v * dt2;
	const k3v = d * w * (velocity + k2v * dt2) - w2 * (position + k2x * dt2);

	const k4x = velocity + k3v * dt;
	const k4v = d * w * (velocity + k3v * dt) - w2 * (position + k3x * dt);

	return [
		position + dt6 * (k1x + 2 * k2x + 2 * k3x + k4x),
		velocity + dt6 * (k1v + 2 * k2v + 2 * k3v + k4v),
	];
}

/**
 * @param {number} dt
 * @param {number[]} position
 * @param {number[]} velocity
 * @param {number} frequency
 * @param {number} damping
 */
export function rungeKuttaArray(dt, position, velocity, frequency, damping) {
	const values = position.map((p, i) => rungeKuttaNumber(dt, p, velocity[i], frequency, damping))
	return [values.map(pair => pair[0]), values.map(pair => pair[1])]
}

/** @param {ScalarSpring | VectorSpring} s @returns {s is ScalarSpring} */
function scalar(s) { return typeof s.position === "number" }

/** @param {number} elapsed */
export function updateAllSprings(elapsed) {
	const dt = Math.min(elapsed, 1 / 60)
	let changed = false
	for (const s of springs) {
		if (scalar(s)) {
			if (s.position === s.target && !s.velocity) continue
			const [delta, speed] = rungeKuttaNumber(dt, s.position - s.target, s.velocity, s.frequency, s.damping)
			const settled = Math.abs(speed) < 1e-8 && Math.abs(delta) < 1e-8
			s.position = settled ? s.target : s.target + delta
			s.velocity = settled ? 0 : speed
		} else {
			if (s.position.every((x, i) => x === s.target[i] && !s.velocity[i])) continue
			for (let i = 0; i < 4; i++) {
				const [delta, speed] = rungeKuttaNumber(dt, s.position[i] - s.target[i], s.velocity[i], s.frequency, s.damping)
				const settled = Math.abs(speed) < 1e-8 && Math.abs(delta) < 1e-8
				s.position[i] = settled ? s.target[i] : s.target[i] + delta
				s.velocity[i] = settled ? 0 : speed
			}
		}
		changed = true
	}
	return changed
}
