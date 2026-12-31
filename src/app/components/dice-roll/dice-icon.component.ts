import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { IDice } from '../../interfaces';
import { getDiceColors } from './dice-colors';

interface IFacet {
  points: string;
  /** From -1, black, to 1, white */
  light: number;
}

interface ISolid {
  facets: IFacet[];
  symbol: { x: number, y: number, size: number };
}

const CENTER = 50;
const RADIUS = 47;

/** Point of a circle around the center, clockwise from the top, in degrees */
function polar(radius: number, angle: number): string {
  const radians = angle * Math.PI / 180;
  return `${(CENTER + radius * Math.sin(radians)).toFixed(1)},${(CENTER - radius * Math.cos(radians)).toFixed(1)}`;
}

function facet(light: number, ...points: string[]): IFacet {
  return { light, points: points.join(' ') };
}

const PENTAGON_RADIUS = 29;
/** The solids seen from the front, by number of faces */
const SOLIDS: Record<number, ISolid> = {
  6: {
    facets: [
      facet(0, '8,28', '72,28', '72,92', '8,92'),
      facet(0.3, '8,28', '26,10', '90,10', '72,28'),
      facet(-0.3, '72,28', '90,10', '90,74', '72,92')
    ],
    symbol: { x: 40, y: 60, size: 46 }
  },
  8: {
    facets: [
      facet(0, polar(RADIUS, 0), polar(RADIUS, 120), polar(RADIUS, 240)),
      facet(-0.2, polar(RADIUS, 0), polar(RADIUS, 60), polar(RADIUS, 120)),
      facet(-0.4, polar(RADIUS, 120), polar(RADIUS, 180), polar(RADIUS, 240)),
      facet(0.25, polar(RADIUS, 240), polar(RADIUS, 300), polar(RADIUS, 0))
    ],
    symbol: { x: 50, y: 52, size: 36 }
  },
  12: {
    facets: [
      facet(0, ...[0, 72, 144, 216, 288].map(angle => polar(PENTAGON_RADIUS, angle))),
      ...[0.1, -0.2, -0.4, -0.1, 0.3].map((light, i) => facet(
        light,
        polar(PENTAGON_RADIUS, i * 72),
        polar(RADIUS, i * 72),
        polar(RADIUS, i * 72 + 36),
        polar(RADIUS, i * 72 + 72),
        polar(PENTAGON_RADIUS, i * 72 + 72)
      ))
    ],
    symbol: { x: 50, y: 50, size: 36 }
  }
};

@Component({
  selector: 'app-dice-icon',
  template: `
    <svg viewBox="0 0 100 100" class="block w-full h-full" aria-hidden="true">
      @for (facet of solid().facets; track $index) {
        <polygon [attr.points]="facet.points" [attr.fill]="colors().dice" />
        <polygon [attr.points]="facet.points" [attr.fill]="facet.light < 0 ? '#000' : '#fff'" [attr.fill-opacity]="abs(facet.light)"
          stroke="#fff" stroke-opacity="0.45" stroke-width="2" stroke-linejoin="round" />
      }
      <image [attr.href]="'assets/icons/' + dice().defaultSymbol + '.png'" [class]="colors().symbol === '#ffffff' ? 'light' : 'dark'"
        [attr.x]="solid().symbol.x - solid().symbol.size / 2" [attr.y]="solid().symbol.y - solid().symbol.size / 2"
        [attr.width]="solid().symbol.size" [attr.height]="solid().symbol.size" />
    </svg>
  `,
  // The shadows thicken the thin outlines of some symbols
  styles: `
    .dark { filter: drop-shadow(0 0 1px #000); }
    .light { filter: invert(1) drop-shadow(0 0 1px #fff); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DiceIconComponent {
  readonly dice = input.required<IDice>();
  readonly solid = computed(() => SOLIDS[this.dice().faces.length] ?? SOLIDS[6]);
  readonly colors = computed(() => getDiceColors(this.dice().color));
  readonly abs = Math.abs;
}
