#!/usr/bin/env bash
# Deploys the current git HEAD to a Hugging Face Space (Docker SDK).
#   usage: scripts/deploy-hf.sh https://huggingface.co/spaces/<user>/<space>
# Git asks for your Hugging Face username and a *write* access token as the password.
set -euo pipefail

SPACE_URL="${1:?usage: scripts/deploy-hf.sh https://huggingface.co/spaces/<user>/<space>}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

git archive HEAD | tar -x -C "$TMP"
# Spaces reject binary files without LFS, and none are needed to build the app.
rm -rf "$TMP/docs/screenshots" "$TMP/samples" "$TMP/e2e"

# Spaces read their config from YAML front matter at the top of README.md.
{
  printf -- '---\ntitle: Folio\nemoji: "\xf0\x9f\x93\x9d"\ncolorFrom: indigo\ncolorTo: purple\nsdk: docker\napp_port: 3000\npinned: false\n---\n\n'
  cat "$TMP/README.md"
} > "$TMP/README.hf.md"
mv "$TMP/README.hf.md" "$TMP/README.md"

cd "$TMP"
git init -q -b main
git -c user.name="deploy" -c user.email="deploy@localhost" add -A
git -c user.name="deploy" -c user.email="deploy@localhost" commit -q -m "Deploy Folio"
git push --force "$SPACE_URL" main
echo "Pushed. Watch the build log on the Space's page."
