import { BufferGeometry, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';

export interface IDiceFace {
    /** Corners in the face plane, relative to its center, between -1 and 1 */
    corners: { x: number, y: number }[];
    /** Radius of the inscribed circle, relative to the face radius */
    innerRadius: number;
    /** Orientation of the dice that shows this face, upright, to the camera */
    orientation: Quaternion;
}

export interface IDiceShape {
    geometry: BufferGeometry;
    faces: IDiceFace[];
}

const PHI = (1 + Math.sqrt(5)) / 2;
const SIGNS = [1, -1];

function cyclicPermutations(vectors: Vector3[]): Vector3[] {
    return vectors.flatMap(({ x, y, z }) => [new Vector3(x, y, z), new Vector3(z, x, y), new Vector3(y, z, x)]);
}

const AXES = cyclicPermutations(SIGNS.map(s => new Vector3(s, 0, 0)));
const CUBE_CORNERS = SIGNS.flatMap(x => SIGNS.flatMap(y => SIGNS.map(z => new Vector3(x, y, z))));

/** Vertices, face normals and size in pixels of the regular solid for each number of faces */
const SOLIDS: Record<number, { vertices: Vector3[], normals: Vector3[], radius: number }> = {
    6: { vertices: CUBE_CORNERS, normals: AXES, radius: 41 },
    8: { vertices: AXES, normals: CUBE_CORNERS, radius: 44 },
    12: {
        vertices: [
            ...CUBE_CORNERS,
            ...cyclicPermutations(SIGNS.flatMap(a => SIGNS.map(b => new Vector3(0, a / PHI, b * PHI))))
        ],
        normals: cyclicPermutations(SIGNS.flatMap(a => SIGNS.map(b => new Vector3(0, a * PHI, b)))),
        radius: 41
    }
};

export function createDiceShape(faceCount: number): IDiceShape {
    const solid = SOLIDS[faceCount];
    if (!solid) {
        throw new Error(`No regular dice has ${faceCount} faces`);
    }
    const scale = solid.radius / solid.vertices[0].length();
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const geometry = new BufferGeometry();

    const faces = solid.normals.map((direction, faceIndex) => {
        const normal = direction.clone().normalize();
        const highest = Math.max(...solid.vertices.map(v => v.dot(normal)));
        const vertices = solid.vertices.filter(v => v.dot(normal) > highest - 1e-6).map(v => v.clone().multiplyScalar(scale));
        const center = vertices.reduce((sum, v) => sum.add(v), new Vector3()).divideScalar(vertices.length);
        const radius = vertices[0].distanceTo(center);

        // Sort the corners counterclockwise around the normal
        const xAxis = vertices[0].clone().sub(center).normalize();
        const yAxis = normal.clone().cross(xAxis);
        const angle = (v: Vector3) => {
            const offset = v.clone().sub(center);
            return Math.atan2(offset.dot(yAxis), offset.dot(xAxis));
        };
        vertices.sort((a, b) => angle(a) - angle(b));

        // Symbols point to a corner, except on a square where they point to an edge
        const top = vertices.length === 4 ? vertices[0].clone().add(vertices[1]).divideScalar(2) : vertices[0];
        const up = top.clone().sub(center).normalize();
        const right = up.clone().cross(normal);
        const corners = vertices.map(v => {
            const offset = v.clone().sub(center).divideScalar(radius);
            return { x: offset.dot(right), y: offset.dot(up) };
        });

        geometry.addGroup(positions.length / 3, (vertices.length - 2) * 3, faceIndex);
        for (let i = 1; i < vertices.length - 1; i++) {
            [0, i, i + 1].forEach(corner => {
                positions.push(...vertices[corner].toArray());
                normals.push(...normal.toArray());
                uvs.push((corners[corner].x + 1) / 2, (corners[corner].y + 1) / 2);
            });
        }

        return {
            corners,
            innerRadius: Math.cos(Math.PI / vertices.length),
            orientation: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, normal)).invert()
        };
    });

    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    return { geometry, faces };
}
