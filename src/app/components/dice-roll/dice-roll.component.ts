import { AfterViewChecked, AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Inject, NgZone, OnDestroy, OnInit, QueryList, ViewChild, ViewChildren } from '@angular/core';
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
export class DiceRollComponent implements OnInit, AfterViewInit, AfterViewChecked, OnDestroy {
  @ViewChild('canvas') canvas?: ElementRef<HTMLCanvasElement>;
  @ViewChildren('diceButton') diceButtons?: QueryList<ElementRef<HTMLElement>>;
  results: RolledFace[] = [];
  dices: IDice[] = [];
  readonly diceGroups = DICE_GROUPS;
  rollCount = 0;
  totals: ITotal[] = [];
  rolling = false;
  staggerDelay = 0;
  /** The flat dice are used without WebGL, or when the user asks for less motion */
  mode: 'loading' | '3d' | '2d' = prefersReducedMotion() ? '2d' : 'loading';
  private stoppedDice = 0;
  private scene?: DiceScene;
  private resizeObserver?: ResizeObserver;
  private destroyed = false;
  private rollInterval?: ReturnType<typeof setInterval>;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: { dices: IDice[], name?: string },
    private dialogRef: MatDialogRef<DiceRollComponent>,
    private cdr: ChangeDetectorRef,
    private zone: NgZone
  ) {
    this.dialogRef.disableClose = true;
  }

  ngOnInit() {
    this.setDefaultDices();
    this.results = this.dices.map(d => this.getBlankFace(d));
  }

  ngAfterViewInit() {
    if (this.canvas) {
      this.loadScene(this.canvas.nativeElement);
    }
  }

  ngAfterViewChecked() {
    this.syncScene();
  }

  ngOnDestroy() {
    this.destroyed = true;
    clearInterval(this.rollInterval);
    this.disposeScene();
  }

  private async loadScene(canvas: HTMLCanvasElement): Promise<void> {
    try {
      const { DiceScene } = await import('./dice-scene');
      // Outside the zone, otherwise each animation frame would check the whole page
      const scene = await this.zone.runOutsideAngular(() => DiceScene.create(canvas, () => this.zone.run(() => this.useFlatDice())));
      if (this.destroyed) {
        scene.dispose();
        return;
      }
      this.scene = scene;
      this.syncScene();
      this.resizeObserver = new ResizeObserver(() => this.syncScene());
      this.resizeObserver.observe(canvas);
      this.mode = '3d';
      this.cdr.markForCheck();
    } catch (error) {
      console.warn('3D dice are not available', error);
      this.useFlatDice();
    }
  }

  private syncScene(): void {
    const buttons = this.diceButtons?.toArray() ?? [];
    this.zone.runOutsideAngular(() =>
      this.scene?.sync(buttons.map((button, i) => ({ dice: this.results[i].dice, element: button.nativeElement }))));
  }

  private useFlatDice(): void {
    this.disposeScene();
    this.mode = '2d';
    this.cdr.markForCheck();
  }

  private disposeScene(): void {
    this.resizeObserver?.disconnect();
    this.scene?.dispose();
    this.scene = undefined;
  }

  getColorClass(color?: EDiceColor): { [key in EDiceColor]?: boolean } | undefined {
    if (!color) {
      return;
    }
    return { [color]: true };
  }

  getDiceNumberById(id: string): number {
    return this.dices.filter(e => e.id === id).length;
  }

  isDiceRolling(index: number): boolean {
    return this.rolling && index >= this.stoppedDice;
  }

  rollDices(): void {
    if (this.rolling || !this.dices.length || this.mode === 'loading') {
      return;
    }
    // Dice added since the last frame are not in the scene yet
    this.cdr.detectChanges();
    this.syncScene();
    this.totals = [];
    this.rollCount++;

    const finalFaces = this.getRandomFaces(this.dices);
    if (prefersReducedMotion()) {
      this.results = finalFaces;
      this.computeTotals();
      return;
    }

    this.rolling = true;
    this.stoppedDice = 0;
    this.staggerDelay = Math.min(MAX_STAGGER_DELAY, MAX_TOTAL_STAGGER / finalFaces.length);
    // Dice stay blank while they roll: changing faces would flicker
    const blankFaces = this.dices.map(d => this.getBlankFace(d));
    this.results = blankFaces;
    this.zone.runOutsideAngular(() => this.scene?.roll(finalFaces, this.staggerDelay, ROLL_DURATION));
    const start = performance.now();
    this.rollInterval = setInterval(() => {
      // Dice stop one after the other, each when its own animation ends
      const elapsed = performance.now() - start - ROLL_DURATION;
      const stoppedDice = elapsed < 0 ? 0 : Math.min(finalFaces.length, Math.floor(elapsed / this.staggerDelay) + 1);
      if (stoppedDice === this.stoppedDice) {
        return;
      }
      this.stoppedDice = stoppedDice;
      this.results = blankFaces.map((face, i) => i < stoppedDice ? finalFaces[i] : face);
      if (this.stoppedDice === finalFaces.length) {
        clearInterval(this.rollInterval);
        this.rolling = false;
        this.computeTotals();
      }
      this.cdr.markForCheck();
    }, STOP_CHECK_INTERVAL);
  }

  private computeTotals(): void {
    const symbols = this.results.flatMap(r => r.symbols);
    const count = (symbol: EDiceSymbol) => symbols.filter(s => s === symbol).length;
    this.totals = OPPOSITES
      .map(({ good, goodLabel, bad, badLabel }) => {
        const delta = count(good) - count(bad);
        return delta > 0
          ? { symbol: good, label: goodLabel, count: delta, good: true }
          : { symbol: bad, label: badLabel, count: -delta, good: false };
      })
      .filter(total => total.count > 0);
  }

  private getBlankFace(dice: IDice): RolledFace {
    return { symbols: [], color: dice.color, dice, faceIndex: 0 };
  }

  private getRandomFaces(dices: IDice[]): RolledFace[] {
    return dices.map(dice => {
      const faceIndex = Math.floor(Math.random() * dice.faces.length);
      return {
        ...dice.faces[faceIndex],
        faceIndex,
        color: dice.color,
        dice
      };
    });
  }

  addDice(d: IDice): void {
    const dice = { ...d };
    // The dice stay sorted, so that each group remains together
    const nextIndex = this.dices.findIndex(other => other.order > dice.order);
    const index = nextIndex < 0 ? this.dices.length : nextIndex;
    this.dices.splice(index, 0, dice);
    this.results.splice(index, 0, this.getBlankFace(dice));
  }

  removeDice(index: number): void {
    if (this.rolling) {
      return;
    }
    this.dices.splice(index, 1);
    this.results = this.results.filter((_, i) => i !== index);
    this.computeTotals();
  }

  private setDefaultDices(): void {
    // The same dice constant can be passed several times: copy it so each dice is unique
    this.dices = this.data.dices.map(d => ({ ...d })).sort((a, b) => a.order - b.order);
  }

  closeDialog(): void {
    this.dialogRef.close(this.rollCount);
  }
}

