{
  mkShell,
  # Node
  nodejs-slim,
  pnpm,
  taplo,
  # Testing/Linting
  typos,
  google-lighthouse,
  ...
}:
mkShell {
  name = "blog-dev";
  packages = [
    # Website
    nodejs-slim
    pnpm

    # TOML formatting
    taplo

    # To run 'typos' on my content every once in a while
    typos

    # Analytics
    google-lighthouse
  ];
}
