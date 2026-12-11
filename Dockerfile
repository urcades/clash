# What `flop bog deploy` builds and runs. The first stage builds the bog. The
# last is its image: only what is copied into it is there when the bog runs.
#   bog-build  Rust, a C and C++ compiler, make, pkg-config, OpenSSL's headers
#   bog-run    Debian 13 with certificates, time zones and OpenSSL's libraries
# What else the build needs is an apt-get line in the first stage; what the
# running bog needs, one in the last.
FROM public.ecr.aws/flowercomputer/bog-build:1 AS build
WORKDIR /src
COPY . .
# The image's server is built whole-program (fat LTO, one codegen unit), a few
# MB smaller and no slower; local release builds stay quick.
ENV CARGO_PROFILE_RELEASE_LTO=fat CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1
RUN cargo build --release && strip target/release/duel

# (deathmatch, slice 4) node runs the match's bots beside the server. Node 24
# runs them about twice as fast as Debian 13's node 20 (a recorded match
# replayed: 13.9 s of CPU against 29.0 s). Its official binary is 109 MB even
# stripped, and the image may be 200 MB, so the image carries it gzipped
# (40 MB) and the bog unpacks it to /tmp when it starts.
FROM node:24.24.0-trixie-slim AS node
RUN apt-get update && apt-get install -y --no-install-recommends binutils && strip -o /node /usr/local/bin/node && gzip -9 /node

FROM public.ecr.aws/flowercomputer/bog-run:1
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 && rm -rf /var/lib/apt/lists/*
COPY --from=node /node.gz /app/node.gz
COPY --from=build /src/target/release/duel /app/server
ENV CLASH_NODE=/tmp/node
CMD ["sh", "-c", "gunzip -c /app/node.gz > /tmp/node && chmod +x /tmp/node; exec /app/server"]
