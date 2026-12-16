import { useEffect, useRef } from 'react';
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { AnalysisResult, Candle } from '../types/trading';
import { priceDecimals } from '../utils/format';

interface CandlestickChartProps {
  candles: Candle[];
  analysis: AnalysisResult | null;
  showEma: boolean;
  showBb: boolean;
  showLevels: boolean;
  height?: number;
}

export function CandlestickChart({
  candles,
  analysis,
  showEma,
  showBb,
  showLevels,
  height = 300,
}: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const ema20Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema200Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerRef = useRef<ISeriesApi<'Line'> | null>(null);
  const priceLinesRef = useRef<Array<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']>>>([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: '#090F1A' },
        textColor: '#94A3B8',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.06)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.06)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(20, 241, 198, 0.35)', labelBackgroundColor: '#0F172A' },
        horzLine: { color: 'rgba(20, 241, 198, 0.35)', labelBackgroundColor: '#0F172A' },
      },
      rightPriceScale: {
        borderColor: 'rgba(148, 163, 184, 0.14)',
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.14)',
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#10B981',
      downColor: '#F43F5E',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#F43F5E',
    });

    const ema20 = chart.addLineSeries({
      color: '#38BDF8',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const ema50 = chart.addLineSeries({
      color: '#F59E0B',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const ema200 = chart.addLineSeries({
      color: '#A78BFA',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const bbUpper = chart.addLineSeries({
      color: 'rgba(20, 241, 198, 0.4)',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const bbLower = chart.addLineSeries({
      color: 'rgba(20, 241, 198, 0.4)',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    ema20Ref.current = ema20;
    ema50Ref.current = ema50;
    ema200Ref.current = ema200;
    bbUpperRef.current = bbUpper;
    bbLowerRef.current = bbLower;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) chart.applyOptions({ width: w });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [height]);

  useEffect(() => {
    const cs = candleSeriesRef.current;
    if (!cs || candles.length === 0) return;

    const lastClose = candles[candles.length - 1].close;
    const dec = priceDecimals(lastClose);
    cs.applyOptions({
      priceFormat: {
        type: 'price',
        precision: dec,
        minMove: Math.pow(10, -dec),
      },
    });

    // Deduplicate timestamps strictly ascending for lightweight-charts safety
    const seen = new Set<number>();
    const cleanCandles: Candle[] = [];
    for (const c of candles) {
      if (!seen.has(c.time)) {
        seen.add(c.time);
        cleanCandles.push(c);
      }
    }

    cs.setData(
      cleanCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    const mapLine = (series: Array<number | null> | undefined) => {
      if (!series || series.length !== candles.length) return [];
      const out: Array<{ time: UTCTimestamp; value: number }> = [];
      const used = new Set<number>();
      for (let i = 0; i < candles.length; i++) {
        const v = series[i];
        const t = candles[i].time;
        if (v !== null && Number.isFinite(v) && !used.has(t)) {
          used.add(t);
          out.push({ time: t as UTCTimestamp, value: v });
        }
      }
      return out;
    };

    ema20Ref.current?.setData(showEma && analysis ? mapLine(analysis.overlays.ema20) : []);
    ema50Ref.current?.setData(showEma && analysis ? mapLine(analysis.overlays.ema50) : []);
    ema200Ref.current?.setData(showEma && analysis ? mapLine(analysis.overlays.ema200) : []);
    bbUpperRef.current?.setData(showBb && analysis ? mapLine(analysis.overlays.bbUpper) : []);
    bbLowerRef.current?.setData(showBb && analysis ? mapLine(analysis.overlays.bbLower) : []);

    // Clear and re-apply Entry/SL/TP lines
    for (const pl of priceLinesRef.current) {
      try {
        cs.removePriceLine(pl);
      } catch {
        // ignore
      }
    }
    priceLinesRef.current = [];

    if (showLevels && analysis) {
      const addLine = (price: number, color: string, title: string, style: LineStyle) => {
        if (!Number.isFinite(price) || price <= 0) return;
        priceLinesRef.current.push(
          cs.createPriceLine({
            price,
            color,
            lineWidth: 1,
            lineStyle: style,
            axisLabelVisible: true,
            title,
          })
        );
      };

      addLine(analysis.entry, '#38BDF8', 'ENTRY', LineStyle.Dashed);
      addLine(analysis.stopLoss, '#F43F5E', 'SL', LineStyle.Solid);
      addLine(analysis.takeProfits[0], '#34D399', 'TP1', LineStyle.Dashed);
      addLine(analysis.takeProfits[1], '#10B981', 'TP2', LineStyle.Dashed);
      addLine(analysis.takeProfits[2], '#14F1C6', 'TP3', LineStyle.Dotted);
    }

    if (cleanCandles.length > 75) {
      chartRef.current?.timeScale().setVisibleLogicalRange({
        from: cleanCandles.length - 85,
        to: cleanCandles.length + 5,
      });
    } else {
      chartRef.current?.timeScale().fitContent();
    }
  }, [candles, analysis, showEma, showBb, showLevels]);

  return (
    <div dir="ltr" className="relative w-full overflow-hidden rounded-xl border border-slate-800/80 bg-[#090F1A]">
      <div ref={containerRef} style={{ height }} className="w-full" />
      {candles.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
          در حال دریافت کندل‌ها...
        </div>
      )}
    </div>
  );
}
