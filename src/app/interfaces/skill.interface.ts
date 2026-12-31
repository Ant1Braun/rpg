import { ECharacteristic } from '../enums';

export interface ISkill {
    name: string;
    level: number | null;
    characteristic: ECharacteristic | null;
}
