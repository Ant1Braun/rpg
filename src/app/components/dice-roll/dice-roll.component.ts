import { afterRenderEffect, AfterViewInit, ChangeDetectionStrategy, Component, computed, ElementRef, Inject, NgZone, OnDestroy, signal, untracked, viewChild, viewChildren } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { EDiceColor, EDiceSymbol } from '../../enums';
import { IDice, IFace } from '../../interfaces';
import { WhiteDice, RedDice, PurpleDice, BlueDice, GreenDice, YellowDice, OrangeDice } from './constants';
import { MatBadge } from '@angular/material/badge';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { MatTooltip } from '@angular/material/tooltip';
import { MatButtonModule } from '@angular/material/button';
import { DiceIconComponent } from './dice-icon.component';
import type { DiceScene } from './dice-scene';

// The dice gives each result a stable identity for the template to track
type RolledFace = IFace & { dice: IDice, faceIndex: number };

interface ITotal {
  symbol: EDiceSymbol;
  label: string;
  count: number;
  good: boolean;
}

/** Symbols that cancel each other, with the translation key of their name */
const OPPOSITES = [
  { good: EDiceSymbol.success, goodLabel: 'success', bad: EDiceSymbol.fail, badLabel: 'fail' },
  { good: EDiceSymbol.advantage, goodLabel: 'advantage', bad: EDiceSymbol.disadvantage, badLabel: 'disadvantage' },
  { good: EDiceSymbol.critical, goodLabel: 'critical_success', bad: EDiceSymbol.anti_critical, badLabel: 'critical_fail' },
  { good: EDiceSymbol.positive, goodLabel: 'positive', bad: EDiceSymbol.negative, badLabel: 'negative' }
];

const ROLL_DURATION = 1230;
const STOP_CHECK_INTERVAL = 40;
const MAX_STAGGER_DELAY = 80;
const MAX_TOTAL_STAGGER = 600;

function prefersReducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getBlankFace(dice: IDice): RolledFace {
  return { symbols: [], color: dice.color, dice, faceIndex: 0 };
}

function getRandomFace(dice: IDice): RolledFace {
  const faceIndex = Math.floor(Math.random() * dice.faces.length);
  return { ...dice.faces[faceIndex], faceIndex, color: dice.color, dice };
}

function getTotals(results: RolledFace[]): ITotal[] {
  const symbols = results.flatMap(r => r.symbols);
  const count = (symbol: EDiceSymbol) => symbols.filter(s => s === symbol).length;
  return OPPOSITES
    .map(({ good, goodLabel, bad, badLabel }) => {
      const delta = count(good) - count(bad);
      return delta > 0
        ? { symbol: good, label: goodLabel, count: delta, good: true }
        : { symbol: bad, label: badLabel, count: -delta, good: false };
    })
    .filter(total => total.count > 0);
}

/** The dice to choose from, by effect on the roll. The label is a translation key. */
const DICE_GROUPS = [
  { label: 'bonus', sign: '+', border: 'border-emerald-500', text: 'text-emerald-400', dices: [BlueDice, GreenDice, YellowDice] },
  { label: 'malus', sign: '−', border: 'border-red-500', text: 'text-red-400', dices: [WhiteDice, RedDice, PurpleDice] },
  { label: 'neutral', sign: '±', border: 'border-zinc-400', text: 'text-zinc-300', dices: [OrangeDice] }
];

@Component({
    selector: 'app-dice-roll',
    templateUrl: './dice-roll.component.html',
    styleUrl: './dice-roll.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
      CommonModule,
      TranslatePipe,
      MatBadge,
      MatTooltip,
      MatButtonModule,
      DiceIconComponent
    ]
})
export class DiceRollComponent implements AfterViewInit, OnDestroy {
  readonly diceGroups = DICE_GROUPS;
  /** One face per selected dice, sorted so that each group remains together */
  readonly results = signal<RolledFace[]>([]);
  readonly rolling = signal(false);
  readonly rollCount = signal(0);
  readonly staggerDelay = signal(0);
  readonly totals = computed(() => this.rolling() ? [] : getTotals(this.results()));
  /** The flat dice are used without WebGL, or when the user asks for less motion */
  readonly mode = signal<'loading' | '3d' | '2d'>(prefersReducedMotion() ? '2d' : 'loading');
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly diceButtons = viewChildren<ElementRef<HTMLElement>>('diceButton');
  private readonly stoppedDice = signal(0);
  private readonly scene = signal<DiceScene | undefined>(undefined);
  /** Final faces of the last roll */
  private readonly rolledFaces = signal<RolledFace[]>([]);
  private animatedFaces = this.rolledFaces();
  private resizeObserver?: ResizeObserver;
  private destroyed = false;
  private rollInterval?: ReturnType<typeof setInterval>;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: { dices: IDice[], name?: string },
    private dialogRef: MatDialogRef<DiceRollComponent>,
    private zone: NgZone
  ) {
    this.dialogRef.disableClose = true;
    // The same dice constant can be passed several times: copy it so each dice is unique
    this.results.set(data.dices.map(d => getBlankFace({ ...d })).sort((a, b) => a.dice.order - b.dice.order));

    // After each render, so that the scene has the dice just added before it rolls them
    afterRenderEffect(() => {
      this.syncScene();
      const faces = this.rolledFaces();
      if (faces !== this.animatedFaces) {
        this.animatedFaces = faces;
        untracked(() => this.scene()?.roll(faces, this.staggerDelay(), ROLL_DURATION));
      }
    });
  }

  ngAfterViewInit() {
    const canvas = this.canvas()?.nativeElement;
    if (canvas) {
      // Outside the zone, otherwise each animation frame would check the whole page
      this.zone.runOutsideAngular(() => this.loadScene(canvas));
    }
  }

  ngOnDestroy() {
    this.destroyed = true;
    clearInterval(this.rollInterval);
    this.disposeScene();
  }

  private async loadScene(canvas: HTMLCanvasElement): Promise<void> {
    try {
      const { DiceScene } = await import('./dice-scene');
      const scene = await DiceScene.create(canvas, () => this.useFlatDice());
      if (this.destroyed) {
        scene.dispose();
        return;
      }
      this.scene.set(scene);
      this.mode.set('3d');
      this.resizeObserver = new ResizeObserver(() => this.syncScene());
      this.resizeObserver.observe(canvas);
    } catch (error) {
      console.warn('3D dice are not available', error);
      this.useFlatDice();
    }
  }

  private syncScene(): void {
    const results = this.results();
    this.scene()?.sync(this.diceButtons().map((button, i) => ({ dice: results[i].dice, element: button.nativeElement })));
  }

  private useFlatDice(): void {
    this.disposeScene();
    this.mode.set('2d');
  }

  private disposeScene(): void {
    this.resizeObserver?.disconnect();
    this.scene()?.dispose();
    this.scene.set(undefined);
  }

  getColorClass(color?: EDiceColor): { [key in EDiceColor]?: boolean } | undefined {
    if (!color) {
      return;
    }
    return { [color]: true };
  }

  getDiceNumberById(id: string): number {
    return this.results().filter(r => r.dice.id === id).length;
  }

  isDiceRolling(index: number): boolean {
    return this.rolling() && index >= this.stoppedDice();
  }

  rollDices(): void {
    if (this.rolling() || !this.results().length || this.mode() === 'loading') {
      return;
    }
    this.rollCount.update(count => count + 1);

    const finalFaces = this.results().map(r => getRandomFace(r.dice));
    if (prefersReducedMotion()) {
      this.results.set(finalFaces);
      return;
    }

    const staggerDelay = Math.min(MAX_STAGGER_DELAY, MAX_TOTAL_STAGGER / finalFaces.length);
    // Dice stay blank while they roll: changing faces would flicker
    const blankFaces = finalFaces.map(face => getBlankFace(face.dice));
    this.rolling.set(true);
    this.stoppedDice.set(0);
    this.staggerDelay.set(staggerDelay);
    this.results.set(blankFaces);
    this.rolledFaces.set(finalFaces);
    const start = performance.now();
    this.rollInterval = setInterval(() => {
      // Dice stop one after the other, each when its own animation ends
      const elapsed = performance.now() - start - ROLL_DURATION;
      const stoppedDice = elapsed < 0 ? 0 : Math.min(finalFaces.length, Math.floor(elapsed / staggerDelay) + 1);
      if (stoppedDice === this.stoppedDice()) {
        return;
      }
      this.stoppedDice.set(stoppedDice);
      this.results.set(blankFaces.map((face, i) => i < stoppedDice ? finalFaces[i] : face));
      if (stoppedDice === finalFaces.length) {
        clearInterval(this.rollInterval);
        this.rolling.set(false);
      }
    }, STOP_CHECK_INTERVAL);
  }

  addDice(d: IDice): void {
    const face = getBlankFace({ ...d });
    this.results.update(results => {
      const nextIndex = results.findIndex(r => r.dice.order > d.order);
      const index = nextIndex < 0 ? results.length : nextIndex;
      return [...results.slice(0, index), face, ...results.slice(index)];
    });
  }

  removeDice(index: number): void {
    if (this.rolling()) {
      return;
    }
    this.results.update(results => results.filter((_, i) => i !== index));
  }

  closeDialog(): void {
    this.dialogRef.close(this.rollCount());
  }
}
