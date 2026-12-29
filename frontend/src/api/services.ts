import { axiosClient } from './axiosClient';
import {
  AuthResponse,
  UserProfileResponse,
  GenreDto,
  MovieCardDto,
  MovieDetailDto,
  CatalogFilterParams,
  RecommendationResponseDto,
  PredictRatingDto,
  RatingRequest,
  RatingResponse,
  UserRatedMovieDto,
  MlModelStatusResponse,
  UpdateGenresRequest,
  ConciergeChatResponseDto,
} from '../types/api';

export const authApi = {
  login: async (usernameOrEmail: string, password: string): Promise<AuthResponse> => {
    const res = await axiosClient.post<AuthResponse>('/auth/login', { usernameOrEmail, password });
    return res.data;
  },
  register: async (
    username: string,
    email: string,
    password: string,
    verificationCode?: string
  ): Promise<AuthResponse> => {
    const res = await axiosClient.post<AuthResponse>('/auth/register', {
      username,
      email,
      password,
      verificationCode,
    });
    return res.data;
  },
  googleLogin: async (credential: string): Promise<AuthResponse> => {
    const res = await axiosClient.post<AuthResponse>('/auth/google', { credential });
    return res.data;
  },
  sendCode: async (email: string, username?: string): Promise<AuthResponse> => {
    const res = await axiosClient.post<AuthResponse>('/auth/send-code', { email, username });
    return res.data;
  },
  verifyCode: async (email: string, code: string): Promise<AuthResponse> => {
    const res = await axiosClient.post<AuthResponse>('/auth/verify-code', { email, code });
    return res.data;
  },
  verifyEmail: async (token: string): Promise<AuthResponse> => {
    const res = await axiosClient.get<AuthResponse>('/auth/verify-email', { params: { token } });
    return res.data;
  },
};

export const userApi = {
  getMe: async (signal?: AbortSignal): Promise<UserProfileResponse> => {
    const res = await axiosClient.get<UserProfileResponse>('/users/me', { signal });
    return res.data;
  },
  updateGenres: async (
    likedGenres: string[],
    displayName?: string | null,
    avatarUrl?: string | null
  ): Promise<UserProfileResponse> => {
    const payload: UpdateGenresRequest = { likedGenres, displayName, avatarUrl };
    const res = await axiosClient.put<UserProfileResponse>('/users/me/genres', payload);
    return res.data;
  },
};

export const movieApi = {
  getGenres: async (signal?: AbortSignal): Promise<GenreDto[]> => {
    const res = await axiosClient.get<GenreDto[]>('/genres', { signal });
    return res.data;
  },
  getPopular: async (
    limit = 60,
    genreId?: number | null,
    signal?: AbortSignal
  ): Promise<MovieCardDto[]> => {
    const params: Record<string, unknown> = { limit };
    if (genreId !== null && genreId !== undefined && genreId > 0) {
      params.genreId = genreId;
    }
    const res = await axiosClient.get<MovieCardDto[]>('/movies/popular', { params, signal });
    return res.data;
  },
  getCatalog: async (
    filters: CatalogFilterParams,
    signal?: AbortSignal
  ): Promise<MovieCardDto[]> => {
    const params: Record<string, unknown> = {
      limit: filters.limit ?? 200,
    };
    if (filters.genreId != null && filters.genreId > 0) params.genreId = filters.genreId;
    if (filters.yearFrom != null) params.yearFrom = filters.yearFrom;
    if (filters.yearTo != null) params.yearTo = filters.yearTo;
    if (filters.minImdb != null) params.minImdb = filters.minImdb;
    if (filters.minWeb != null) params.minWeb = filters.minWeb;
    if (filters.hasTrailer) params.hasTrailer = true;
    if (filters.sortBy && filters.sortBy !== 'popular') params.sortBy = filters.sortBy;

    try {
      const res = await axiosClient.get<MovieCardDto[]>('/movies/popular', { params, signal });
      return res.data;
    } catch (err: unknown) {
      if (signal?.aborted) {
        throw err;
      }
      const fallbackParams: Record<string, unknown> = { limit: filters.limit ?? 200 };
      if (filters.genreId != null && filters.genreId > 0) {
        fallbackParams.genreId = filters.genreId;
      }
      const fallbackRes = await axiosClient.get<MovieCardDto[]>('/movies/popular', {
        params: fallbackParams,
        signal,
      });
      return fallbackRes.data;
    }
  },
  getMovieDetail: async (id: number, signal?: AbortSignal): Promise<MovieDetailDto> => {
    const res = await axiosClient.get<MovieDetailDto>(`/movies/${id}`, { signal });
    return res.data;
  },
  getSimilar: async (
    id: number,
    method = 'both',
    limit = 12,
    signal?: AbortSignal,
    modifier?: string | null
  ): Promise<MovieCardDto[]> => {
    const params: Record<string, unknown> = { method, limit };
    if (modifier && modifier.trim()) {
      params.modifier = modifier.trim();
    }
    const res = await axiosClient.get<MovieCardDto[]>(`/movies/${id}/similar`, {
      params,
      signal,
    });
    return res.data;
  },
  searchMovies: async (
    query: string,
    limit = 25,
    signal?: AbortSignal
  ): Promise<MovieCardDto[]> => {
    const res = await axiosClient.get<MovieCardDto[]>('/movies/search', {
      params: { query, limit },
      signal,
    });
    return res.data;
  },
  askConcierge: async (
    message: string,
    history?: {
      sender: 'user' | 'bot';
      text: string;
      translatedQuery?: string | null;
      matchedGenres?: string[];
      movieTitles?: string[];
    }[],
    resetMemory?: boolean,
    signal?: AbortSignal
  ): Promise<ConciergeChatResponseDto> => {
    const res = await axiosClient.post<ConciergeChatResponseDto>(
      '/movies/concierge/chat',
      { message, history, resetMemory },
      { signal }
    );
    return res.data;
  },
};

export const ratingApi = {
  rateMovie: async (
    movieId: number,
    score: number,
    comment?: string | null
  ): Promise<RatingResponse> => {
    const payload: RatingRequest = { movieId, score, comment };
    const res = await axiosClient.post<RatingResponse>('/ratings', payload);
    return res.data;
  },
  deleteRating: async (movieId: number): Promise<void> => {
    await axiosClient.delete(`/ratings/${movieId}`);
  },
  getMyRatings: async (signal?: AbortSignal): Promise<{ movieId: number; score: number }[]> => {
    const res = await axiosClient.get<{ movieId: number; score: number }[]>('/ratings/me', {
      signal,
    });
    return res.data;
  },
  getMyRatedMovies: async (signal?: AbortSignal): Promise<UserRatedMovieDto[]> => {
    const res = await axiosClient.get<UserRatedMovieDto[]>('/ratings/me/details', { signal });
    return res.data;
  },
};

export const recommendApi = {
  getForYou: async (
    limit = 75,
    method = 'auto',
    alpha?: number | null,
    signal?: AbortSignal,
    options?: {
      diversity?: number;
      dislikedIds?: number[];
      whatIfIds?: number[];
    }
  ): Promise<RecommendationResponseDto> => {
    const params: Record<string, unknown> = { limit, method };
    if (alpha !== null && alpha !== undefined) {
      params.alpha = alpha;
    }
    if (options?.diversity !== undefined && options.diversity > 0) {
      params.diversity = options.diversity;
    }
    if (options?.dislikedIds && options.dislikedIds.length > 0) {
      params.dislikedIds = options.dislikedIds.join(',');
    }
    if (options?.whatIfIds && options.whatIfIds.length > 0) {
      params.whatIfIds = options.whatIfIds.join(',');
    }
    const res = await axiosClient.get<RecommendationResponseDto>('/recommendations/for-you', {
      params,
      signal,
    });
    return res.data;
  },
  predictRating: async (movieId: number, signal?: AbortSignal): Promise<PredictRatingDto> => {
    const res = await axiosClient.get<PredictRatingDto>(`/recommendations/predict/${movieId}`, {
      signal,
    });
    return res.data;
  },
  recordFeedback: async (
    movieId: number,
    strategy: string,
    eventType: 'click' | 'rating' = 'click'
  ): Promise<void> => {
    try {
      await axiosClient.post('/recommendations/feedback', {
        movieId,
        strategy,
        eventType,
      });
    } catch {
      // Non-blocking telemetry call
    }
  },
  semanticSearch: async (
    query: string,
    limit = 25,
    signal?: AbortSignal
  ): Promise<MovieCardDto[]> => {
    const res = await axiosClient.post<MovieCardDto[]>(
      '/search/semantic',
      { query, limit },
      { signal }
    );
    return res.data;
  },
};

export const adminModelApi = {
  getStatus: async (): Promise<MlModelStatusResponse> => {
    const res = await axiosClient.get<MlModelStatusResponse>('/admin/model/status');
    return res.data;
  },
  triggerRetrain: async (): Promise<string> => {
    const res = await axiosClient.post<string>('/admin/model/retrain');
    return res.data;
  },
};
