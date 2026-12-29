import React from 'react';
import { MessageSquare } from 'lucide-react';
import { MovieReviewDto } from '../../types/api';

interface CommunityReviewsListProps {
  reviews?: MovieReviewDto[];
}

export const CommunityReviewsList: React.FC<CommunityReviewsListProps> = React.memo(
  ({ reviews = [] }) => {
    return (
      <div>
        <h3 className="font-bold text-sm uppercase tracking-wider text-zinc-300 mb-3 flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#F5C518]" />
          <span>Community Reviews ({reviews.length})</span>
        </h3>
        {reviews.length === 0 ? (
          <p className="text-xs text-zinc-500 py-3">
            No written reviews yet. Rate this film above to leave the first review.
          </p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {reviews.map((rev) => {
              const shownName = rev.displayName || rev.username;
              return (
                <div
                  key={`${rev.userId}-${rev.ratedAt}`}
                  className="p-3 rounded-lg bg-[#09090B] border border-white/[0.07] flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {rev.avatarUrl ? (
                      <img
                        src={rev.avatarUrl}
                        alt={shownName}
                        className="w-7 h-7 rounded-md object-cover shrink-0 mt-0.5"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-md bg-[#18181E] border border-white/10 text-[#F5C518] font-black text-xs flex items-center justify-center shrink-0 uppercase mt-0.5">
                        {shownName.charAt(0)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{shownName}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#F5C518]/15 text-[#F5C518] font-mono font-bold text-[10px]">
                          {`\u2605 ${rev.score.toFixed(1)}`}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300 mt-1 break-words">{rev.comment}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);
