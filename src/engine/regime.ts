import { REGIME_LABEL_FA, type MarketRegime } from '../types/trading';
import { clamp } from '../utils/format';

export interface RegimeResult {
  regime: MarketRegime;
  labelFa: string;
  strength: number;
}

export function detectMarketRegime(params: {
  adx: number;
  plusDI: number;
  minusDI: number;
  ema20: number;
  ema50: number;
  ema200: number;
  price: number;
  atrPct: number;
  bbWidthPct: number;
  medianAtrPct: number;
}): RegimeResult {
  const { adx, plusDI, minusDI, ema20, ema50, ema200, price, atrPct, bbWidthPct, medianAtrPct } = params;

  const volRatio = medianAtrPct > 0 ? atrPct / medianAtrPct : 1;
  if (volRatio >= 1.75 || bbWidthPct >= 11) {
    return {
      regime: 'HIGH_VOLATILITY',
      labelFa: REGIME_LABEL_FA.HIGH_VOLATILITY,
      strength: clamp((volRatio - 1) * 0.7, 0.35, 1),
    };
  }

  const bullStack = ema20 > ema50 && (ema50 >= ema200 * 0.997 || price > ema200);
  const bearStack = ema20 < ema50 && (ema50 <= ema200 * 1.003 || price < ema200);

  if (adx >= 21) {
    const strength = clamp((adx - 15) / 30, 0.25, 1);
    if (bullStack || (plusDI > minusDI + 4 && price > ema50)) {
      return {
        regime: 'TRENDING_UP',
        labelFa: REGIME_LABEL_FA.TRENDING_UP,
        strength,
      };
    }
    if (bearStack || (minusDI > plusDI + 4 && price < ema50)) {
      return {
        regime: 'TRENDING_DOWN',
        labelFa: REGIME_LABEL_FA.TRENDING_DOWN,
        strength,
      };
    }
  }

  return {
    regime: 'RANGING',
    labelFa: REGIME_LABEL_FA.RANGING,
    strength: clamp(1 - adx / 30, 0.25, 1),
  };
}
