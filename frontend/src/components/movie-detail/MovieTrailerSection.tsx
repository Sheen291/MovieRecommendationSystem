import React from 'react';
import { Play } from 'lucide-react';

interface MovieTrailerSectionProps {
  title: string;
  trailerKey: string | null;
}

export const MovieTrailerSection: React.FC<MovieTrailerSectionProps> = React.memo(
  ({ title, trailerKey }) => {
    const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      `${title} official trailer`
    )}`;

    return (
      <div>
        <h3 className="font-bold text-sm uppercase tracking-wider text-zinc-300 mb-2.5">
          Official Trailer
        </h3>
        {trailerKey ? (
          <div className="aspect-video w-full rounded-lg overflow-hidden bg-black ring-1 ring-white/10">
            <iframe
              className="w-full h-full"
              src={`https://www.youtube-nocookie.com/embed/${trailerKey}?rel=0&modestbranding=1`}
              title={`${title} Official Trailer`}
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        ) : (
          <a
            href={youtubeSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-[#18181E] hover:bg-zinc-800 border border-white/15 text-zinc-100 text-xs font-semibold transition"
          >
            <Play className="w-3.5 h-3.5 fill-zinc-100" />
            <span>Search Trailer on YouTube</span>
          </a>
        )}
      </div>
    );
  }
);
