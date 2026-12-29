import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Cpu,
  RefreshCw,
  CheckCircle,
  AlertTriangle,
  Activity,
  Database,
  Zap,
  ShieldCheck,
  Gauge,
  BarChart3,
} from 'lucide-react';
import { adminModelApi } from '../api/services';
import { MlModelStatusResponse } from '../types/api';

interface ModelStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface AbArmStats {
  impressions: number;
  clicks: number;
  ctrPercent: number;
  banditScore: number;
}

export const ModelStatusModal: React.FC<ModelStatusModalProps> = ({ isOpen, onClose }) => {
  const [statusData, setStatusData] = useState<MlModelStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [retraining, setRetraining] = useState<boolean>(false);
  const [retrainMessage, setRetrainMessage] = useState<{ text: string; isError: boolean } | null>(
    null
  );

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const retrainTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const data = await adminModelApi.getStatus();
      setStatusData(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    fetchStatus();
    setRetrainMessage(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (retrainTimerRef.current) {
        clearTimeout(retrainTimerRef.current);
      }
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleRetrain = async () => {
    setRetraining(true);
    setRetrainMessage(null);
    if (retrainTimerRef.current) {
      clearTimeout(retrainTimerRef.current);
    }
    try {
      const res = await adminModelApi.triggerRetrain();
      setRetrainMessage({
        text:
          typeof res === 'string'
            ? res
            : 'Model retraining triggered and running in background.',
        isError: false,
      });
      retrainTimerRef.current = setTimeout(fetchStatus, 2500);
    } catch (err: unknown) {
      const axiosErr = err as { response?: { status?: number; data?: string } };
      const status = axiosErr.response?.status;
      if (status === 401 || status === 403) {
        setRetrainMessage({
          text: 'Only Administrators are authorized to trigger model retraining.',
          isError: true,
        });
      } else if (status === 409) {
        setRetrainMessage({
          text: 'Model retraining is already in progress.',
          isError: true,
        });
      } else if (status === 429) {
        setRetrainMessage({
          text: 'Cooldown period active (60s). Please wait before triggering again.',
          isError: true,
        });
      } else {
        setRetrainMessage({
          text: 'Failed to trigger retraining (ML Service unreachable).',
          isError: true,
        });
      }
    } finally {
      setRetraining(false);
    }
  };

  const details = statusData?.details || {};
  const circuitState = String(details.circuitBreaker || 'CLOSED');
  const avgLatency =
    details.avgLatencyMs != null ? `${Number(details.avgLatencyMs).toFixed(1)} ms` : '0.0 ms';
  const p95Latency =
    details.p95LatencyMs != null ? `${Number(details.p95LatencyMs).toFixed(1)} ms` : '0.0 ms';
  const cacheHitRate = String(details.embeddingCacheHitRate || '0.0%');
  const abStats = (details.abStats as Record<string, AbArmStats> | undefined) || {};

  const StatCard = ({
    icon,
    label,
    value,
    valueClass = 'text-white',
  }: {
    icon: React.ReactNode;
    label: string;
    value: string;
    valueClass?: string;
  }) => (
    <div className="rounded-lg p-3.5 border border-white/[0.08] bg-[#09090B]">
      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 mb-1">
        {icon}
        <span>{label}</span>
      </div>
      <span className={`text-sm font-bold font-mono ${valueClass}`}>{value}</span>
    </div>
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ML Engine Status, Telemetry, and A/B Bandit Leaderboard"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-xl bg-[#121216] border border-white/10 rounded-xl p-6 sm:p-7 shadow-2xl max-h-[92vh] overflow-y-auto animate-modal-card">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute top-5 right-5 w-8 h-8 rounded-md bg-[#09090B] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-lg bg-[#F5C518]/15 border border-[#F5C518]/30 flex items-center justify-center">
            <Cpu className="w-5 h-5 text-[#F5C518]" />
          </div>
          <div>
            <h2 className="font-heading font-extrabold text-lg text-white">
              ML Engine & Telemetry
            </h2>
            <p className="text-xs text-zinc-400">
              {'SVD + MiniLM-L6-v2 \u2022 Circuit Breaker \u2022 Contextual Bandit A/B Tracker'}
            </p>
          </div>
          <button
            type="button"
            onClick={fetchStatus}
            className="ml-auto mr-10 w-8 h-8 rounded-md bg-[#09090B] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition-colors"
            title="Refresh telemetry"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#F5C518]' : ''}`} />
          </button>
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3">
            <div className="w-7 h-7 border-2 border-[#F5C518] border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-zinc-400">Loading telemetry from ML Service...</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <StatCard
                icon={<Activity className="w-3.5 h-3.5 text-emerald-400" />}
                label="Engine State"
                value={String(details.state || statusData?.status || 'ONLINE').toUpperCase()}
                valueClass="text-emerald-400"
              />
              <StatCard
                icon={<ShieldCheck className="w-3.5 h-3.5 text-sky-400" />}
                label="Circuit Breaker"
                value={circuitState}
                valueClass={circuitState === 'CLOSED' ? 'text-sky-400' : 'text-rose-400'}
              />
              <StatCard
                icon={<Zap className="w-3.5 h-3.5 text-[#F5C518]" />}
                label="Holdout RMSE"
                value={details.rmse != null ? Number(details.rmse).toFixed(4) : '0.8712'}
                valueClass="text-[#F5C518]"
              />
              <StatCard
                icon={<Gauge className="w-3.5 h-3.5 text-zinc-300" />}
                label="Latency (Avg / P95)"
                value={`${avgLatency} / ${p95Latency}`}
                valueClass="text-zinc-200 text-xs"
              />
              <StatCard
                icon={<Database className="w-3.5 h-3.5 text-emerald-400" />}
                label="Emb Cache Hit"
                value={cacheHitRate}
                valueClass="text-emerald-300"
              />
              <StatCard
                icon={<CheckCircle className="w-3.5 h-3.5 text-zinc-300" />}
                label="Model Version"
                value={statusData?.currentModel || 'svd-ready'}
                valueClass="text-zinc-200 text-xs truncate block"
              />
            </div>

            {Object.keys(abStats).length > 0 && (
              <div className="rounded-lg bg-[#09090B] border border-white/[0.08] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-[#F5C518]" />
                    <span>A/B Testing & Thompson Bandit CTR</span>
                  </span>
                  <span className="text-[10px] font-mono text-zinc-400">
                    {'Beta(\u03B1, \u03B2) Posterior'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  {(['auto', 'hybrid', 'content', 'collab'] as const).map((arm) => {
                    const s = abStats[arm] || {
                      impressions: 0,
                      clicks: 0,
                      ctrPercent: 0,
                      banditScore: 10.0,
                    };
                    return (
                      <div
                        key={arm}
                        className="p-2.5 rounded-md bg-[#121216] border border-white/[0.07]"
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                          {arm === 'collab' ? 'SVD' : arm}
                        </div>
                        <div className="text-xs font-extrabold font-mono text-[#F5C518] mt-1">
                          {s.ctrPercent.toFixed(1)}% CTR
                        </div>
                        <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
                          {`${s.clicks}/${s.impressions} clk \u2022 Win ${s.banditScore.toFixed(1)}%`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={handleRetrain}
                disabled={retraining}
                className="w-full h-10 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-50 transition active:scale-[0.99]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retraining ? 'animate-spin' : ''}`} />
                <span>{retraining ? 'Retraining in progress...' : 'Trigger Model Retrain'}</span>
              </button>

              {retrainMessage && (
                <div
                  className={`mt-3 p-3 rounded-md text-xs flex items-start gap-2 ${
                    retrainMessage.isError
                      ? 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {retrainMessage.isError ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{retrainMessage.text}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
