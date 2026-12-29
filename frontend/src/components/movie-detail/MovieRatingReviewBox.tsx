import React, { useState, useEffect } from 'react';
import { Trash2, Send, Loader2 } from 'lucide-react';
import { StarRating } from '../StarRating';
import { recommendApi } from '../../api/services';
import { PredictRatingDto } from '../../types/api';

interface MovieRatingReviewBoxProps {
  movieId: number;
  initialScore: number | null;
  initialComment: string;
  submitting: boolean;
  savedMsg: string | null;
  errorMsg: string | null;
  onSaveReview: (score: number, comment?: string) => void;
  onDeleteRating: () => void;
}

export const MovieRatingReviewBox: React.FC<MovieRatingReviewBoxProps> = ({
  movieId,
  initialScore,
  initialComment,
  submitting,
  savedMsg,
  errorMsg,
  onSaveReview,
  onDeleteRating,
}) => {
  const [commentDraft, setCommentDraft] = useState(initialComment);
  const [prediction, setPrediction] = useState<PredictRatingDto | null>(null);

  useEffect(() => {
    setCommentDraft(initialComment);
  }, [movieId, initialComment]);

  useEffect(() => {
    if (initialScore === null) {
      setCommentDraft('');
    }
  }, [initialScore]);

  useEffect(() => {
    const controller = new AbortController();
    setPrediction(null);
    recommendApi
      .predictRating(movieId, controller.signal)
      .then((res) => setPrediction(res))
      .catch(() => undefined);
    return () => controller.abort();
  }, [movieId]);

  const absError =
    prediction && initialScore != null
      ? Math.abs(initialScore - prediction.predictedScore)
      : null;
  const onlineAccuracy =
    absError !== null
      ? Math.max(60, Math.min(99, Math.round((1 - absError / 4.0) * 100)))
      : prediction?.confidence ?? null;

  const handleApplyPredictedScore = () => {
    if (!prediction || submitting) return;
    const snappedHalfStar = Math.max(0.5, Math.min(5.0, Math.round(prediction.predictedScore * 2) / 2));
    onSaveReview(snappedHalfStar, commentDraft);
  };

  return (
    <div className="rounded-lg p-4 bg-[#09090B] border border-white/[0.08] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold text-zinc-300">Your Rating:</span>
          <StarRating
            value={initialScore}
            onChange={(newScore) => onSaveReview(newScore, commentDraft)}
            size="lg"
          />
          {submitting && <Loader2 className="w-4 h-4 text-[#F5C518] animate-spin" />}
          {savedMsg && <span className="text-xs font-bold text-emerald-400">{savedMsg}</span>}
          {errorMsg && <span className="text-xs font-bold text-rose-400">{errorMsg}</span>}
        </div>

        <div className="flex items-center gap-2.5">
          {prediction && (
            <button
              type="button"
              onClick={handleApplyPredictedScore}
              disabled={submitting}
              className="px-2.5 py-1 rounded bg-[#121216] hover:bg-zinc-800 border border-white/[0.08] hover:border-[#F5C518]/40 font-mono text-[11px] text-zinc-300 transition-colors cursor-pointer"
              title="Click to rate this film with the AI-predicted score"
            >
              <span>AI Estimate: </span>
              <span className="text-[#F5C518] font-bold">
                {`\u2605 ${prediction.predictedScore.toFixed(1)}`}
              </span>
              {absError !== null ? (
                <span className="text-emerald-400 ml-1.5">
                  {`\u2022 \u0394 ${absError.toFixed(1)} (${onlineAccuracy}% match)`}
                </span>
              ) : (
                <span className="text-zinc-400 ml-1.5">
                  {`(${prediction.confidence}% conf \u2022 Click to apply)`}
                </span>
              )}
            </button>
          )}

          {initialScore != null && (
            <button
              type="button"
              onClick={onDeleteRating}
              disabled={submitting}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 text-xs font-semibold disabled:opacity-50 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={commentDraft}
          onChange={(e) => setCommentDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && initialScore && !submitting) {
              e.preventDefault();
              onSaveReview(initialScore, commentDraft);
            }
          }}
          placeholder="Add a short note or review for this film..."
          className="input-field flex-1 text-xs"
        />
        <button
          type="button"
          disabled={submitting || !initialScore}
          onClick={() => initialScore && onSaveReview(initialScore, commentDraft)}
          className="h-9 px-4 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 transition active:scale-95 shrink-0"
        >
          {submitting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          <span>Post</span>
        </button>
      </div>
    </div>
  );
};
