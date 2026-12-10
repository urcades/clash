# What `flop bog deploy` builds and runs. The first stage builds the bog. The
# last is its image: only what is copied into it is there when the bog runs.
#   bog-build  Rust, a C and C++ compiler, make, pkg-config, OpenSSL's headers
#   bog-run    Debian 13 with certificates, time zones and OpenSSL's libraries
# What else the build needs is an apt-get line in the first stage; what the
# running bog needs, one in the last.
FROM public.ecr.aws/flowercomputer/bog-build:1 AS build
WORKDIR /src
COPY . .
RUN cargo build --release

FROM public.ecr.aws/flowercomputer/bog-run:1
# (deathmatch, slice 4) node runs the match's bots beside the server: Debian
# 13's, 20.x (the server adds --experimental-websocket below 22)
RUN apt-get update && apt-get install -y --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/target/release/duel /app/server
CMD ["/app/server"]
