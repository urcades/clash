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

FROM public.ecr.aws/flowercomputer/bog-run:1
# (deathmatch, slice 4) node runs the match's bots beside the server: Debian
# 13's, 20.x (the server adds --experimental-websocket below 22). The
# image may be 200 MB: the server is stripped, and node's docs, corepack, its
# type files and glibc's charset modules (node uses ICU) are dropped.
RUN apt-get update && apt-get install -y --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/* /usr/share/doc /usr/share/man /usr/share/locale /usr/share/nodejs/corepack /usr/share/nodejs/@types /usr/share/nodejs/undici-types /usr/lib/x86_64-linux-gnu/gconv
COPY --from=build /src/target/release/duel /app/server
CMD ["/app/server"]
