export interface GenreDto {
  id: number;
  name: string;
}

export interface MovieCardDto {
  id: number;
  title: string;
  releaseYear: number | null;
  tmdbId: number | null;
  posterPath: string | null;
  posterUrl: string | null;
  trailerKey?: string | null;
  overview?: string | null;
  voteAverage: number | null;
  webRatingAvg?: number | null;
  webRatingCount?: number | null;
  matchScore?: number | null;
  genres: string[];
}

export interface MovieReviewDto {
  userId: number;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  score: number;
  comment: string;
  ratedAt: string;
}

export interface MovieDetailDto {
  id: number;
  title: string;
  releaseYear: number | null;
  tmdbId: number | null;
  imdbId: string | null;
  overview: string | null;
  posterPath: string | null;
  posterUrl: string | null;
  trailerKey: string | null;
  voteAverage: number | null;
  webRatingAvg?: number | null;
  webRatingCount?: number | null;
  genres: string[];
  userScore: number | null;
  userComment?: string | null;
  reviews?: MovieReviewDto[];
}

export interface CatalogFilterParams {
  limit?: number;
  genreId?: number | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  minImdb?: number | null;
  minWeb?: number | null;
  hasTrailer?: boolean;
  sortBy?: 'popular' | 'newest' | 'imdb' | 'web';
}

export interface BecauseOfMovieDto {
  id: number;
  title: string;
}

export interface RecommendationItemDto {
  movie: MovieCardDto;
  score: number;
  becauseOf: BecauseOfMovieDto[];
}

export interface RecommendationResponseDto {
  strategy: 'hybrid' | 'content' | 'collab' | 'popular-fallback' | string;
  alpha: number;
  modelVersion: string;
  items: RecommendationItemDto[];
  ildScore?: number;
  noveltyScore?: number;
}

export interface PredictRatingDto {
  movieId: number;
  predictedScore: number;
  confidence: number;
  svdScore?: number | null;
  contentScore?: number | null;
}

export interface AuthResponse {
  token: string | null;
  tokenType?: string;
  userId?: number;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  ratingCount?: number;
  likedGenres?: string[];
  needsOnboarding?: boolean;
  pendingVerification?: boolean;
  pendingEmail?: string | null;
  message?: string;
  devVerifyUrl?: string | null;
  devOtpCode?: string | null;
}

export interface UserProfileResponse {
  id: number;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  email: string;
  movielensUserId: number | null;
  ratingCount: number;
  likedGenres: string[];
  computedAlpha: number;
  needsOnboarding: boolean;
}

export interface RatingRequest {
  movieId: number;
  score: number;
  comment?: string | null;
}

export interface RatingResponse {
  movieId: number;
  score: number;
  comment?: string | null;
  ratedAt: string;
}

export interface UserRatedMovieDto {
  movie: MovieCardDto;
  score: number;
  ratedAt: string;
}

export interface MlModelStatusResponse {
  state?: string;
  modelVersion?: string;
  trainedAt?: string;
  rmse?: number;
  lastError?: string | null;
  status: string;
  currentModel: string;
  details: {
    state?: string;
    rmse?: number;
    trainedAt?: string;
    lastError?: string;
    circuitBreaker?: string;
    fallbackCount?: number;
    totalRequests?: number;
    avgLatencyMs?: number;
    p95LatencyMs?: number;
    embeddingCacheHitRate?: string;
    strategyCounts?: Record<string, number>;
    abStats?: Record<string, unknown>;
  };
}

export interface UpdateGenresRequest {
  likedGenres: string[];
  displayName?: string | null;
  avatarUrl?: string | null;
}

export interface ChatHistoryTurnPayload {
  sender: 'user' | 'bot';
  text: string;
  translatedQuery?: string | null;
  matchedGenres?: string[];
  movieTitles?: string[];
}

export interface ConciergeChatRequestDto {
  message: string;
  history?: ChatHistoryTurnPayload[];
  resetMemory?: boolean;
}

export interface ConciergeChatResponseDto {
  reply: string;
  badge?: string;
  translatedQuery?: string;
  matchedGenres?: string[];
  movies: MovieCardDto[];
}
