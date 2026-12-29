import React from 'react';
import { Sliders, RefreshCw, X } from 'lucide-react';

export type RecommendMethod = 'auto' | 'hybrid' | 'content' | 'collab';

export interface SandboxTagItem {
  id: number;
  title: string;
}

interface HybridLabBarProps {
  method: RecommendMethod;
  alphaOverride: number | null;
  effectiveAlpha: number;
  diversity?: number;
  ildScore?: number;
  whatIfLikes?: SandboxTagItem[];
  dislikedItems?: SandboxTagItem[];
  strategy: string;
  modelVersion: string;
  onChangeMethod: (m: RecommendMethod) => void;
  onChangeAlpha: (a: number | null) => void;
  onChangeDiversity?: (d: number) => void;
  onRemoveWhatIfLike?: (id: number) => void;
  onRemoveDislike?: (id: number) => void;
  onClearSandbox?: () => void;
  onRefresh: () => void;
}

export const HybridLabBar: React.FC<HybridLabBarProps> = ({
  method,
  alphaOverride,
  effectiveAlpha,
  diversity = 0,
  ildScore,
  whatIfLikes = [],
  dislikedItems = [],
  strategy,
  modelVersion,
  onChangeMethod,
  onChangeAlpha,
  onChangeDiversity,
  onRemoveWhatIfLike,
  onRemoveDislike,
  onClearSandbox,
  onRefresh,
}) => {
  const methods: { id: RecommendMethod; label: string; desc: string }[] = [
    { id: 'auto', label: 'Auto', desc: 'Dynamic \u03B1 = min(1, n/20)' },
    { id: 'hybrid', label: 'Hybrid', desc: 'Ensemble SVD + MiniLM + TF-IDF' },
    { id: 'content', label: 'Plot & Genre', desc: 'Pure Semantic MiniLM + TF-IDF (\u03B1=0)' },
    { id: 'collab', label: 'Collaborative', desc: 'Pure Matrix Factorization SVD (\u03B1=1)' },
  ];

  const handleSelectMethod = (m: RecommendMethod) => {
    onChangeAlpha(null);
    onChangeMethod(m);
  };

  const displayedAlpha = alphaOverride !== null ? alphaOverride : effectiveAlpha;

  return (
    <div className="mb-6 p-3 rounded-lg bg-[#121216] border border-white/[0.08] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1">
          <Sliders className="w-3.5 h-3.5 text-zinc-400 mx-1.5" />
          {methods.map((m) => {
            const isActive = method === m.id && alphaOverride === null;
            return (
              <button
                key={m.id}
                type="button"
                title={m.desc}
                onClick={() => handleSelectMethod(m.id)}
                className={`h-8 px-3 rounded-md text-xs font-semibold transition-all ${
                  isActive
                    ? 'bg-white text-zinc-950 font-bold shadow-sm'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-[#09090B] px-3 py-1.5 rounded-md border border-white/[0.07]">
            <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={alphaOverride !== null}
                onChange={(e) => {
                  if (e.target.checked) {
                    onChangeMethod('hybrid');
                    onChangeAlpha(0.5);
                  } else {
                    onChangeAlpha(null);
                  }
                }}
                className="rounded accent-[#F5C518]"
              />
              <span>
                Custom <span className="normal-case font-serif italic text-[#F5C518]">{'\u03B1'}</span>
              </span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              disabled={alphaOverride === null}
              value={displayedAlpha}
              onChange={(e) => onChangeAlpha(parseFloat(e.target.value))}
              className="w-20 accent-[#F5C518] disabled:opacity-40"
            />
            <span className="text-xs font-mono font-bold text-[#F5C518] w-8 text-right">
              {displayedAlpha.toFixed(2)}
            </span>
          </div>

          {onChangeDiversity && (
            <div
              className="flex items-center gap-2 bg-[#09090B] px-3 py-1.5 rounded-md border border-white/[0.07]"
              title="Drag right to break sequel filter bubbles and surface diverse genres & hidden gems (MMR re-ranking)"
            >
              <span className="text-xs text-zinc-300 select-none">Discovery</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={diversity}
                onChange={(e) => onChangeDiversity(parseFloat(e.target.value))}
                className="w-20 accent-[#F5C518]"
              />
              <span className="text-xs font-mono font-bold text-[#F5C518] w-9 text-right">
                {`${Math.round(diversity * 100)}%`}
              </span>
              {typeof ildScore === 'number' && ildScore > 0 && (
                <span
                  className="text-[11px] font-mono text-emerald-400 pl-1.5 border-l border-white/10"
                  title="Intra-List Diversity percentage across recommended films"
                >
                  ILD {ildScore.toFixed(0)}%
                </span>
              )}
            </div>
          )}

          <span className="hidden xl:inline-block text-[11px] text-zinc-500 font-mono">
            {`${strategy} \u2022 ${modelVersion}`}
          </span>

          <button
            type="button"
            onClick={onRefresh}
            title="Refresh recommendations"
            className="h-8 w-8 flex items-center justify-center rounded-md bg-[#09090B] hover:bg-white/[0.06] border border-white/10 text-zinc-300 hover:text-white transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 mr-1">
            What-If Sandbox:
          </span>
          {whatIfLikes.length === 0 && dislikedItems.length === 0 ? (
            <span className="text-[11px] text-zinc-400">
              Hover any film below and click <strong className="text-[#F5C518] font-mono">{'+5\u2605'}</strong> to boost similar films or <strong className="text-zinc-200 font-mono">Hide</strong> to penalize its vector.
            </span>
          ) : (
            <>
              {whatIfLikes.map((item) => (
                <button
                  key={`wi-${item.id}`}
                  type="button"
                  onClick={() => onRemoveWhatIfLike?.(item.id)}
                  className="inline-flex items-center gap-1.5 h-6 px-2 rounded bg-[#09090B] border border-[#F5C518]/50 text-[#F5C518] font-mono text-[11px] hover:bg-[#F5C518]/10 transition"
                >
                  <span>{`+5\u2605 ${item.title}`}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
              {dislikedItems.map((item) => (
                <button
                  key={`dis-${item.id}`}
                  type="button"
                  onClick={() => onRemoveDislike?.(item.id)}
                  className="inline-flex items-center gap-1.5 h-6 px-2 rounded bg-[#09090B] border border-rose-500/40 text-rose-300 font-mono text-[11px] hover:bg-rose-500/10 transition"
                >
                  <span>{`\u2212\u03B3 ${item.title}`}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
            </>
          )}
        </div>

        {(whatIfLikes.length > 0 || dislikedItems.length > 0 || diversity > 0) && onClearSandbox && (
          <button
            type="button"
            onClick={onClearSandbox}
            className="text-[11px] font-mono text-[#F5C518] hover:underline transition"
          >
            Reset Sandbox
          </button>
        )}
      </div>
    </div>
  );
};
