# Books

Contracts, endpoints, cache rules and limits: [docs/BOOKS.md](../../../../docs/BOOKS.md).

The context is independent of the movie/TV contracts. `catalog` manages imported
works and editions, `provider-cache` coordinates the permanent cache and external load,
`library` only manages personal reading data, `contributions` reviewable local
additions and `reviews` a person's own reviews. Controllers use the existing OIDC/CSRF
session and the existing roles and publication blocks.
