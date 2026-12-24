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

# The image may be 200 MB. It carried node (40 MB gzipped) for the matches'
# bots until they moved into the server (#95): `CLASH_BOTS=node` now needs a
# node of its own, and works on a developer's machine only.
FROM public.ecr.aws/flowercomputer/bog-run:1
COPY --from=build /src/target/release/duel /app/server
CMD ["/app/server"]
