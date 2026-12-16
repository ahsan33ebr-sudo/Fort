import type {
  AnalysisResult,
  ChannelVerification,
  ParsedChannelSignal,
  SignalSource,
} from '../types/trading';
import { clamp, priceDecimals, toPersianDigitsNormalized } from '../utils/format';

const PERSIAN_SYMBOL_MAP: Array<[RegExp, string]> = [
  [/بیت[\s‌-]*کوین/i, 'BTCUSDT'],
  [/اتریوم|اتريوم/i, 'ETHUSDT'],
  [/سولانا/i, 'SOLUSDT'],
  [/بی[\s‌-]*ان[\s‌-]*بی|بایننس[\s‌-]*کوین/i, 'BNBUSDT'],
  [/ریپل|ريپل/i, 'XRPUSDT'],
  [/تون[\s‌-]*کوین|تون(?=\s|$|\/)/i, 'TONUSDT'],
  [/دوج[\s‌-]*کوین|دوج(?=\s|$|\/)/i, 'DOGEUSDT'],
  [/کاردانو/i, 'ADAUSDT'],
  [/آوالانچ|اوالانچ/i, 'AVAXUSDT'],
  [/چین[\s‌-]*لینک|لینک/i, 'LINKUSDT'],
  [/لایت[\s‌-]*کوین/i, 'LTCUSDT'],
  [/ترون(?=\s|$|\/)/i, 'TRXUSDT'],
  [/سویی|سويي/i, 'SUIUSDT'],
  [/نیر(?=\s|$|\/)/i, 'NEARUSDT'],
  [/پپه/i, 'PEPEUSDT'],
  [/شیبا/i, 'SHIBUSDT'],
  [/فلوکی/i, 'FLOKIUSDT'],
  [/بونک/i, 'BONKUSDT'],
  [/آربیتروم/i, 'ARBUSDT'],
  [/اپتیمیزم/i, 'OPUSDT'],
  [/نات[\s‌-]*کوین/i, 'NOTUSDT'],
];

const IGNORE_TICKERS = new Set([
  'LONG',
  'SHORT',
  'BUY',
  'SELL',
  'ENTRY',
  'STOP',
  'LOSS',
  'SL',
  'TP',
  'TPS',
  'TARGET',
  'TARGETS',
  'USDT',
  'USD',
  'PERP',
  'SWAP',
  'SPOT',
  'FUTURES',
  'CROSS',
  'ISOLATED',
  'LEV',
  'LEVERAGE',
  'MARKET',
  'LIMIT',
  'CMP',
  'SIGNAL',
  'VIP',
  'FREE',
  'COIN',
  'PAIR',
  'ZONE',
  'PRICE',
  'NOW',
  'RISK',
  'HIGH',
  'LOW',
  'CALL',
  'PUT',
]);

function parseNumberToken(token: string): number | null {
  const cleaned = token.replace(/[,_\s$]/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function extractNumbers(segment: string): number[] {
  const matches = segment.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g);
  if (!matches) return [];
  const nums: number[] = [];
  for (const m of matches) {
    const n = parseNumberToken(m);
    if (n !== null) nums.push(n);
  }
  return nums;
}

function detectSymbol(text: string): string | null {
  // 1. Toobit style BTC-SWAP-USDT (check before generic -USDT matcher)
  const swapMatch = text.match(/[#$\s^]?([A-Z]{2,10})-SWAP-USDT\b/i);
  if (swapMatch) {
    const base = swapMatch[1].toUpperCase();
    if (!IGNORE_TICKERS.has(base)) return `${base}USDT`;
  }

  // 2. Explicit pair like ETH/USDT, ETHUSDT, #SOL-USDT, ETHUSDT.P
  const pairMatch = text.match(/[#$\s^]?([A-Z]{2,10})[\s/._-]*USDT(?:\.P|PERP|-SWAP)?\b/i);
  if (pairMatch) {
    const base = pairMatch[1].toUpperCase();
    if (!IGNORE_TICKERS.has(base)) return `${base}USDT`;
  }

  // 3. Hashtag or dollar ticker like #ETH, $BTC
  const tagMatches = text.matchAll(/[#$]([A-Z]{2,8})\b/gi);
  for (const m of tagMatches) {
    const base = m[1].toUpperCase();
    if (!IGNORE_TICKERS.has(base)) return `${base}USDT`;
  }

  // 4. Persian coin names
  for (const [regex, sym] of PERSIAN_SYMBOL_MAP) {
    if (regex.test(text)) return sym;
  }

  // 5. Known standalone tickers
  const known = text.match(/\b(BTC|ETH|SOL|BNB|XRP|TON|DOGE|ADA|AVAX|LINK|LTC|TRX|SUI|NEAR|PEPE|ARB|OP|NOT|DOT|MATIC|ATOM|APT|INJ|WIF|BONK|FIL|ETC|BCH|UNI|AAVE|SHIB)\b/i);
  if (known) return `${known[1].toUpperCase()}USDT`;

  return null;
}

function detectSide(text: string): 'LONG' | 'SHORT' | null {
  const hasLong = /\b(LONG|BUY|BULLISH)\b|لانگ|خرید|خريد|صعودی|صعودي|🟢|📈/i.test(text);
  const hasShort = /\b(SHORT|SELL|BEARISH)\b|شورت|فروش|نزولی|نزولي|🔴|📉/i.test(text);
  if (hasLong && !hasShort) return 'LONG';
  if (hasShort && !hasLong) return 'SHORT';

  // If both appear (e.g. text says "close long, open short" or has green/red emojis), check explicit keyword first
  const longWord = text.search(/\b(LONG|BUY)\b|لانگ|خرید|خريد/i);
  const shortWord = text.search(/\b(SHORT|SELL)\b|شورت|فروش/i);
  if (longWord >= 0 && (shortWord < 0 || longWord < shortWord)) return 'LONG';
  if (shortWord >= 0 && (longWord < 0 || shortWord < longWord)) return 'SHORT';
  return null;
}

export function parseChannelSignal(
  rawText: string,
  channelName = 'کانال سیگنال',
  source: Exclude<SignalSource, 'ai'> = 'manual'
): ParsedChannelSignal | null {
  if (!rawText || rawText.trim().length < 6) return null;
  const text = toPersianDigitsNormalized(rawText)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/٫/g, '.')
    .replace(/\u200c/g, ' ')
    .replace(/[–—]/g, '-')
    .trim();

  const symbol = detectSymbol(text);
  if (!symbol) return null;

  let side = detectSide(text);

  // Leverage
  let leverage: number | null = null;
  const levMatch = text.match(/(?:leverage|lev|اهرم|لوریج|لوريج)[^\d\n]{0,12}(\d{1,3})\s*x?/i) ??
    text.match(/\b(\d{1,3})\s*x\b/i);
  if (levMatch) {
    const lv = Number(levMatch[1]);
    if (lv >= 1 && lv <= 125) leverage = clamp(lv, 1, 20);
  }

  let entry: number | null = null;
  let entryRange: [number, number] | null = null;
  let isMarket = /\b(CMP|MARKET|NOW|CURRENT)\b|مارکت|قیمت\s*بازار|قیمت\s*فعلی|الان/i.test(text);
  let stopLoss: number | null = null;
  const takeProfits: number[] = [];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    // Stop Loss line (avoid \b after Persian chars since JS \b only matches ASCII word chars)
    if (/^\s*(?:🛑|❌|⛔|🔴|⚠️|❗️|•|-|\*)?\s*(?:stop\s*loss|stoploss|stop|sl|حد\s*ضرر|استاپ(?:\s*لاس)?)(?=$|[\s:：=\-0-9])/i.test(line)) {
      const rest = line.replace(/^.*?(?:stop\s*loss|stoploss|stop|sl|حد\s*ضرر|استاپ(?:\s*لاس)?)/i, '');
      const nums = extractNumbers(rest);
      if (nums.length > 0 && stopLoss === null) {
        stopLoss = nums[0];
      } else if (idx + 1 < lines.length) {
        const nextNums = extractNumbers(lines[idx + 1]);
        if (nextNums.length > 0 && stopLoss === null) stopLoss = nextNums[0];
      }
      continue;
    }

    // Entry line
    if (/^\s*(?:🎯|📍|🔹|🔸|✅|➡️|⚡|•|-|\*)?\s*(?:entry(?:\s*(?:zone|price|points?))?|buy\s*zone|sell\s*zone|ep|ورودی?|نقطه\s*ورود|محدوده\s*ورود|قیمت\s*ورود|پله\s*ورود)(?=$|[\s:：=\-0-9])/i.test(line)) {
      const rest = line.replace(
        /^.*?(?:entry(?:\s*(?:zone|price|points?))?|buy\s*zone|sell\s*zone|ep|ورودی?|نقطه\s*ورود|محدوده\s*ورود|قیمت\s*ورود|پله\s*ورود)/i,
        ''
      );
      if (/market|cmp|مارکت|بازار/i.test(rest)) isMarket = true;
      let nums = extractNumbers(rest);
      if (nums.length === 0 && !isMarket && idx + 1 < lines.length) {
        if (!/tp|target|تارگت|حد\s*سود|اهداف|هدف|stop|sl|حد\s*ضرر|استاپ/i.test(lines[idx + 1])) {
          nums = extractNumbers(lines[idx + 1]);
        }
      }
      if (nums.length >= 2) {
        const lo = Math.min(nums[0], nums[1]);
        const hi = Math.max(nums[0], nums[1]);
        entryRange = [lo, hi];
        entry = (lo + hi) / 2;
        isMarket = false;
      } else if (nums.length === 1) {
        entry = nums[0];
        isMarket = false;
      }
      continue;
    }

    // Take profit lines (TP1: 3300, Target 1: 3300, TP: 3300 - 3400 - 3500, تارگت 1: 3300, هدف 1: 3300)
    const tpMatch = line.match(
      /(?:take\s*profit\s*\d*|tp\s*\d+|tps?|targets?\s*\d*|تارگت(?:\s*ها|های)?\s*\d*|حد\s*سود\s*\d*|اهداف|هدف\s*\d*)\s*[:：\-=)]*\s*(.*)$/i
    );
    if (tpMatch) {
      const nums = extractNumbers(tpMatch[1]);
      if (nums.length > 0) {
        takeProfits.push(...nums);
      } else {
        // Check following bullet/number lines (e.g. "Targets:\n1) 3300\n2) 3400")
        let look = idx + 1;
        while (look < lines.length && look <= idx + 6) {
          const sub = lines[look];
          if (/stop|sl|حد\s*ضرر|استاپ|entry|ورود|lev|اهرم/i.test(sub)) break;
          const stripped = sub.replace(/^\s*(?:1️⃣|2️⃣|3️⃣|4️⃣|5️⃣|\d+\s*[.)\-:])\s*/, '');
          const subNums = extractNumbers(stripped);
          if (subNums.length === 1) {
            takeProfits.push(subNums[0]);
            look++;
          } else {
            break;
          }
        }
      }
      continue;
    }

    // Standalone numbered line when already collecting targets
    if (takeProfits.length > 0 && /^\s*(?:1️⃣|2️⃣|3️⃣|4️⃣|5️⃣|\d+\s*[.)\-:])\s*\d/.test(line)) {
      const stripped = line.replace(/^\s*(?:1️⃣|2️⃣|3️⃣|4️⃣|5️⃣|\d+\s*[.)\-:])\s*/, '');
      const nums = extractNumbers(stripped);
      if (nums.length === 1) takeProfits.push(nums[0]);
    }
  }

  // Fallback inline regex search for single-line messages like "ETHUSDT LONG Entry 3200 SL 3100 TP1 3300 TP2 3450"
  if (stopLoss === null) {
    const m = text.match(/(?:stop\s*loss|sl|حد\s*ضرر|استاپ(?:\s*لاس)?)\s*[:：=\-]?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/i);
    if (m) stopLoss = parseNumberToken(m[1]);
  }
  if (entry === null) {
    const m = text.match(
      /(?:entry|ep|نقطه\s*ورود|محدوده\s*ورود|قیمت\s*ورود|ورودی?)\s*[:：=\-]?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s*(?:-|to|تا)\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?))?/i
    );
    if (m) {
      const n1 = parseNumberToken(m[1]);
      const n2 = m[2] ? parseNumberToken(m[2]) : null;
      if (n1 !== null && n2 !== null) {
        entryRange = [Math.min(n1, n2), Math.max(n1, n2)];
        entry = (n1 + n2) / 2;
        isMarket = false;
      } else if (n1 !== null) {
        entry = n1;
        isMarket = false;
      }
    }
  }
  if (takeProfits.length === 0) {
    const tpAll = text.matchAll(/(?:tp\s*\d*|target\s*\d*|تارگت\s*\d*|حد\s*سود\s*\d*)\s*[:：=\-]\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/gi);
    for (const m of tpAll) {
      const n = parseNumberToken(m[1]);
      if (n !== null) takeProfits.push(n);
    }
  }

  // Filter out bogus numbers that are way off scale from entry/SL (e.g. percentage or index)
  const uniqueTps = Array.from(new Set(takeProfits));
  const ref = entry ?? stopLoss ?? uniqueTps[0] ?? null;
  const filteredTps = ref
    ? uniqueTps.filter((tp) => tp > ref * 0.25 && tp < ref * 4)
    : uniqueTps;

  // Infer side from TP vs Entry/SL geometry if not explicitly written
  if (!side && ref !== null) {
    if (filteredTps.length > 0 && entry !== null) {
      side = filteredTps[0] > entry ? 'LONG' : 'SHORT';
    } else if (stopLoss !== null && entry !== null) {
      side = stopLoss < entry ? 'LONG' : 'SHORT';
    }
  }

  if (!side) return null;
  if (entry === null && !isMarket && stopLoss === null && filteredTps.length === 0) return null;

  // Sort TPs in profit direction
  filteredTps.sort((a, b) => (side === 'LONG' ? a - b : b - a));

  // Parser completeness confidence
  let confidence = 40;
  if (entry !== null || isMarket) confidence += 20;
  if (stopLoss !== null) confidence += 20;
  if (filteredTps.length > 0) confidence += 15;
  if (filteredTps.length >= 2) confidence += 5;

  return {
    rawText,
    symbol,
    side,
    entry,
    entryRange,
    isMarket: entry === null ? true : isMarket,
    stopLoss,
    takeProfits: filteredTps.slice(0, 5),
    leverage,
    confidence,
    channelName: channelName.trim() || 'کانال سیگنال',
    source,
    receivedAt: Date.now(),
  };
}

export function verifyChannelSignal(
  parsed: ParsedChannelSignal,
  analysis: AnalysisResult | null,
  currentPrice: number
): ChannelVerification {
  const reasonsFa: string[] = [];
  const warningsFa: string[] = [];
  let score = 50;

  const entry = parsed.entry ?? currentPrice;
  const dec = priceDecimals(currentPrice);
  const atr = analysis?.indicators.atr14 ?? currentPrice * 0.015;
  const suggestedSL = Number(
    (parsed.side === 'LONG' ? entry - atr * 1.7 : entry + atr * 1.7).toFixed(dec)
  );
  const sl = parsed.stopLoss ?? suggestedSL;

  // 1. Validate SL & TP geometry
  const slValid = parsed.side === 'LONG' ? sl < entry : sl > entry;
  if (!slValid && parsed.stopLoss !== null) {
    score -= 35;
    warningsFa.push('حد ضرر (SL) در جهت اشتباه نسبت به نقطه ورود قرار گرفته است.');
  }
  if (parsed.stopLoss === null) {
    score -= 10;
    warningsFa.push(`کانال حد ضرر اعلام نکرده؛ Fort AI حد ضرر پیشنهادی ${suggestedSL} را محاسبه کرد.`);
  }

  const slDist = Math.max(Math.abs(entry - sl), currentPrice * 0.001);
  const slPct = (slDist / entry) * 100;
  if (slPct > 12) {
    score -= 15;
    warningsFa.push(`فاصله حد ضرر بسیار زیاد است (${slPct.toFixed(1)}%).`);
  } else if (slPct < 0.25) {
    score -= 12;
    warningsFa.push(`حد ضرر خیلی نزدیک است (${slPct.toFixed(2)}%) و احتمال استاپ‌هانت بالاست.`);
  }

  // 2. Risk:Reward check
  const primaryTp = parsed.takeProfits[Math.min(1, parsed.takeProfits.length - 1)] ?? parsed.takeProfits[0];
  let riskReward = 1.5;
  if (primaryTp !== undefined) {
    const tpValid = parsed.side === 'LONG' ? primaryTp > entry : primaryTp < entry;
    if (!tpValid) {
      score -= 30;
      warningsFa.push('تارگت اعلام‌شده در جهت اشتباه قرار دارد.');
      riskReward = 0;
    } else {
      riskReward = Number((Math.abs(primaryTp - entry) / slDist).toFixed(2));
      if (riskReward >= 2.0) {
        score += 12;
        reasonsFa.push(`نسبت ریسک به ریوارد عالی است (1:${riskReward}).`);
      } else if (riskReward >= 1.4) {
        score += 5;
        reasonsFa.push(`نسبت ریسک به ریوارد قابل قبول است (1:${riskReward}).`);
      } else {
        score -= 15;
        warningsFa.push(`نسبت ریسک به ریوارد پایین است (1:${riskReward}).`);
      }
    }
  } else {
    warningsFa.push('تارگتی ثبت نشده؛ در صورت باز کردن معامله تارگت‌های خودکار ATR اعمال می‌شود.');
  }

  // 3. Distance from live market price
  const priceDriftPct = Math.abs(currentPrice - entry) / currentPrice * 100;
  if (!parsed.isMarket && priceDriftPct > 3.5) {
    score -= 12;
    warningsFa.push(`قیمت فعلی ${priceDriftPct.toFixed(1)}% با نقطه ورود کانال فاصله دارد.`);
  }

  // 4. Compare against Fort AI multi-factor analysis
  if (analysis) {
    const dir = parsed.side === 'LONG' ? 1 : -1;
    const alignedRaw = analysis.rawScore * dir;
    if (alignedRaw >= 0.25) {
      score += 24;
      reasonsFa.push(
        `هم‌جهت با هوش مصنوعی Fort AI (${analysis.confidence}% اطمینان · ${analysis.regimeLabelFa}).`
      );
    } else if (alignedRaw >= 0.05) {
      score += 10;
      reasonsFa.push(`تأیید نسبی توسط اندیکاتورها در رژیم ${analysis.regimeLabelFa}.`);
    } else if (alignedRaw <= -0.25) {
      score -= 28;
      warningsFa.push(
        `خلاف تحلیل فعلی Fort AI است! (AI تمایل به ${analysis.rawScore > 0 ? 'صعود' : 'نزول'} دارد).`
      );
    } else {
      score -= 5;
      warningsFa.push('بازار از دید Fort AI در وضعیت خنثی یا مردد قرار دارد.');
    }

    const mtfFactor = analysis.factors.find((f) => f.id === 'mtf_alignment');
    if (mtfFactor) {
      if (mtfFactor.score * dir >= 0.25) {
        score += 8;
        reasonsFa.push(`تایم‌فریم بالاتر (${analysis.higherTimeframe}) این جهت را تأیید می‌کند.`);
      } else if (mtfFactor.score * dir <= -0.3) {
        score -= 10;
        warningsFa.push(`خلاف روند تایم‌فریم بالاتر (${analysis.higherTimeframe}) است.`);
      }
    }

    if (analysis.divergenceFa) {
      const divBull = analysis.divergenceFa.includes('مثبت');
      if ((divBull && parsed.side === 'LONG') || (!divBull && parsed.side === 'SHORT')) {
        score += 7;
        reasonsFa.push(`حمایت‌شده توسط ${analysis.divergenceFa}.`);
      }
    }
  } else {
    warningsFa.push('داده کندل برای بررسی عمیق در دسترس نبود؛ تنها ساختار عددی سیگنال بررسی شد.');
  }

  score = Math.round(clamp(score, 5, 98));
  let verdict: ChannelVerification['verdict'];
  let verdictLabelFa: string;
  if (score >= 66 && slValid && riskReward >= 1.2) {
    verdict = 'APPROVE';
    verdictLabelFa = 'تأیید قوی AI';
  } else if (score >= 48 && slValid) {
    verdict = 'CAUTION';
    verdictLabelFa = 'تأیید با احتیاط';
  } else {
    verdict = 'REJECT';
    verdictLabelFa = 'رد شده توسط AI';
  }

  if (reasonsFa.length === 0) {
    reasonsFa.push('بررسی ساختاری انجام شد؛ لطفاً پیش از ورود هشدارها را کنترل کنید.');
  }

  return {
    verdict,
    verdictLabelFa,
    score,
    aiSide: analysis?.side ?? 'NEUTRAL',
    aiConfidence: analysis?.confidence ?? 50,
    riskReward,
    reasonsFa,
    warningsFa,
    suggestedSL: parsed.stopLoss === null ? suggestedSL : undefined,
  };
}
