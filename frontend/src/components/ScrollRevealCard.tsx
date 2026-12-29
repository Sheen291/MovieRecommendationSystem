import React, { useEffect, useRef, useState } from 'react';

interface ScrollRevealCardProps {
  children: React.ReactNode;
  index: number;
  className?: string;
  bidirectional?: boolean;
}

// Shared IntersectionObserver across cards to batch viewport callbacks.
type ObserverCallback = (isIntersecting: boolean) => void;
const observerCallbacks = new Map<Element, ObserverCallback>();

let sharedObserver: IntersectionObserver | null = null;

function getSharedCardObserver(): IntersectionObserver {
  if (!sharedObserver && typeof window !== 'undefined') {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const cb = observerCallbacks.get(entry.target);
          if (cb) {
            cb(entry.isIntersecting);
          }
        });
      },
      {
        threshold: 0.08,
        rootMargin: '0px 0px -30px 0px',
      }
    );
  }
  return sharedObserver!;
}

export const ScrollRevealCard: React.FC<ScrollRevealCardProps> = ({
  children,
  index,
  className = '',
  bidirectional = true,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const observer = getSharedCardObserver();
    observerCallbacks.set(el, (isIntersecting) => {
      if (isIntersecting) {
        setIsVisible(true);
      } else if (bidirectional) {
        setIsVisible(false);
      }
    });

    observer.observe(el);

    return () => {
      observerCallbacks.delete(el);
      observer.unobserve(el);
    };
  }, [bidirectional]);

  const getColOffsetMs = (idx: number) => {
    if (typeof window === 'undefined') return (idx % 5) * 55;
    const w = window.innerWidth;
    const cols = w >= 1024 ? 5 : w >= 768 ? 4 : w >= 640 ? 3 : 2;
    return (idx % cols) * 55;
  };

  const delayMs = isVisible ? getColOffsetMs(index) : 0;

  return (
    <div
      ref={ref}
      style={{
        transitionDelay: `${delayMs}ms`,
      }}
      className={`transition-all duration-600 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${
        isVisible
          ? 'opacity-100 translate-y-0 scale-100'
          : 'opacity-0 translate-y-8 scale-[0.96]'
      } ${className}`}
    >
      {children}
    </div>
  );
};

