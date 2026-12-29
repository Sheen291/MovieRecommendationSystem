import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showIcon?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showWordmark = true,
  showIcon = true,
}) => {
  const iconDimensions =
    size === 'lg' ? 'w-11 h-11' : size === 'sm' ? 'w-7 h-7' : 'w-9 h-9';
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-sm' : 'text-lg';

  return (
    <div className="inline-flex items-center gap-2.5 select-none group">
      {showIcon && (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          className={`${iconDimensions} shrink-0 rounded-lg bg-[#121216] border border-white/15 p-1 transition-transform duration-300 group-hover:border-[#F5C518]/60 group-hover:scale-[1.03]`}
        >
          <path
            d="M8 15V49L21 34L8 15Z"
            stroke="#FAFAFA"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <circle cx="20.5" cy="47" r="2.5" fill="#F5C518" />
          <path
            d="M23 32L35.5 19V27.5L30.5 32L35.5 36.5V45L23 32Z"
            stroke="#D4D4D8"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <path
            d="M39.5 14C39.5 12.3 41.4 11.3 42.8 12.2L58.2 29.2C59.4 30.5 59.4 33.5 58.2 34.8L42.8 51.8C41.4 52.7 39.5 51.7 39.5 50V14Z"
            stroke="#F5C518"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <circle cx="46.5" cy="32" r="4.2" stroke="#FAFAFA" strokeWidth="2.6" />
          <path
            d="M49.5 35L53.8 39.3"
            stroke="#F5C518"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </svg>
      )}

      {showWordmark && (
        <div className="flex items-center gap-1.5 tracking-tight">
          <span className={`font-heading font-extrabold text-white ${textSize}`}>
            MOVIE
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[#F5C518] text-[#09090B] text-[10px] font-black tracking-wider uppercase">
            REC
          </span>
        </div>
      )}
    </div>
  );
};

export default BrandLogo;

