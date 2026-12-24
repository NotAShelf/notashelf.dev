{
  inputs.nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.zst";
  outputs = {
    nixpkgs,
    self,
    ...
  }: let
    inherit (nixpkgs) legacyPackages lib;

    systems = ["x86_64-linux" "aarch64-linux" "aarch64-darwin"];
    forEachSystem = lib.genAttrs systems;
    pkgsForEach = legacyPackages;

    # Shared by the devshell, site and CI. Keep in sync with `packageManager` in package.json.
    pnpmFor = pkgs: pkgs.pnpm_12;

    buildDate = builtins.concatStringsSep "-" (builtins.match "(.{4})(.{2})(.{2}).*" self.lastModifiedDate);
    rev = self.rev or self.dirtyRev;
  in {
    formatter = forEachSystem (system: nixpkgs.legacyPackages.${system}.alejandra);

    devShells = forEachSystem (system: let
      pkgs = pkgsForEach.${system};
    in {
      default = pkgs.callPackage ./nix/shell.nix {pnpm = pnpmFor pkgs;};
    });

    packages = forEachSystem (system: let
      pkgs = pkgsForEach."${system}";
      pnpm = pnpmFor pkgs;
    in {
      default = self.packages.${system}.site;
      site = pkgs.callPackage ./nix/site.nix {inherit buildDate rev pnpm;};
      ci = pkgs.callPackage ./nix/ci.nix {inherit pnpm;};
    });

    # Make sure that the packages and devshells are valid.
    checks = self.packages // self.devShells;
  };
}
