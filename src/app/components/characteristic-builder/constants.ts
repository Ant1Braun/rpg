import { ECharacteristic } from '../../enums';

interface ICharacteristicStyle {
  color: string;
  icon: string;
}

const STYLES: { [key in ECharacteristic]: ICharacteristicStyle } = {
  [ECharacteristic.brawn]: { color: '#f87171', icon: 'fitness_center' },
  [ECharacteristic.intellect]: { color: '#60a5fa', icon: 'psychology' },
  [ECharacteristic.agility]: { color: '#4ade80', icon: 'directions_run' },
  [ECharacteristic.cunning]: { color: '#facc15', icon: 'theater_comedy' },
  [ECharacteristic.presence]: { color: '#f472b6', icon: 'record_voice_over' },
  [ECharacteristic.willpower]: { color: '#a78bfa', icon: 'self_improvement' }
};
const DEFAULT_STYLE: ICharacteristicStyle = { color: '#a1a1aa', icon: 'help_outline' };

/** A new skill has no characteristic yet, and an imported one may be unknown */
export function getCharacteristicStyle(characteristic: ECharacteristic | null): ICharacteristicStyle {
  return (characteristic && STYLES[characteristic]) ?? DEFAULT_STYLE;
}
