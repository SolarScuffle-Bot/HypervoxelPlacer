export const TESSERACT_QUAD_INDICES = new Uint8Array([
	// X Normal Cell
	1, 5, 13, 9,
	3, 11, 15, 7,
	9, 13, 15, 11,
	3, 7, 5, 1,
	7, 15, 13, 5,
	1, 9, 11, 3,

	// -X Normal Cell
	0, 8, 12, 4,
	2, 6, 14, 10,
	8, 10, 14, 12,
	2, 0, 4, 6,
	6, 4, 12, 14,
	0, 2, 10, 8,

	// Y Normal Cell
	6, 2, 10, 14,
	3, 7, 15, 11,
	10, 11, 15, 14,
	3, 2, 6, 7,
	7, 6, 14, 15,
	2, 3, 11, 10,

	// -Y Normal Cell
	4, 12, 8, 0,
	1, 9, 13, 5,
	8, 12, 13, 9,
	1, 5, 4, 0,
	5, 13, 12, 4,
	0, 8, 9, 1,

	// Z Normal Cell
	4, 5, 7, 6,
	13, 12, 14, 15,
	5, 4, 12, 13,
	6, 7, 15, 14,
	7, 5, 13, 15,
	4, 6, 14, 12,

	// -Z Normal Cell
	0, 2, 3, 1,
	9, 11, 10, 8,
	1, 9, 8, 0,
	2, 10, 11, 3,
	3, 11, 9, 1,
	0, 8, 10, 2,

	// W Normal Cell
	9, 8, 10, 11,
	12, 13, 15, 14,
	9, 11, 15, 13,
	10, 8, 12, 14,
	8, 9, 13, 12,
	11, 10, 14, 15,

	// -W Normal Cell
	1, 3, 2, 0,
	4, 6, 7, 5,
	0, 4, 5, 1,
	3, 7, 6, 2,
	1, 5, 7, 3,
	2, 6, 4, 0,
])

export const TESSERACT_VERTICES4 = [
	// Each vertex is defined by (x, y, z, w) with all combinations of 0 and 1 for each dimension.
	0, 0, 0, 0,
	1, 0, 0, 0,
	0, 1, 0, 0,
	1, 1, 0, 0,
	0, 0, 1, 0,
	1, 0, 1, 0,
	0, 1, 1, 0,
	1, 1, 1, 0,
	0, 0, 0, 1,
	1, 0, 0, 1,
	0, 1, 0, 1,
	1, 1, 0, 1,
	0, 0, 1, 1,
	1, 0, 1, 1,
	0, 1, 1, 1,
	1, 1, 1, 1,
]

export const TESSERACT_WIREFRAME_INDICES = new Uint8Array([
	0, 1,
	1, 3,
	3, 2,
	2, 0,

	0, 4,
	1, 5,
	3, 7,
	2, 6,

	4, 5,
	5, 7,
	7, 6,
	6, 4,

	0, 8,
	1, 9,
	3, 11,
	2, 10,

	8, 9,
	9, 11,
	11, 10,
	10, 8,

	8, 12,
	9, 13,
	11, 15,
	10, 14,

	12, 13,
	13, 15,
	15, 14,
	14, 12,
])

export const QUAD_VERTEX_COLORS = [
	// Each vertex is defined by (x, y, z, w) with all combinations of 0 and 1 for each dimension.
	'#0008',
	'#F008',
	'#0F08',
	'#FF08',
	'#00F8',
	'#F0F8',
	'#0FF8',
	'#FFF8',
	'#000F',
	'#F00F',
	'#0F0F',
	'#FF0F',
	'#00FF',
	'#F0FF',
	'#0FFF',
	'#FFFF',
]

export const WIREFRAME_LINE_COLORS = [
	// Each vertex is defined by (x, y, z, w) with all combinations of 0 and 1 for each dimension.
	'#0008',
	'#F008',
	'#0F08',
	'#FF08',
	'#00F8',
	'#F0F8',
	'#0FF8',
	'#FFF8',
	'#000F',
	'#F00F',
	'#0F0F',
	'#FF0F',
	'#00FF',
	'#F0FF',
	'#0FFF',
	'#FFFF',
]
