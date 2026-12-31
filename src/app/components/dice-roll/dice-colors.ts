import { EDiceColor } from '../../enums';

interface IDiceColors {
    dice: string;
    symbol: string;
}

const COLORS: { [key in EDiceColor]?: IDiceColors } = {
    [EDiceColor.blue]: { dice: '#3c9bd6', symbol: '#000000' },
    [EDiceColor.green]: { dice: '#1f6b23', symbol: '#ffffff' },
    [EDiceColor.orange]: { dice: '#e67200', symbol: '#000000' },
    [EDiceColor.purple]: { dice: '#6b1487', symbol: '#ffffff' },
    [EDiceColor.red]: { dice: '#a01319', symbol: '#ffffff' },
    [EDiceColor.white]: { dice: '#f2f2f2', symbol: '#000000' },
    [EDiceColor.yellow]: { dice: '#d6c81a', symbol: '#000000' }
};
const DEFAULT_COLORS: IDiceColors = { dice: '#888888', symbol: '#000000' };

export function getDiceColors(color?: EDiceColor): IDiceColors {
    return (color && COLORS[color]) ?? DEFAULT_COLORS;
}
