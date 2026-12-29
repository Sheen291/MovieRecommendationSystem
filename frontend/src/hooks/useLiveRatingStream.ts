import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MovieCardDto, MovieDetailDto, RecommendationResponseDto } from '../types/api';

export interface LiveRatingEvent {
  movieId: number;
  webRatingAvg: number;
  webRatingCount: number;
  updatedAt?: string;
}

export function useLiveRatingStream() {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }

    const es = new EventSource('/api/movies/events/ratings');

    es.addEventListener('connected', () => {
      setConnected(true);
    });

    es.addEventListener('rating-updated', (e: MessageEvent) => {
      try {
        const payload: LiveRatingEvent = JSON.parse(e.data);
        if (!payload || !payload.movieId) return;

        queryClient.setQueriesData<MovieCardDto[]>({ queryKey: ['catalog'] }, (old) =>
          old
            ? old.map((m) =>
                m.id === payload.movieId
                  ? {
                      ...m,
                      webRatingAvg: payload.webRatingAvg,
                      webRatingCount: payload.webRatingCount,
                    }
                  : m
              )
            : old
        );

        queryClient.setQueriesData<RecommendationResponseDto | null>(
          { queryKey: ['recommendations'] },
          (old) =>
            old
              ? {
                  ...old,
                  items: old.items.map((it) =>
                    it.movie.id === payload.movieId
                      ? {
                          ...it,
                          movie: {
                            ...it.movie,
                            webRatingAvg: payload.webRatingAvg,
                            webRatingCount: payload.webRatingCount,
                          },
                        }
                      : it
                  ),
                }
              : old
        );

        queryClient.setQueryData<MovieDetailDto>(['movieDetail', payload.movieId], (old) =>
          old
            ? {
                ...old,
                webRatingAvg: payload.webRatingAvg,
                webRatingCount: payload.webRatingCount,
              }
            : old
        );
      } catch {
        // Ignore malformed event payloads
      }
    });

    es.onerror = () => {
      setConnected(false);
    };

    return () => {
      es.close();
    };
  }, [queryClient]);

  return { connected };
}

