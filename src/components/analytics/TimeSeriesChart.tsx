import React, { useState } from 'react';
import { TrendingUp, DollarSign, MousePointerClick, Calendar, ArrowUpRight } from 'lucide-react';

export interface TimeSeriesDay {
  date: string;
  label: string;
  spendMinor: number;
  revenueMinor: number;
  clicks: number;
  validClicks: number;
  conversions: number;
}

interface TimeSeriesChartProps {
  days: TimeSeriesDay[];
  currency?: string;
  title?: string;
  subtitle?: string;
}

export const TimeSeriesChart: React.FC<TimeSeriesChartProps> = ({
  days,
  currency = 'XOF',
  title = 'Évolution temporelle (30 derniers jours)',
  subtitle = 'Métriques réelles agrégées par événement et journal comptable',
}) => {
  const [activeMetric, setActiveMetric] = useState<'spend' | 'revenue' | 'clicks'>('clicks');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  if (!days || days.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-slate-500">
        Aucune donnée d'historique disponible pour cette période.
      </div>
    );
  }

  // Calculate totals
  const totalSpendMinor = days.reduce((sum, d) => sum + (d.spendMinor || 0), 0);
  const totalRevenueMinor = days.reduce((sum, d) => sum + (d.revenueMinor || 0), 0);
  const totalClicks = days.reduce((sum, d) => sum + (d.clicks || 0), 0);
  const totalValidClicks = days.reduce((sum, d) => sum + (d.validClicks || 0), 0);
  const validRate = totalClicks > 0 ? ((totalValidClicks / totalClicks) * 100).toFixed(1) : '100';

  // SVG Chart Dimensions
  const svgWidth = 800;
  const svgHeight = 260;
  const paddingX = 40;
  const paddingY = 30;
  const chartWidth = svgWidth - paddingX * 2;
  const chartHeight = svgHeight - paddingY * 2;

  // Metric values
  const getVal = (d: TimeSeriesDay) => {
    if (activeMetric === 'spend') return d.spendMinor;
    if (activeMetric === 'revenue') return d.revenueMinor;
    return d.clicks;
  };

  const values = days.map(getVal);
  const maxVal = Math.max(...values, 10);
  const minVal = 0;

  // Build points
  const points = days.map((d, i) => {
    const x = paddingX + (i / (days.length - 1)) * chartWidth;
    const y = svgHeight - paddingY - ((getVal(d) - minVal) / (maxVal - minVal)) * chartHeight;
    return { x, y, day: d, value: getVal(d) };
  });

  // SVG Line path
  const linePath = points.reduce((path, pt, i) => `${path} ${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`, '');
  // SVG Area path
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${svgHeight - paddingY} L ${points[0].x} ${svgHeight - paddingY} Z`;

  const hoveredPoint = hoverIndex !== null ? points[hoverIndex] : null;

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-5 md:p-6 space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
              <TrendingUp className="w-5 h-5" />
            </span>
            <h3 className="text-base md:text-lg font-bold text-slate-900 tracking-tight">{title}</h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
        </div>

        {/* Metric Selector Buttons */}
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl self-start md:self-auto border border-slate-200/70 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setActiveMetric('clicks')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              activeMetric === 'clicks'
                ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Clics ({totalClicks})
          </button>
          <button
            type="button"
            onClick={() => setActiveMetric('spend')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              activeMetric === 'spend'
                ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Dépenses ({totalSpendMinor.toLocaleString('fr-FR')} {currency})
          </button>
          <button
            type="button"
            onClick={() => setActiveMetric('revenue')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              activeMetric === 'revenue'
                ? 'bg-white dark:bg-slate-950 text-purple-700 dark:text-purple-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Revenus ({totalRevenueMinor.toLocaleString('fr-FR')} {currency})
          </button>
        </div>
      </div>

      {/* KPI Metric Summary Badges */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-700">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">Total Clics</span>
          <div className="flex items-baseline gap-1.5 mt-1">
            <span className="text-xl font-bold text-slate-900">{totalClicks.toLocaleString('fr-FR')}</span>
            <span className="text-xs text-blue-600 dark:text-blue-400 font-medium">{validRate}% valides</span>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-700">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">Clics Certifiés</span>
          <div className="flex items-baseline gap-1.5 mt-1">
            <span className="text-xl font-bold text-emerald-700">{totalValidClicks.toLocaleString('fr-FR')}</span>
            <span className="text-xs text-emerald-600 dark:text-emerald-400">Anti-fraude</span>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-700">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">Budget Dépensé</span>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl font-bold text-slate-900">{totalSpendMinor.toLocaleString('fr-FR')}</span>
            <span className="text-xs text-slate-500 font-medium">{currency}</span>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-700">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">Revenu Généré</span>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl font-bold text-slate-900">{totalRevenueMinor.toLocaleString('fr-FR')}</span>
            <span className="text-xs text-slate-500 font-medium">{currency}</span>
          </div>
        </div>
      </div>

      {/* Interactive SVG Chart */}
      <div className="relative w-full overflow-hidden rounded-2xl bg-gradient-to-b from-slate-50/60 to-white dark:from-slate-900 dark:to-slate-950 p-2 border border-slate-100 dark:border-slate-800">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-auto max-h-[300px] select-none"
          onMouseLeave={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id="chartGradientBlue" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="chartGradientEmerald" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#059669" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#059669" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="chartGradientPurple" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#7c3aed" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((pct, idx) => {
            const y = paddingY + chartHeight * (1 - pct);
            const val = Math.round(minVal + (maxVal - minVal) * pct);
            return (
              <g key={idx}>
                <line
                  x1={paddingX}
                  y1={y}
                  x2={svgWidth - paddingX}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-700"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
                <text
                  x={paddingX - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  className="fill-slate-400 dark:fill-slate-300"
                  fontFamily="monospace"
                >
                  {val.toLocaleString('fr-FR')}
                </text>
              </g>
            );
          })}

          {/* Area Fill */}
          <path
            d={areaPath}
            fill={
              activeMetric === 'spend'
                ? 'url(#chartGradientEmerald)'
                : activeMetric === 'revenue'
                ? 'url(#chartGradientPurple)'
                : 'url(#chartGradientBlue)'
            }
          />

          {/* Stroke Line */}
          <path
            d={linePath}
            fill="none"
            stroke={
              activeMetric === 'spend'
                ? '#059669'
                : activeMetric === 'revenue'
                ? '#7c3aed'
                : '#2563eb'
            }
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Points & Interactive Zones */}
          {points.map((pt, idx) => (
            <g
              key={idx}
              onMouseEnter={() => setHoverIndex(idx)}
              className="cursor-pointer"
            >
              {/* Invisible larger hover hit area */}
              <rect
                x={pt.x - (chartWidth / days.length) / 2}
                y={paddingY}
                width={chartWidth / days.length}
                height={chartHeight}
                fill="transparent"
              />

              {/* Point circle */}
              {(hoverIndex === idx || (points.length <= 15 && idx % 2 === 0)) && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={hoverIndex === idx ? 6 : 3.5}
                  className="fill-white dark:fill-slate-950"
                  stroke={
                    activeMetric === 'spend'
                      ? '#059669'
                      : activeMetric === 'revenue'
                      ? '#7c3aed'
                      : '#2563eb'
                  }
                  strokeWidth={hoverIndex === idx ? 3 : 2}
                />
              )}
            </g>
          ))}

          {/* Hover guideline */}
          {hoveredPoint && (
            <line
              x1={hoveredPoint.x}
              y1={paddingY}
              x2={hoveredPoint.x}
              y2={svgHeight - paddingY}
              stroke="currentColor"
              className="text-slate-500 dark:text-slate-300"
              strokeDasharray="2 2"
              strokeWidth="1.5"
            />
          )}

          {/* X Axis Date labels (show every ~5 days) */}
          {days.map((d, idx) => {
            if (idx % 6 !== 0 && idx !== days.length - 1) return null;
            const x = paddingX + (idx / (days.length - 1)) * chartWidth;
            return (
              <text
                key={idx}
                x={x}
                y={svgHeight - 10}
                textAnchor="middle"
                fontSize="10"
                className="fill-slate-500 dark:fill-slate-300"
                fontWeight="500"
              >
                {d.label}
              </text>
            );
          })}
        </svg>

        {/* Hover Tooltip Overlay */}
        {hoveredPoint && (
          <div
            className="absolute z-10 pointer-events-none bg-slate-900 text-white rounded-2xl shadow-xl px-3 py-2 text-xs space-y-1 transform -translate-x-1/2 -translate-y-full border border-slate-700/80"
            style={{
              left: `${(hoveredPoint.x / svgWidth) * 100}%`,
              top: `${Math.max(20, (hoveredPoint.y / svgHeight) * 100 - 8)}%`,
            }}
          >
            <div className="font-semibold text-slate-300 border-b border-slate-800 pb-1 flex items-center justify-between gap-2">
              <span>{hoveredPoint.day.date}</span>
              <span className="text-[10px] text-emerald-400">J-{days.length - 1 - (hoverIndex || 0)}</span>
            </div>
            <div className="space-y-0.5 pt-0.5">
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Clics :</span>
                <span className="font-bold text-white">{hoveredPoint.day.clicks} ({hoveredPoint.day.validClicks} valides)</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Dépenses :</span>
                <span className="font-bold text-emerald-400">{hoveredPoint.day.spendMinor.toLocaleString('fr-FR')} {currency}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Revenu :</span>
                <span className="font-bold text-purple-300">{hoveredPoint.day.revenueMinor.toLocaleString('fr-FR')} {currency}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
