import type { Candle, StructureZone } from '../types/trading';
import { clamp } from '../utils/format';

export interface Pivot {
  index: number;
  price: number;
  type: 'high' | 'low';
}

export function findPivots(candles: Candle[], left = 3, right = 3): Pivot[] {
  const pivots: Pivot[] = [];
  for (let i = left; i < candles.length - right; i++) {
    let isHigh = true;
    let isLow = true;
    const h = candles[i].high;
    const l = candles[i].low;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (candles[j].high >= h) isHigh = false;
      if (candles[j].low <= l) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) pivots.push({ index: i, price: h, type: 'high' });
    if (isLow) pivots.push({ index: i, price: l, type: 'low' });
  }
  return pivots;
}

export interface StructureAnalysis {
  score: number;
  labelFa: string;
  zones: StructureZone[];
  nearestSupport: number | null;
  nearestResistance: number | null;
  summaryFa: string;
  metric: string;
}

export function analyzeMarketStructure(candles: Candle[], atrVal: number): StructureAnalysis {
  const len = candles.length;
  if (len < 30 || atrVal <= 0) {
    return {
      score: 0,
      labelFa: 'داده ناکافی',
      zones: [],
      nearestSupport: null,
      nearestResistance: null,
      summaryFa: 'تعداد کندل برای تحلیل ساختار کافی نیست',
      metric: 'N/A',
    };
  }

  const price = candles[len - 1].close;
  const recentCandles = candles.slice(Math.max(0, len - 120));
  const offset = len - recentCandles.length;
  const pivots = findPivots(recentCandles, 3, 3);
  const highs = pivots.filter((p) => p.type === 'high');
  const lows = pivots.filter((p) => p.type === 'low');

  let score = 0;
  let labelFa = 'ساختار خنثی';
  const tags: string[] = [];

  if (highs.length >= 2 && lows.length >= 2) {
    const h1 = highs[highs.length - 2];
    const h2 = highs[highs.length - 1];
    const l1 = lows[lows.length - 2];
    const l2 = lows[lows.length - 1];

    const hh = h2.price > h1.price;
    const hl = l2.price > l1.price;
    const lh = h2.price < h1.price;
    const ll = l2.price < l1.price;

    if (hh && hl) {
      score += 0.35;
      labelFa = 'صعودی (HH/HL)';
    } else if (lh && ll) {
      score -= 0.35;
      labelFa = 'نزولی (LH/LL)';
    } else if (hl && lh) {
      labelFa = 'فشردگی (Triangle)';
    } else {
      labelFa = 'دامنه نوسانی';
    }

    // BOS / CHoCH detection
    if (price > h2.price) {
      const isChoch = lh && ll;
      score += isChoch ? 0.45 : 0.35;
      tags.push(isChoch ? 'CHoCH↑' : 'BOS↑');
      labelFa = isChoch ? 'تغییر ساختار صعودی (CHoCH)' : 'شکست ساختار صعودی (BOS)';
    } else if (price < l2.price) {
      const isChoch = hh && hl;
      score -= isChoch ? 0.45 : 0.35;
      tags.push(isChoch ? 'CHoCH↓' : 'BOS↓');
      labelFa = isChoch ? 'تغییر ساختار نزولی (CHoCH)' : 'شکست ساختار نزولی (BOS)';
    }
  }

  // Cluster pivot points into support/resistance zones
  const zones: StructureZone[] = [];
  const clusterTol = atrVal * 0.65;
  const addCluster = (p: number, type: 'support' | 'resistance') => {
    const existing = zones.find((z) => z.type === type && Math.abs(z.price - p) <= clusterTol);
    if (existing) {
      existing.price = (existing.price * existing.strength + p) / (existing.strength + 1);
      existing.strength += 1;
    } else {
      zones.push({ type, price: p, strength: 1 });
    }
  };

  for (const p of pivots) {
    if (p.price < price) addCluster(p.price, 'support');
    else addCluster(p.price, 'resistance');
  }

  // Fair Value Gaps (FVG) in last 25 candles
  const fvgStart = Math.max(2, len - 25);
  for (let i = fvgStart; i < len - 1; i++) {
    const c1 = candles[i - 1];
    const c3 = candles[i + 1];
    if (c3.low > c1.high + atrVal * 0.25) {
      const mid = (c3.low + c1.high) / 2;
      if (price >= mid - atrVal * 0.8) {
        zones.push({ type: 'fvg_bull', price: mid, strength: 2 });
      }
    } else if (c1.low > c3.high + atrVal * 0.25) {
      const mid = (c1.low + c3.high) / 2;
      if (price <= mid + atrVal * 0.8) {
        zones.push({ type: 'fvg_bear', price: mid, strength: 2 });
      }
    }
  }

  // Order Blocks (last opposing candle before impulsive move > 1.8 ATR)
  const obStart = Math.max(offset + 2, len - 30);
  for (let i = obStart; i < len - 1; i++) {
    const prev = candles[i - 1];
    const impulse = candles[i];
    const body = Math.abs(impulse.close - impulse.open);
    if (body >= atrVal * 1.6) {
      if (impulse.close > impulse.open && prev.close < prev.open) {
        const obMid = (prev.open + prev.close) / 2;
        if (obMid <= price) zones.push({ type: 'ob_bull', price: obMid, strength: 2 });
      } else if (impulse.close < impulse.open && prev.close > prev.open) {
        const obMid = (prev.open + prev.close) / 2;
        if (obMid >= price) zones.push({ type: 'ob_bear', price: obMid, strength: 2 });
      }
    }
  }

  const supports = zones
    .filter((z) => (z.type === 'support' || z.type === 'ob_bull' || z.type === 'fvg_bull') && z.price < price)
    .sort((a, b) => b.price - a.price);
  const resistances = zones
    .filter((z) => (z.type === 'resistance' || z.type === 'ob_bear' || z.type === 'fvg_bear') && z.price > price)
    .sort((a, b) => a.price - b.price);

  const nearestSupport = supports[0]?.price ?? null;
  const nearestResistance = resistances[0]?.price ?? null;

  if (nearestSupport !== null && price - nearestSupport <= atrVal * 0.9) {
    const boost = supports[0].type !== 'support' ? 0.35 : 0.25;
    score += boost;
    tags.push(supports[0].type === 'ob_bull' ? 'OB خرید' : supports[0].type === 'fvg_bull' ? 'FVG خرید' : 'نزدیک حمایت');
  }
  if (nearestResistance !== null && nearestResistance - price <= atrVal * 0.9) {
    const drop = resistances[0].type !== 'resistance' ? 0.35 : 0.25;
    score -= drop;
    tags.push(
      resistances[0].type === 'ob_bear' ? 'OB فروش' : resistances[0].type === 'fvg_bear' ? 'FVG فروش' : 'نزدیک مقاومت'
    );
  }

  // Keep only top relevant zones
  const topZones = [...supports.slice(0, 3), ...resistances.slice(0, 3)];
  const clamped = clamp(score, -1, 1);

  return {
    score: clamped,
    labelFa,
    zones: topZones,
    nearestSupport,
    nearestResistance,
    summaryFa: tags.length > 0 ? `${labelFa} · ${tags.slice(0, 2).join('، ')}` : labelFa,
    metric: tags[0] ?? (clamped > 0.2 ? 'صعودی' : clamped < -0.2 ? 'نزولی' : 'خنثی'),
  };
}

export interface PatternAnalysis {
  score: number;
  patternsFa: string[];
  summaryFa: string;
  metric: string;
}

export function analyzeCandlePatterns(candles: Candle[], avgVolume: number): PatternAnalysis {
  const len = candles.length;
  if (len < 4) {
    return { score: 0, patternsFa: [], summaryFa: 'الگوی خاصی مشاهده نشد', metric: '—' };
  }

  const c0 = candles[len - 1];
  const c1 = candles[len - 2];
  const c2 = candles[len - 3];

  const body0 = Math.abs(c0.close - c0.open);
  const range0 = Math.max(c0.high - c0.low, 1e-9);
  const upperWick0 = c0.high - Math.max(c0.open, c0.close);
  const lowerWick0 = Math.min(c0.open, c0.close) - c0.low;
  const bull0 = c0.close > c0.open;
  const bull1 = c1.close > c1.open;
  const body1 = Math.abs(c1.close - c1.open);
  const volBoost = avgVolume > 0 && c0.volume > avgVolume * 1.15 ? 1.2 : 0.9;

  let score = 0;
  const patternsFa: string[] = [];

  // Bullish / Bearish Engulfing
  if (bull0 && !bull1 && c0.open <= c1.close && c0.close >= c1.open && body0 > body1 * 1.05) {
    score += 0.65 * volBoost;
    patternsFa.push('انگلفینگ صعودی');
  } else if (!bull0 && bull1 && c0.open >= c1.close && c0.close <= c1.open && body0 > body1 * 1.05) {
    score -= 0.65 * volBoost;
    patternsFa.push('انگلفینگ نزولی');
  }

  // Hammer / Bullish Pin Bar
  if (lowerWick0 >= body0 * 2.1 && upperWick0 <= range0 * 0.22 && body0 / range0 <= 0.35) {
    score += 0.52 * volBoost;
    patternsFa.push('پین‌بار صعودی (چکش)');
  }

  // Shooting Star / Bearish Pin Bar
  if (upperWick0 >= body0 * 2.1 && lowerWick0 <= range0 * 0.22 && body0 / range0 <= 0.35) {
    score -= 0.52 * volBoost;
    patternsFa.push('پین‌بار نزولی (شوتینگ استار)');
  }

  // Morning Star / Evening Star
  const body2 = Math.abs(c2.close - c2.open);
  const bull2 = c2.close > c2.open;
  if (!bull2 && bull0 && body1 < body2 * 0.45 && c0.close > (c2.open + c2.close) / 2 && body0 > body1 * 1.4) {
    score += 0.72 * volBoost;
    patternsFa.push('ستاره صبحگاهی');
  } else if (bull2 && !bull0 && body1 < body2 * 0.45 && c0.close < (c2.open + c2.close) / 2 && body0 > body1 * 1.4) {
    score -= 0.72 * volBoost;
    patternsFa.push('ستاره شامگاهی');
  }

  // Strong Marubozu impulse close
  if (body0 / range0 >= 0.78 && avgVolume > 0 && c0.volume > avgVolume * 1.35) {
    if (bull0) {
      score += 0.3;
      patternsFa.push('کندل قدرت صعودی');
    } else {
      score -= 0.3;
      patternsFa.push('کندل قدرت نزولی');
    }
  }

  // Inside-bar breakout (c1 inside c2, c0 breaks c2 with volume)
  if (c1.high < c2.high && c1.low > c2.low) {
    if (c0.close > c2.high && c0.volume >= avgVolume * 1.05) {
      score += 0.42;
      patternsFa.push('شکست صعودی اینسایدبار');
    } else if (c0.close < c2.low && c0.volume >= avgVolume * 1.05) {
      score -= 0.42;
      patternsFa.push('شکست نزولی اینسایدبار');
    }
  }

  const clamped = clamp(score, -1, 1);
  return {
    score: clamped,
    patternsFa,
    summaryFa: patternsFa.length > 0 ? patternsFa.join(' + ') : 'الگوی بازگشتی قوی دیده نشد',
    metric: patternsFa.length > 0 ? patternsFa[0] : 'خنثی',
  };
}

export interface DivergenceAnalysis {
  score: number;
  labelFa: string | null;
  summaryFa: string;
  metric: string;
}

export function analyzeRsiDivergence(candles: Candle[], rsiSeries: Array<number | null>): DivergenceAnalysis {
  const len = candles.length;
  if (len < 35) {
    return { score: 0, labelFa: null, summaryFa: 'واگرایی خاصی وجود ندارد', metric: 'ندارد' };
  }

  const window = Math.min(60, len);
  const start = len - window;
  const sub = candles.slice(start);
  const pivots = findPivots(sub, 2, 2);

  const lows = pivots.filter((p) => p.type === 'low' && rsiSeries[start + p.index] !== null);
  const highs = pivots.filter((p) => p.type === 'high' && rsiSeries[start + p.index] !== null);

  let score = 0;
  let labelFa: string | null = null;

  if (lows.length >= 2) {
    const p1 = lows[lows.length - 2];
    const p2 = lows[lows.length - 1];
    const r1 = rsiSeries[start + p1.index] as number;
    const r2 = rsiSeries[start + p2.index] as number;
    const isFresh = window - p2.index <= 16;

    if (isFresh && p2.index - p1.index >= 4) {
      if (p2.price < p1.price * 0.999 && r2 > r1 + 2.5) {
        score += 0.85;
        labelFa = 'واگرایی مثبت (Regular Bullish)';
      } else if (p2.price > p1.price * 1.001 && r2 < r1 - 2.5) {
        score += 0.55;
        labelFa = 'واگرایی مثبت مخفی (Hidden Bullish)';
      }
    }
  }

  if (highs.length >= 2) {
    const p1 = highs[highs.length - 2];
    const p2 = highs[highs.length - 1];
    const r1 = rsiSeries[start + p1.index] as number;
    const r2 = rsiSeries[start + p2.index] as number;
    const isFresh = window - p2.index <= 16;

    if (isFresh && p2.index - p1.index >= 4) {
      if (p2.price > p1.price * 1.001 && r2 < r1 - 2.5) {
        score -= 0.85;
        labelFa = labelFa ? 'واگرایی متضاد' : 'واگرایی منفی (Regular Bearish)';
      } else if (p2.price < p1.price * 0.999 && r2 > r1 + 2.5) {
        score -= 0.55;
        labelFa = labelFa ? 'واگرایی متضاد' : 'واگرایی منفی مخفی (Hidden Bearish)';
      }
    }
  }

  return {
    score: clamp(score, -1, 1),
    labelFa,
    summaryFa: labelFa ?? 'واگرایی فعال در پیوت‌های اخیر ثبت نشد',
    metric: score > 0.3 ? 'مثبت ↑' : score < -0.3 ? 'منفی ↓' : 'ندارد',
  };
}

export interface LiquiditySweepAnalysis {
  score: number;
  labelFa: string | null;
  summaryFa: string;
  metric: string;
  sweptLevel: number | null;
}

/**
 * Detects stop-hunt / liquidity sweeps (Wyckoff Spring & Upthrust) in the last 3 candles.
 * A bullish sweep wicks cleanly below a recent swing low and closes back above it.
 */
export function analyzeLiquiditySweep(
  candles: Candle[],
  atrVal: number,
  avgVolume: number
): LiquiditySweepAnalysis {
  const len = candles.length;
  if (len < 30 || atrVal <= 0) {
    return { score: 0, labelFa: null, summaryFa: 'شکار نقدینگی اخیر دیده نشد', metric: 'ندارد', sweptLevel: null };
  }

  // Reference swing low/high strictly BEFORE the last 3 candles
  const refStart = Math.max(0, len - 38);
  const refEnd = len - 4;
  let refLow = Infinity;
  let refHigh = -Infinity;
  for (let i = refStart; i <= refEnd; i++) {
    if (candles[i].low < refLow) refLow = candles[i].low;
    if (candles[i].high > refHigh) refHigh = candles[i].high;
  }

  let bestScore = 0;
  let labelFa: string | null = null;
  let sweptLevel: number | null = null;

  for (let idx = len - 3; idx < len; idx++) {
    const c = candles[idx];
    const freshness = idx === len - 1 ? 1.0 : idx === len - 2 ? 0.88 : 0.72;
    const volRatio = avgVolume > 0 ? c.volume / avgVolume : 1;
    const volBoost = volRatio >= 1.3 ? 1.2 : 0.9;
    const range = Math.max(c.high - c.low, 1e-12);

    // Bullish sweep (Spring)
    const sweepDepthLow = refLow - c.low;
    if (sweepDepthLow >= atrVal * 0.08 && sweepDepthLow <= atrVal * 1.9 && c.close > refLow) {
      const lowerWickRatio = (Math.min(c.open, c.close) - c.low) / range;
      if (lowerWickRatio >= 0.32 && candles[len - 1].close >= refLow) {
        const sc = clamp(0.75 * freshness * volBoost, 0.4, 1);
        if (sc > Math.abs(bestScore)) {
          bestScore = sc;
          labelFa = 'شکار نقدینگی کف (Spring / صعودی)';
          sweptLevel = c.low;
        }
      }
    }

    // Bearish sweep (Upthrust)
    const sweepDepthHigh = c.high - refHigh;
    if (sweepDepthHigh >= atrVal * 0.08 && sweepDepthHigh <= atrVal * 1.9 && c.close < refHigh) {
      const upperWickRatio = (c.high - Math.max(c.open, c.close)) / range;
      if (upperWickRatio >= 0.32 && candles[len - 1].close <= refHigh) {
        const sc = clamp(0.75 * freshness * volBoost, 0.4, 1);
        if (sc > Math.abs(bestScore)) {
          bestScore = -sc;
          labelFa = 'شکار نقدینگی سقف (Upthrust / نزولی)';
          sweptLevel = c.high;
        }
      }
    }
  }

  return {
    score: Number(bestScore.toFixed(3)),
    labelFa,
    summaryFa: labelFa ?? 'در ۳ کندل اخیر جمع‌آوری استاپ پشت سقف/کف ثبت نشد',
    metric: bestScore > 0.35 ? 'Spring ↑' : bestScore < -0.35 ? 'Upthrust ↓' : 'ندارد',
    sweptLevel,
  };
}

export interface FibConfluenceAnalysis {
  score: number;
  zoneFa: string | null;
  summaryFa: string;
  metric: string;
}

/**
 * Evaluates Fibonacci Retracement Golden Pocket (0.618-0.65) and OTE (0.5-0.786)
 * on the most recent meaningful impulse swing leg (last 70 candles).
 */
export function analyzeFibonacciConfluence(candles: Candle[], atrVal: number): FibConfluenceAnalysis {
  const len = candles.length;
  if (len < 30 || atrVal <= 0) {
    return { score: 0, zoneFa: null, summaryFa: 'موج کافی برای فیبوناچی نیست', metric: '—' };
  }

  const lookback = Math.min(70, len);
  const start = len - lookback;
  let hiIdx = start;
  let loIdx = start;
  for (let i = start; i < len - 1; i++) {
    if (candles[i].high > candles[hiIdx].high) hiIdx = i;
    if (candles[i].low < candles[loIdx].low) loIdx = i;
  }

  const swingHigh = candles[hiIdx].high;
  const swingLow = candles[loIdx].low;
  const leg = swingHigh - swingLow;
  if (leg < atrVal * 3.0) {
    return { score: 0, zoneFa: null, summaryFa: 'دامنه موج برای رسم فیبوناچی کوتاه است', metric: 'کوتاه' };
  }

  const price = candles[len - 1].close;
  const prevClose = candles[len - 2].close;
  const isBullImpulse = loIdx < hiIdx;

  if (isBullImpulse) {
    const retrace = (swingHigh - price) / leg;
    if (retrace >= 0.58 && retrace <= 0.68) {
      const bounce = price >= prevClose ? 0.15 : 0;
      return {
        score: clamp(0.75 + bounce, -1, 1),
        zoneFa: 'گلدن پاکت صعودی (Fib 0.618–0.65)',
        summaryFa: `قیمت در محدوده طلایی فیبوناچی (${retrace.toFixed(2)}) در حال واکنش است`,
        metric: `Fib ${retrace.toFixed(2)}`,
      };
    }
    if ((retrace >= 0.46 && retrace < 0.58) || (retrace > 0.68 && retrace <= 0.79)) {
      return {
        score: 0.45,
        zoneFa: `ناحیه OTE صعودی (Fib ${retrace.toFixed(2)})`,
        summaryFa: `پولبک سالم به ناحیه OTE موج صعودی`,
        metric: `Fib ${retrace.toFixed(2)}`,
      };
    }
    if (retrace < 0.08) {
      return {
        score: -0.22,
        zoneFa: 'نزدیک سقف موج (اشباع خرید)',
        summaryFa: 'قیمت بدون اصلاح روی سقف موج قرار دارد',
        metric: `سقف`,
      };
    }
    return {
      score: retrace > 0.85 ? -0.35 : 0.12,
      zoneFa: null,
      summaryFa: retrace > 0.85 ? 'اصلاح بیش از ۰.۸۵ موج صعودی (تضعیف ساختار)' : 'در میانه اصلاح موج صعودی',
      metric: `Fib ${retrace.toFixed(2)}`,
    };
  } else {
    const retrace = (price - swingLow) / leg;
    if (retrace >= 0.58 && retrace <= 0.68) {
      const reject = price <= prevClose ? 0.15 : 0;
      return {
        score: -clamp(0.75 + reject, 0, 1),
        zoneFa: 'گلدن پاکت نزولی (Fib 0.618–0.65)',
        summaryFa: `قیمت در محدوده طلایی فروش (${retrace.toFixed(2)}) قرار دارد`,
        metric: `Fib ${retrace.toFixed(2)}`,
      };
    }
    if ((retrace >= 0.46 && retrace < 0.58) || (retrace > 0.68 && retrace <= 0.79)) {
      return {
        score: -0.45,
        zoneFa: `ناحیه OTE نزولی (Fib ${retrace.toFixed(2)})`,
        summaryFa: 'پولبک سالم به ناحیه OTE موج نزولی',
        metric: `Fib ${retrace.toFixed(2)}`,
      };
    }
    if (retrace < 0.08) {
      return {
        score: 0.22,
        zoneFa: 'نزدیک کف موج (فروش بیش‌ازحد)',
        summaryFa: 'قیمت روی کف موج بدون پولبک است',
        metric: 'کف',
      };
    }
    return {
      score: retrace > 0.85 ? 0.35 : -0.12,
      zoneFa: null,
      summaryFa: retrace > 0.85 ? 'بازگشت بیش از ۰.۸۵ موج نزولی (تضعیف فروش)' : 'در میانه اصلاح موج نزولی',
      metric: `Fib ${retrace.toFixed(2)}`,
    };
  }
}
