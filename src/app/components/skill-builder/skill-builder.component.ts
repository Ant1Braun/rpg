import { ChangeDetectionStrategy, Component, computed, HostListener, signal } from '@angular/core';
import { applyEach, form, FormField, max, min, required } from '@angular/forms/signals';
import { MatDialog } from '@angular/material/dialog';
import { ICharacteristic, IDice, ISkill } from '../../interfaces';
import { DiceRollComponent } from '../dice-roll/dice-roll.component';
import { DiceIconComponent } from '../dice-roll/dice-icon.component';
import { defaultSkills } from './constants';
import { ECharacteristic } from '../../enums';
import { GreenDice, YellowDice } from '../dice-roll/constants';
import { CharacteristicBuilderComponent } from '../characteristic-builder/characteristic-builder.component';
import { getCharacteristicStyle } from '../characteristic-builder/constants';
import { uniqBy } from 'lodash';
import { TranslatePipe } from '@ngx-translate/core';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

interface ISheet {
  fileName: string;
  autoPex: boolean;
  skills: ISkill[];
  characteristics: ICharacteristic[];
}

/** Columns of the Excel file, in order */
const COLUMNS = ['name', 'level', 'characteristic', 'characteristicLevel'] as const;
type Row = { [key in typeof COLUMNS[number]]?: unknown };

const DEFAULT_SKILL_LEVEL = 0;
const MAX_SKILL_LEVEL = 100;
const MIN_SKILL_LEVEL = 0;
const DEFAULT_CHARACTERISTIC_LEVEL = 1;
const MAX_CHARACTERISTIC_LEVEL = 5;
const MIN_CHARACTERISTIC_LEVEL = 1;

function clampSkillLevel(level: number | null): number {
  return Math.min(MAX_SKILL_LEVEL, Math.max(MIN_SKILL_LEVEL, level ?? DEFAULT_SKILL_LEVEL));
}

function getDices(skillLevel: number, characteristicLevel: number): IDice[] {
  if (skillLevel === 0) {
    return new Array(characteristicLevel).fill(GreenDice);
  }
  const diceNumberBySkill = Math.floor(skillLevel / 20);
  const yellowDices = Math.min(diceNumberBySkill, characteristicLevel);
  const greenDices = Math.abs(diceNumberBySkill - characteristicLevel);
  return new Array(yellowDices).fill(YellowDice).concat(new Array(greenDices).fill(GreenDice));
}

@Component({
    selector: 'app-skill-builder',
    templateUrl: './skill-builder.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
      FormField,
      TranslatePipe,
      MatExpansionModule,
      MatFormFieldModule,
      MatIcon,
      MatInputModule,
      MatSelectModule,
      MatSlideToggleModule,
      MatButtonModule,
      MatTooltip,
      DiceIconComponent
    ]
})
export class SkillBuilderComponent {
  readonly characteristics = Object.values(ECharacteristic);
  readonly getCharacteristicStyle = getCharacteristicStyle;
  readonly greenDice = GreenDice;
  readonly yellowDice = YellowDice;

  private readonly sheet = signal<ISheet>({
    fileName: '',
    autoPex: true,
    skills: defaultSkills,
    characteristics: this.characteristics.map(name => ({ name, level: DEFAULT_CHARACTERISTIC_LEVEL }))
  });
  readonly sheetForm = form(this.sheet, sheet => {
    applyEach(sheet.skills, skill => {
      required(skill.name);
      required(skill.level);
      min(skill.level, MIN_SKILL_LEVEL);
      max(skill.level, MAX_SKILL_LEVEL);
      required(skill.characteristic);
    });
  });
  readonly characteristicLevels = computed(() => new Map(this.sheet().characteristics.map(c => [c.name, c.level])));
  /** Every change creates a new sheet, so comparing with the last saved one is enough */
  private readonly savedSheet = signal(this.sheet());
  private readonly unsaved = computed(() => this.sheet() !== this.savedSheet());

  constructor(private dialog: MatDialog) { }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.unsaved()) {
      event.preventDefault();
    }
  }

  async onFileSelected(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    const { read, utils } = await import('xlsx');
    const workbook = read(await file.arrayBuffer());
    const rows = utils.sheet_to_json<Row>(workbook.Sheets[workbook.SheetNames[0]]);
    const characteristics = rows
      .filter(row => row.characteristic)
      .map(row => ({
        name: row.characteristic as ECharacteristic,
        level: Number(row.characteristicLevel) || DEFAULT_CHARACTERISTIC_LEVEL
      }));
    this.sheet.update(sheet => ({
      ...sheet,
      fileName: file.name.split('.')[0],
      skills: rows.map(row => ({
        name: String(row.name ?? ''),
        level: Number(row.level) || DEFAULT_SKILL_LEVEL,
        characteristic: (row.characteristic as ECharacteristic) ?? null
      })),
      characteristics: uniqBy(characteristics, 'name')
    }));
  }

  async onExportClicked(): Promise<void> {
    const { utils, writeFile } = await import('xlsx');
    const sheet = this.sheet();
    const rows = sheet.skills.map(({ name, level, characteristic }) => [
      name,
      level,
      characteristic,
      characteristic && this.characteristicLevels().get(characteristic)
    ]);
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, utils.aoa_to_sheet([[...COLUMNS], ...rows]), 'Report');
    writeFile(workbook, `${sheet.fileName || 'skills'}.xlsx`);
    this.savedSheet.set(sheet);
  }

  onDeleteClicked(index: number): void {
    this.sheetForm.skills().value.update(skills => skills.filter((_, i) => i !== index));
  }

  onChangeLevelClicked(index: number, change: number): void {
    this.sheetForm.skills[index].level().value.update(level => clampSkillLevel(clampSkillLevel(level) + change));
  }

  onAddNewSkillClicked(): void {
    this.sheetForm.skills().value.update(skills => [...skills, { name: '', level: DEFAULT_SKILL_LEVEL, characteristic: null }]);
  }

  onRollDicesClicked(index: number): void {
    const { name, level, characteristic } = this.sheet().skills[index];
    const characteristicLevel = (characteristic && this.characteristicLevels().get(characteristic)) ?? DEFAULT_CHARACTERISTIC_LEVEL;
    const dialogRef = this.dialog.open<DiceRollComponent, unknown, number>(DiceRollComponent, {
      data: { dices: getDices(clampSkillLevel(level), characteristicLevel), name },
      width: '760px',
      maxWidth: '95vw'
    });
    dialogRef.backdropClick().subscribe(() => dialogRef.componentInstance?.closeDialog());
    if (this.sheet().autoPex) {
      dialogRef.afterClosed().subscribe((rollCount = 0) => this.onChangeLevelClicked(index, rollCount));
    }
  }

  onShowCharacteristicsClicked(): void {
    const dialogRef = this.dialog.open(CharacteristicBuilderComponent, {
      data: {
        max: MAX_CHARACTERISTIC_LEVEL,
        min: MIN_CHARACTERISTIC_LEVEL,
        characteristics: this.sheetForm.characteristics
      },
      width: '520px',
      maxWidth: '95vw'
    });
    dialogRef.backdropClick().subscribe(() => dialogRef.componentInstance?.closeDialog());
  }
}
