import React, { useState } from 'react';
import { Star } from 'lucide-react';

interface StarRatingProps {
  value: number | null;
  onChange?: (score: number) => void;
  size?: 'sm' | 'md' | 'lg';
  readOnly?: boolean;
}

export const StarRating: React.FC<StarRatingProps> = ({
  value,
  onChange,
  size = 'md',
  readOnly = false,
}) => {
  const [hovered, setHovered] = useState<number | null>(null);

  const sizeClass = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';
  const displayValue = hovered ?? value ?? 0;

  const handleClick = (starIndex: number, isHalf: boolean) => {
    if (readOnly || !onChange) return;
    const score = isHalf ? starIndex - 0.5 : starIndex;
    onChange(Math.max(0.5, score));
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>, starIndex: number) => {
    if (readOnly) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const isHalf = e.clientX - rect.left < rect.width / 2;
    setHovered(isHalf ? starIndex - 0.5 : starIndex);
  };

  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((starIndex) => {
        const filled = displayValue >= starIndex;
        const half = !filled && displayValue >= starIndex - 0.5;

        return (
          <button
            key={starIndex}
            type="button"
            disabled={readOnly}
            className={`relative ${readOnly ? 'cursor-default' : 'cursor-pointer hover:scale-110 transition-transform'}`}
            onMouseMove={(e) => handleMouseMove(e, starIndex)}
            onMouseLeave={() => setHovered(null)}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const isHalf = e.clientX - rect.left < rect.width / 2;
              handleClick(starIndex, isHalf);
            }}
          >
            <Star className={`${sizeClass} text-zinc-700 fill-zinc-700`} />
            {(filled || half) && (
              <span
                className="absolute inset-0 overflow-hidden"
                style={{ clipPath: half ? 'inset(0 50% 0 0)' : undefined }}
              >
                <Star className={`${sizeClass} text-[#F5C518] fill-[#F5C518]`} />
              </span>
            )}
          </button>
        );
      })}
      {value != null && (
        <span className="ml-1 text-xs font-bold text-[#F5C518] font-mono">
          {`${value.toFixed(1)}\u2605`}
        </span>
      )}
    </div>
  );
};
