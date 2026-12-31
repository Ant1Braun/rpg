import { EDiceColor } from '../../enums';

interface IDiceColors {
    die: string;
    symbol: string;
}

const COLORS: { [key in EDiceColor]?: IDiceColors } = {
    [EDiceColor.blue]: { die: '#3c9bd6', symbol: '#000000' },
    [EDiceColor.green]: { die: '#1f6b23', symbol: '#ffffff' },
    [EDiceColor.orange]: { die: '#e67200', symbol: '#000000' },
    [EDiceColor.purple]: { die: '#6b1487', symbol: '#ffffff' },
    [EDiceColor.red]: { die: '#a01319', symbol: '#ffffff' },
    [EDiceColor.white]: { die: '#f2f2f2', symbol: '#000000' },
    [EDiceColor.yellow]: { die: '#d6c81a', symbol: '#000000' }
};
const DEFAULT_COLORS: IDiceColors = { die: '#888888', symbol: '#000000' };

export function getDiceColors(color?: EDiceColor): IDiceColors {
    return (color && COLORS[color]) ?? DEFAULT_COLORS;
}
