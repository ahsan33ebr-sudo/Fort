import type { Candle } from '../types/trading';

export function sma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(closes: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function stochRsi(
  rsiSeries: Array<number | null>,
  period = 14,
  smoothK = 3
): Array<number | null> {
  const raw: Array<number | null> = new Array(rsiSeries.length).fill(null);
  for (let i = period - 1; i < rsiSeries.length; i++) {
    let min = Infinity;
    let max = -Infinity;
    let valid = true;
    for (let j = i - period + 1; j <= i; j++) {
      const v = rsiSeries[j];
      if (v === null) {
        valid = false;
        break;
      }
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (!valid) continue;
    const cur = rsiSeries[i] as number;
    raw[i] = max === min ? 50 : ((cur - min) / (max - min)) * 100;
  }

  const out: Array<number | null> = new Array(rsiSeries.length).fill(null);
  for (let i = 0; i < raw.length; i++) {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - smoothK + 1); j <= i; j++) {
      if (raw[j] !== null) {
        sum += raw[j] as number;
        count++;
      }
    }
    if (count === smoothK) out[i] = sum / smoothK;
  }
  return out;
}

export interface MacdSeries {
  macd: Array<number | null>;
  signal: Array<number | null>;
  histogram: Array<number | null>;
}

export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9): MacdSeries {
  const fastEma = ema(closes, fast);
  const slowEma = ema(closes, slow);
  const macdLine: Array<number | null> = new Array(closes.length).fill(null);
  const validValues: number[] = [];
  const validIndices: number[] = [];

  for (let i = 0; i < closes.length; i++) {
    if (fastEma[i] !== null && slowEma[i] !== null) {
      const val = (fastEma[i] as number) - (slowEma[i] as number);
      macdLine[i] = val;
      validValues.push(val);
      validIndices.push(i);
    }
  }

  const sigCompact = ema(validValues, signalPeriod);
  const signalLine: Array<number | null> = new Array(closes.length).fill(null);
  const histogram: Array<number | null> = new Array(closes.length).fill(null);

  for (let k = 0; k < validIndices.length; k++) {
    const idx = validIndices[k];
    const s = sigCompact[k];
    if (s !== null) {
      signalLine[idx] = s;
      histogram[idx] = (macdLine[idx] as number) - s;
    }
  }

  return { macd: macdLine, signal: signalLine, histogram };
}

export interface BollingerSeries {
  upper: Array<number | null>;
  middle: Array<number | null>;
  lower: Array<number | null>;
  widthPct: Array<number | null>;
  percentB: Array<number | null>;
}

export function bollingerBands(closes: number[], period = 20, stdDevMult = 2): BollingerSeries {
  const len = closes.length;
  const upper: Array<number | null> = new Array(len).fill(null);
  const middle = sma(closes, period);
  const lower: Array<number | null> = new Array(len).fill(null);
  const widthPct: Array<number | null> = new Array(len).fill(null);
  const percentB: Array<number | null> = new Array(len).fill(null);

  for (let i = period - 1; i < len; i++) {
    const mid = middle[i];
    if (mid === null) continue;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = closes[j] - mid;
      variance += diff * diff;
    }
    const sd = Math.sqrt(variance / period);
    const u = mid + stdDevMult * sd;
    const l = mid - stdDevMult * sd;
    upper[i] = u;
    lower[i] = l;
    widthPct[i] = mid > 0 ? ((u - l) / mid) * 100 : 0;
    percentB[i] = u === l ? 0.5 : (closes[i] - l) / (u - l);
  }

  return { upper, middle, lower, widthPct, percentB };
}

export function atr(candles: Candle[], period = 14): Array<number | null> {
  const len = candles.length;
  const out: Array<number | null> = new Array(len).fill(null);
  if (len <= period) return out;

  const tr: number[] = new Array(len).fill(0);
  tr[0] = candles[0].high - candles[0].low;
  for (let i = 1; i < len; i++) {
    const h = candles[i].high;
    const l = candles[i].low;
    const pc = candles[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }

  let sum = 0;
  for (let i = 1; i <= period; i++) sum += tr[i];
  let prev = sum / period;
  out[period] = prev;
  for (let i = period + 1; i < len; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}

export interface AdxSeries {
  adx: Array<number | null>;
  plusDI: Array<number | null>;
  minusDI: Array<number | null>;
}

export function adx(candles: Candle[], period = 14): AdxSeries {
  const len = candles.length;
  const adxOut: Array<number | null> = new Array(len).fill(null);
  const plusOut: Array<number | null> = new Array(len).fill(null);
  const minusOut: Array<number | null> = new Array(len).fill(null);
  if (len <= period * 2) return { adx: adxOut, plusDI: plusOut, minusDI: minusOut };

  let trSum = 0;
  let plusSum = 0;
  let minusSum = 0;
  const dx: number[] = [];
  const dxIdx: number[] = [];

  for (let i = 1; i < len; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    const plusDM = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDM = downMove > upMove && downMove > 0 ? downMove : 0;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );

    if (i <= period) {
      trSum += tr;
      plusSum += plusDM;
      minusSum += minusDM;
      if (i === period) {
        const pdi = trSum === 0 ? 0 : (plusSum / trSum) * 100;
        const mdi = trSum === 0 ? 0 : (minusSum / trSum) * 100;
        plusOut[i] = pdi;
        minusOut[i] = mdi;
        const denom = pdi + mdi;
        dx.push(denom === 0 ? 0 : (Math.abs(pdi - mdi) / denom) * 100);
        dxIdx.push(i);
      }
    } else {
      trSum = trSum - trSum / period + tr;
      plusSum = plusSum - plusSum / period + plusDM;
      minusSum = minusSum - minusSum / period + minusDM;
      const pdi = trSum === 0 ? 0 : (plusSum / trSum) * 100;
      const mdi = trSum === 0 ? 0 : (minusSum / trSum) * 100;
      plusOut[i] = pdi;
      minusOut[i] = mdi;
      const denom = pdi + mdi;
      dx.push(denom === 0 ? 0 : (Math.abs(pdi - mdi) / denom) * 100);
      dxIdx.push(i);
    }
  }

  if (dx.length >= period) {
    let adxSum = 0;
    for (let i = 0; i < period; i++) adxSum += dx[i];
    let prevAdx = adxSum / period;
    adxOut[dxIdx[period - 1]] = prevAdx;
    for (let i = period; i < dx.length; i++) {
      prevAdx = (prevAdx * (period - 1) + dx[i]) / period;
      adxOut[dxIdx[i]] = prevAdx;
    }
  }

  return { adx: adxOut, plusDI: plusOut, minusDI: minusOut };
}

export function supertrend(
  candles: Candle[],
  period = 10,
  multiplier = 3
): { direction: Array<1 | -1>; value: Array<number> } {
  const len = candles.length;
  const direction: Array<1 | -1> = new Array(len).fill(1);
  const value: Array<number> = new Array(len).fill(0);
  const atrSeries = atr(candles, period);

  const upperBand: number[] = new Array(len).fill(0);
  const lowerBand: number[] = new Array(len).fill(0);

  for (let i = 0; i < len; i++) {
    const hl2 = (candles[i].high + candles[i].low) / 2;
    const a = atrSeries[i] ?? candles[i].high - candles[i].low;
    const basicUpper = hl2 + multiplier * a;
    const basicLower = hl2 - multiplier * a;

    if (i === 0) {
      upperBand[i] = basicUpper;
      lowerBand[i] = basicLower;
      direction[i] = candles[i].close >= candles[i].open ? 1 : -1;
      value[i] = direction[i] === 1 ? lowerBand[i] : upperBand[i];
      continue;
    }

    upperBand[i] =
      basicUpper < upperBand[i - 1] || candles[i - 1].close > upperBand[i - 1]
        ? basicUpper
        : upperBand[i - 1];
    lowerBand[i] =
      basicLower > lowerBand[i - 1] || candles[i - 1].close < lowerBand[i - 1]
        ? basicLower
        : lowerBand[i - 1];

    if (direction[i - 1] === 1) {
      direction[i] = candles[i].close < lowerBand[i] ? -1 : 1;
    } else {
      direction[i] = candles[i].close > upperBand[i] ? 1 : -1;
    }
    value[i] = direction[i] === 1 ? lowerBand[i] : upperBand[i];
  }

  return { direction, value };
}

export function rollingVwap(candles: Candle[], window = 48): Array<number> {
  const out: number[] = new Array(candles.length).fill(0);
  let pvSum = 0;
  let vSum = 0;
  for (let i = 0; i < candles.length; i++) {
    const tp = (candles[i].high + candles[i].low + candles[i].close) / 3;
    const vol = Math.max(candles[i].volume, 0);
    pvSum += tp * vol;
    vSum += vol;
    if (i >= window) {
      const old = candles[i - window];
      const oldTp = (old.high + old.low + old.close) / 3;
      const oldVol = Math.max(old.volume, 0);
      pvSum -= oldTp * oldVol;
      vSum -= oldVol;
    }
    out[i] = vSum > 0 ? pvSum / vSum : candles[i].close;
  }
  return out;
}

export function obv(candles: Candle[]): number[] {
  const out: number[] = new Array(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].close > candles[i - 1].close) out[i] = out[i - 1] + candles[i].volume;
    else if (candles[i].close < candles[i - 1].close) out[i] = out[i - 1] - candles[i].volume;
    else out[i] = out[i - 1];
  }
  return out;
}

export function mfi(candles: Candle[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  const pos: number[] = new Array(candles.length).fill(0);
  const neg: number[] = new Array(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    const mf = tp[i] * candles[i].volume;
    if (tp[i] > tp[i - 1]) pos[i] = mf;
    else if (tp[i] < tp[i - 1]) neg[i] = mf;
  }
  for (let i = period; i < candles.length; i++) {
    let pSum = 0;
    let nSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      pSum += pos[j];
      nSum += neg[j];
    }
    out[i] = nSum === 0 ? 100 : 100 - 100 / (1 + pSum / nSum);
  }
  return out;
}

export function cci(candles: Candle[], period = 20): Array<number | null> {
  const out: Array<number | null> = new Array(candles.length).fill(null);
  if (candles.length < period) return out;
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  const tpSma = sma(tp, period);
  for (let i = period - 1; i < candles.length; i++) {
    const mean = tpSma[i] as number;
    let dev = 0;
    for (let j = i - period + 1; j <= i; j++) dev += Math.abs(tp[j] - mean);
    const md = dev / period;
    out[i] = md === 0 ? 0 : (tp[i] - mean) / (0.015 * md);
  }
  return out;
}

export function lastValid(series: Array<number | null>, fallback = 0): number {
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i] !== null && Number.isFinite(series[i] as number)) return series[i] as number;
  }
  return fallback;
}
