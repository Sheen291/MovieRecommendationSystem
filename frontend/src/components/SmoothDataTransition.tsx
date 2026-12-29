import React, { useState, useEffect } from 'react';

interface SmoothDataTransitionProps {
  isLoading: boolean;
  loadingLabel?: string;
  minHeight?: string;
  children: React.ReactNode;
}

export const SmoothDataTransition: React.FC<SmoothDataTransitionProps> = ({
  isLoading,
  loadingLabel = 'Đang đồng bộ dữ liệu từ AI Engine...',
  minHeight = 'min-h-[240px]',
  children,
}) => {
  const [shouldRenderContent, setShouldRenderContent] = useState(!isLoading);
  const [isEntered, setIsEntered] = useState(!isLoading);

  useEffect(() => {
    if (isLoading) {
      setIsEntered(false);
      const t = setTimeout(() => setShouldRenderContent(false), 250);
      return () => clearTimeout(t);
    } else {
      setShouldRenderContent(true);
      const enterTimer = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsEntered(true);
        });
      });
      return () => cancelAnimationFrame(enterTimer);
    }
  }, [isLoading]);

  if (isLoading || !shouldRenderContent) {
    return (
      <div
        className={`w-full ${minHeight} flex flex-col items-center justify-center gap-3.5 py-12 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isLoading ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="relative w-11 h-11 flex items-center justify-center">
          <div className="absolute inset-0 rounded-full border-2 border-slate-800" />
          <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-rose-500 border-r-amber-400 animate-spin [animation-duration:1.15s]" />
          <div className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
        </div>
        <p className="text-xs font-medium text-slate-400 tracking-wide animate-pulse">
          {loadingLabel}
        </p>
      </div>
    );
  }

  return (
    <div
      className={`transition-all duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isEntered
          ? 'opacity-100 translate-y-0 scale-100 blur-0'
          : 'opacity-0 translate-y-5 scale-[0.985] blur-[2px]'
      }`}
    >
      {children}
    </div>
  );
};

export default SmoothDataTransition;

