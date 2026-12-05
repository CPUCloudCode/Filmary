-- Authors can be favourites like people, studios and networks (externalId = BookAuthor id).
ALTER TYPE "FavoriteKind" ADD VALUE IF NOT EXISTS 'AUTHOR';
