import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Inject, OnDestroy, OnInit } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { flatten } from 'lodash';
import { EDiceColor, EDiceSymbol } from '../../enums';
import { IDice, IFace } from '../../interfaces';
import { WhiteDice, RedDice, PurpleDice, BlueDice, GreenDice, YellowDice, OrangeDice } from './constants';
import { MatBadge } from '@angular/material/badge';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { MatTooltip } from '@angular/material/tooltip';
import { MatButtonModule } from '@angular/material/button';

// The die gives each result a stable identity for the template to track
type RolledFace = IFace & { die: IDice };

const ROLL_DURATION = 1230;
const STOP_CHECK_INTERVAL = 40;
const MAX_STAGGER_DELAY = 80;
const MAX_TOTAL_STAGGER = 600;

const defaultDices: IDice[] = [
  WhiteDice,
  RedDice,
  PurpleDice,
  BlueDice,
  GreenDice,
  YellowDice,
  OrangeDice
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
      MatButtonModule
    ]
})
export class DiceRollComponent implements OnInit, OnDestroy {
  results: RolledFace[] = [];
  dices: IDice[] = [];
  defaultDices = defaultDices.sort((a, b) => a.order - b.order);
  rollCount = 0;
  advantageLength = 0;
  successLength = 0;
  criticalLength = 0;
  positiveLength = 0;
  rolling = false;
  staggerDelay = 0;
  readonly EDiceSymbol = EDiceSymbol;
  readonly EDiceColor = EDiceColor;
  private stoppedDice = 0;
  private rollInterval?: ReturnType<typeof setInterval>;

  constructor(
    @Inject(MAT_DIALOG_DATA) private data: { dices: IDice[] },
    private dialogRef: MatDialogRef<DiceRollComponent>,
    private cdr: ChangeDetectorRef
  ) {
    this.dialogRef.disableClose = true;
  }

  ngOnInit() {
    this.setDefaultDices();
    this.results = this.dices.map(d => this.getBlankFace(d));
  }

  ngOnDestroy() {
    clearInterval(this.rollInterval);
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

  isDieRolling(index: number): boolean {
    return this.rolling && index >= this.stoppedDice;
  }

  rollDices(): void {
    if (this.rolling || !this.dices.length) {
      return;
    }
    this.advantageLength = 0;
    this.successLength = 0;
    this.criticalLength = 0;
    this.positiveLength = 0;
    this.rollCount++;

    this.dices.sort((a, b) => a.order - b.order);
    const finalFaces = this.getRandomFaces(this.dices);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.results = finalFaces;
      this.computeDelta();
      return;
    }

    this.rolling = true;
    this.stoppedDice = 0;
    this.staggerDelay = Math.min(MAX_STAGGER_DELAY, MAX_TOTAL_STAGGER / finalFaces.length);
    // Dice stay blank while they roll: changing faces would flicker
    const blankFaces = this.dices.map(d => this.getBlankFace(d));
    this.results = blankFaces;
    const start = performance.now();
    this.rollInterval = setInterval(() => {
      // Dice stop one after the other, each when its own CSS animation ends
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
        this.computeDelta();
      }
      this.cdr.markForCheck();
    }, STOP_CHECK_INTERVAL);
  }

  computeDelta(): void {
    this.advantageLength = flatten(this.results?.map(r => r.symbols)).filter((s: EDiceSymbol) => s === EDiceSymbol.advantage)?.length
      - flatten(this.results?.map(r => r.symbols)).filter((s: EDiceSymbol) => s === EDiceSymbol.disadvantage)?.length;
    this.successLength = flatten(this.results?.map(r => r.symbols)).filter((s: EDiceSymbol) => s === EDiceSymbol.success)?.length
      - flatten(this.results?.map(r => r.symbols)).filter((s: EDiceSymbol) => s === EDiceSymbol.fail)?.length;
    this.criticalLength = flatten(this.results?.map(r => r.symbols)).filter((s: EDiceSymbol) => s === EDiceSymbol.critical)?.length
      - flatten(this.results?.map(r => r.symbols)).filter((s: EDiceSymbol) => s === EDiceSymbol.anti_critical)?.length;
    this.positiveLength = flatten(this.results?.map(r => r.symbols)).filter((s: EDiceSymbol) => s === EDiceSymbol.positive)?.length
      - flatten(this.results?.map(r => r.symbols)).filter((s: EDiceSymbol) => s === EDiceSymbol.negative)?.length;
  }

  private getBlankFace(die: IDice): RolledFace {
    return { symbols: [], color: die.color, die };
  }

  private getRandomFaces(dices: IDice[]): RolledFace[] {
    return dices.map(dice => {
      const face = dice.faces[Math.floor(Math.random() * dice.faces.length)];
      return {
        ...face,
        color: dice.color,
        die: dice
      };
    });
  }

  addDice(d: IDice): void {
    const die = { ...d };
    this.dices.push(die);
    this.results.push(this.getBlankFace(die));
  }

  removeDice(index: number): void {
    if (this.rolling) {
      return;
    }
    this.dices.splice(index, 1);
    this.results = this.results.filter((_, i) => i !== index);
    this.computeDelta();
  }

  private setDefaultDices(): void {
    // The same die constant can be passed several times: copy it so each die is unique
    this.dices = this.data.dices.map(d => ({ ...d }));
  }

  closeDialog(): void {
    this.dialogRef.close(this.rollCount);
  }
}

