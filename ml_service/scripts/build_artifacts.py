"""Build TF-IDF, MiniLM embedding, and SVD artifacts from MySQL."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from ml_service.config import settings
from ml_service.database import load_movies_df, load_ratings_df
from ml_service.services.collab_service import train
from ml_service.services.content_service import (
    EmbeddingContentIndex,
    SentenceEncoder,
    TfidfContentIndex,
    compose_text,
)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build ML artifacts from MySQL")
    parser.add_argument("--skip-svd", action="store_true", help="Skip SVD training")
    parser.add_argument("--skip-emb", action="store_true", help="Skip SentenceTransformer embedding encoding")
    args = parser.parse_args()

    out_dir = Path(settings.artifacts_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    print("1. Loading movies from MySQL...")
    movies_df = load_movies_df()
    movie_ids = movies_df["id"].astype(int).tolist()
    texts = [
        compose_text(g, o, t)
        for g, o, t in zip(movies_df["genres"], movies_df["overview"], movies_df["title"])
    ]
    print(f"   Loaded {len(movie_ids)} movies.")

    print("2. Building TF-IDF index...")
    tfidf_idx = TfidfContentIndex.build(movie_ids, texts)
    tfidf_idx.save(out_dir / "tfidf.joblib")
    print(f"   Saved TF-IDF matrix {tfidf_idx.matrix.shape} -> {out_dir / 'tfidf.joblib'}")

    if not args.skip_emb:
        print(f"3. Encoding Semantic Embeddings with {settings.embedding_model_name}...")
        encoder = SentenceEncoder(settings.embedding_model_name, batch_size=64)
        emb_idx = EmbeddingContentIndex.build(movie_ids, texts, encoder)
        emb_idx.save(out_dir)
        print(f"   Saved Embeddings {emb_idx.matrix.shape} -> {out_dir / 'embeddings.npy'}")

    if not args.skip_svd:
        print("4. Loading ratings from MySQL & training SVD model...")
        ratings_df = load_ratings_df()
        ratings_df["rating"] = ratings_df["rating"].astype(float)
        rng = np.random.default_rng(42)
        perm = rng.permutation(len(ratings_df))
        split = max(1, len(ratings_df) // 10)
        holdout_df = ratings_df.iloc[perm[:split]].copy()
        train_df = ratings_df.iloc[perm[split:]].copy()

        version = "svd-" + datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        svd_model = train(train_df, version=version, backend="auto")
        holdout_rmse = svd_model.rmse(holdout_df)

        full_model = train(ratings_df, version=version, backend="auto")
        saved_path = full_model.save(out_dir / f"{version}.npz")
        print(f"   Saved SVD model {version} -> {saved_path} | Holdout 10% RMSE = {holdout_rmse:.4f}")


if __name__ == "__main__":
    main()
