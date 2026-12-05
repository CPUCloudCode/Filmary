FROM caddy:2.11.9-builder@sha256:cda07fe9d82728c7ac44d844306d435e98131423dc7b114f05a8a8ecfff94707 AS builder
ENV GOMAXPROCS=2 GOFLAGS=-p=2
# CVE-2026-78661: retain the Caddy release, replace its affected HTML parser.
RUN xcaddy build v2.11.9 --output /usr/bin/caddy --replace golang.org/x/net=golang.org/x/net@v0.62.0
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
