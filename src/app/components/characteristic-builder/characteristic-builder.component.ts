import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { FormGroup } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { EControlName } from '../../enums';
import { getCharacteristicStyle } from './constants';

@Component({
    selector: 'app-characteristic-builder',
    templateUrl: './characteristic-builder.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
      TranslatePipe,
      MatButtonModule,
      MatIcon
    ]
})
export class CharacteristicBuilderComponent {
  readonly levels: number[];
  readonly getStyle = getCharacteristicStyle;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: {
      max: number,
      min: number,
      groups: FormGroup[],
    },
    private dialogRef: MatDialogRef<CharacteristicBuilderComponent>
  ) {
    this.dialogRef.disableClose = true;
    this.levels = Array.from({ length: data.max - data.min + 1 }, (_, i) => data.min + i);
  }

  setLevel(group: FormGroup, level: number): void {
    group.get(EControlName.LEVEL)?.setValue(level);
  }

  closeDialog(): void {
    this.dialogRef.close();
  }
}
