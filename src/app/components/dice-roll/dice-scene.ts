import {
    AmbientLight, CanvasTexture, DirectionalLight, Euler, Mesh, MeshBasicMaterial, MeshStandardMaterial,
    OrthographicCamera, PlaneGeometry, Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer
} from 'three';
import { EDiceColor, EDiceSymbol } from '../../enums';
import { IDice } from '../../interfaces';
import { getDiceColors } from './dice-colors';
import { createDiceShape, IDiceFace, IDiceShape } from './dice-geometry';

const TEXTURE_SIZE = 256;
const TURNS = 2;
const BOUNCES = [
    { start: 0, end: 0.57, height: 70 },
    { start: 0.57, end: 0.85, height: 30 },
    { start: 0.85, end: 1, height: 8 }
];

/** Slight angle, so that a stopped dice still looks like a solid */
const TILT = new Quaternion().setFromEuler(new Euler(0.2, -0.2, 0));
/** Angle of a dice that has not been rolled yet */
const UNROLLED = new Quaternion().setFromEuler(new Euler(0.6, 0.75, 0.2));

interface IRoll {
    start: number;
    duration: number;
    fromPosition: Vector3;
    fromOrientation: Quaternion;
    toOrientation: Quaternion;
    axis: Vector3;
}

interface IDiceItem {
    mesh: Mesh;
    shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
    home: Vector3;
    roll?: IRoll;
}

interface IDiceModel {
    shape: IDiceShape;
    materials: MeshStandardMaterial[];
}

/** Draws the dice on a canvas, each one over the page element it belongs to */
export class DiceScene {
    private readonly scene = new Scene();
    private readonly camera = new OrthographicCamera(0, 1, 0, -1, 1, 1000);
    private readonly models = new Map<string, IDiceModel>();
    private readonly items = new Map<IDice, IDiceItem>();
    private readonly shadowGeometry = new PlaneGeometry(92, 92);
    private readonly shadowTexture = createShadowTexture();
    private frame = 0;
    private width = 0;
    private height = 0;

    private constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly renderer: WebGLRenderer,
        private readonly symbols: Map<EDiceSymbol, HTMLImageElement>,
        private readonly onContextLost: () => void
    ) {
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        this.camera.position.z = 500;
        const light = new DirectionalLight('#ffffff', 2.2);
        light.position.set(-1, 1.5, 2.5);
        this.scene.add(new AmbientLight('#ffffff', 1.1), light);
        this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    }

    /** Rejects when WebGL is not available or when a symbol can not be loaded */
    static async create(canvas: HTMLCanvasElement, onContextLost: () => void): Promise<DiceScene> {
        const symbols = await Promise.all(Object.values(EDiceSymbol).map(async symbol => {
            const image = new Image();
            image.src = `assets/icons/${symbol}.png`;
            await image.decode();
            return [symbol, image] as const;
        }));
        const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
        return new DiceScene(canvas, renderer, new Map(symbols), onContextLost);
    }

    /** Adds, removes and moves the dice to match the page */
    sync(dices: { dice: IDice, element: HTMLElement }[]): void {
        const { clientWidth, clientHeight, offsetLeft, offsetTop } = this.canvas;
        if (clientWidth !== this.width || clientHeight !== this.height) {
            this.width = clientWidth;
            this.height = clientHeight;
            this.renderer.setSize(clientWidth, clientHeight, false);
            this.camera.right = clientWidth;
            this.camera.bottom = -clientHeight;
            this.camera.updateProjectionMatrix();
        }

        const present = new Set(dices.map(({ dice }) => dice));
        this.items.forEach((item, dice) => {
            if (!present.has(dice)) {
                this.scene.remove(item.mesh, item.shadow);
                item.shadow.material.dispose();
                this.items.delete(dice);
            }
        });
        dices.forEach(({ dice, element }) => {
            let item = this.items.get(dice);
            const isNew = !item;
            item ??= this.addDice(dice);
            item.home.set(
                element.offsetLeft + element.offsetWidth / 2 - offsetLeft,
                offsetTop - element.offsetTop - element.offsetHeight / 2,
                0
            );
            if (isNew || !item.roll) {
                this.place(item, item.home, 0);
            }
        });
        this.requestFrame();
    }

    roll(faces: { dice: IDice, faceIndex: number }[], staggerDelay: number, duration: number): void {
        const now = performance.now();
        faces.forEach(({ dice, faceIndex }, i) => {
            const item = this.items.get(dice);
            if (!item) {
                return;
            }
            item.roll = {
                start: now + i * staggerDelay,
                duration,
                fromPosition: item.mesh.position.clone(),
                fromOrientation: item.mesh.quaternion.clone(),
                toOrientation: TILT.clone().multiply(this.getModel(dice).shape.faces[faceIndex].orientation),
                axis: new Vector3(-1, Math.random() - 0.5, (Math.random() - 0.5) / 2).normalize()
            };
        });
        this.requestFrame();
    }

    dispose(): void {
        cancelAnimationFrame(this.frame);
        this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
        this.items.forEach(item => item.shadow.material.dispose());
        this.models.forEach(({ shape, materials }) => {
            shape.geometry.dispose();
            materials.forEach(material => {
                material.map?.dispose();
                material.dispose();
            });
        });
        this.shadowGeometry.dispose();
        this.shadowTexture.dispose();
        this.renderer.dispose();
        // Browsers only allow a few contexts at once, and each dialog creates one
        this.renderer.forceContextLoss();
    }

    private requestFrame(): void {
        if (!this.frame) {
            this.frame = requestAnimationFrame(() => this.draw());
        }
    }

    private draw(): void {
        this.frame = 0;
        const now = performance.now();
        let rolling = false;
        this.items.forEach(item => {
            if (item.roll) {
                this.animate(item, item.roll, now);
                rolling ||= !!item.roll;
            }
        });
        this.renderer.render(this.scene, this.camera);
        if (rolling) {
            this.requestFrame();
        }
    }

    private animate(item: IDiceItem, roll: IRoll, now: number): void {
        const progress = Math.min(1, Math.max(0, (now - roll.start) / roll.duration));
        // Fast at first, then slows down until the final face
        const eased = 1 - (1 - progress) ** 3;
        const bounce = BOUNCES.find(({ end }) => progress <= end) ?? BOUNCES[BOUNCES.length - 1];
        const step = (progress - bounce.start) / (bounce.end - bounce.start);

        item.mesh.quaternion
            .setFromAxisAngle(roll.axis, eased * TURNS * 2 * Math.PI)
            .multiply(roll.fromOrientation.clone().slerp(roll.toOrientation, eased));
        this.place(item, roll.fromPosition.clone().lerp(item.home, eased), bounce.height * 4 * step * (1 - step));
        if (progress === 1) {
            item.mesh.quaternion.copy(roll.toOrientation);
            item.roll = undefined;
        }
    }

    private place(item: IDiceItem, ground: Vector3, height: number): void {
        item.mesh.position.copy(ground);
        item.mesh.position.y += height;
        item.shadow.position.set(ground.x + 3, ground.y - 5, -100);
        item.shadow.scale.setScalar(1 - height / 250);
        item.shadow.material.opacity = 0.5 - height / 200;
    }

    private addDice(dice: IDice): IDiceItem {
        const { shape, materials } = this.getModel(dice);
        const item: IDiceItem = {
            mesh: new Mesh(shape.geometry, materials),
            shadow: new Mesh(
                this.shadowGeometry,
                new MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false })
            ),
            home: new Vector3()
        };
        item.mesh.quaternion.copy(UNROLLED);
        this.scene.add(item.shadow, item.mesh);
        this.items.set(dice, item);
        return item;
    }

    private getModel(dice: IDice): IDiceModel {
        let model = this.models.get(dice.id);
        if (!model) {
            const shape = createDiceShape(dice.faces.length);
            const materials = shape.faces.map((face, i) => new MeshStandardMaterial({
                map: this.createFaceTexture(face, dice.faces[i].symbols, dice.color),
                roughness: 0.45
            }));
            model = { shape, materials };
            this.models.set(dice.id, model);
        }
        return model;
    }

    private createFaceTexture(face: IDiceFace, symbols: EDiceSymbol[], color?: EDiceColor): CanvasTexture {
        const { dice: diceColor, symbol: symbolColor } = getDiceColors(color);
        const { canvas, context } = createCanvas(TEXTURE_SIZE);
        const half = TEXTURE_SIZE / 2;
        context.fillStyle = diceColor;
        context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

        // Lighter edges, to look like a bevel
        context.beginPath();
        face.corners.forEach(({ x, y }) => context.lineTo(half + x * half, half - y * half));
        context.closePath();
        context.lineWidth = 12;
        context.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        context.stroke();

        const isTriangle = face.corners.length === 3;
        const innerRadius = face.innerRadius * half;
        const size = innerRadius * (symbols.length > 1 ? (isTriangle ? 1.1 : 0.9) : 1.25);
        const centerY = half + (isTriangle && symbols.length > 1 ? innerRadius * 0.25 : 0);
        symbols.forEach((symbol, i) => {
            const centerX = half + (i - (symbols.length - 1) / 2) * size;
            this.drawSymbol(context, symbol, symbolColor, centerX - size / 2, centerY - size / 2, size);
        });

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = 4;
        return texture;
    }

    private drawSymbol(target: CanvasRenderingContext2D, symbol: EDiceSymbol, color: string, x: number, y: number, size: number): void {
        const image = this.symbols.get(symbol);
        if (!image) {
            return;
        }
        const { canvas, context } = createCanvas(TEXTURE_SIZE);
        // Several shifted copies thicken the thin outlines, unreadable at this size otherwise
        [[0, 0], [-3, 0], [3, 0], [0, -3], [0, 3]].forEach(([dx, dy]) =>
            context.drawImage(image, 6 + dx, 6 + dy, TEXTURE_SIZE - 12, TEXTURE_SIZE - 12));
        context.globalCompositeOperation = 'source-in';
        context.fillStyle = color;
        context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
        target.drawImage(canvas, x, y, size, size);
    }
}

function createCanvas(size: number): { canvas: HTMLCanvasElement, context: CanvasRenderingContext2D } {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) {
        throw new Error('Canvas 2D is not available');
    }
    return { canvas, context };
}

function createShadowTexture(): CanvasTexture {
    const { canvas, context } = createCanvas(64);
    const gradient = context.createRadialGradient(32, 32, 8, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 1)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    return new CanvasTexture(canvas);
}
