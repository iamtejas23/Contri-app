#!/usr/bin/env bash
# Publishes the APK that this GitHub Actions run built, then downloads it like a user
# would and compares it.
#
#   TAG=vX.Y.Z       an official release, from android-release.yml
#   TAG=ci-X.Y.Z-N   a pre-release of run N on main, from android-apk.yml
#
#   TAG=... EXPECTED_SHA256=<from the build job> bash scripts/publish-release.sh <folder>
set -Eeuo pipefail
trap 'echo "STOPPED at line $LINENO." >&2' ERR
die() { echo "STOPPED: $*" >&2; exit 1; }
step() { printf '\n==> %s\n' "$*"; }

[[ "${GITHUB_ACTIONS:-}" == true ]] || die "Official releases are built and published by GitHub Actions only. Push a version tag instead."
STABLE=
if [[ "${TAG:-}" =~ ^v([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
  STABLE=yes
  VERSION="${BASH_REMATCH[1]}"
  LABEL="$TAG"
  CREATE=(--verify-tag)
  PUBLISH=(--latest)
elif [[ "${TAG:-}" =~ ^ci-([0-9]+\.[0-9]+\.[0-9]+)-([1-9][0-9]*)$ ]]; then
  VERSION="${BASH_REMATCH[1]}-ci.${BASH_REMATCH[2]}"
  LABEL="$VERSION"
  [[ "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/main ]] || die "Pre-releases come from pushes to main only."
  # GitHub creates the tag on this commit at the moment the draft is published.
  CREATE=(--target "$GITHUB_SHA" --prerelease)
  PUBLISH=(--prerelease --latest=false)
fi
[[ -n "${VERSION:-}" && "${EXPECTED_SHA256:-}" =~ ^[0-9a-f]{64}$ && -d "${1:-}" ]] || die "TAG, EXPECTED_SHA256 and the folder with the APK are needed."
cd "$1"
APK="Contri-App-$LABEL.apk"
SUMS="contri-$LABEL-sha256.txt"
SCRIPTS="$(dirname "$(realpath "$OLDPWD/${BASH_SOURCE[0]}")")"
same() { [[ "$(sha256sum "$1" | cut -d' ' -f1)" == "$EXPECTED_SHA256" ]]; }

step "Checking the file from the build job"
[[ -f "$APK" && -f "$SUMS" ]] || die "The build job's APK or checksum file is missing."
same "$APK" || die "The APK is not the file the build job verified."
sha256sum -c "$SUMS"

tag_commit() { gh api "repos/$GITHUB_REPOSITORY/commits/$TAG" --jq .sha; }
latest_tag() { gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name; }

step "Checking that $TAG is free and unmoved"
if [[ -n "$STABLE" ]]; then
  [[ "$(tag_commit)" == "$GITHUB_SHA" ]] || die "Tag $TAG no longer points to the commit that was built."
else
  TAGS="$(gh api "repos/$GITHUB_REPOSITORY/git/matching-refs/tags/$TAG" --jq '.[].ref')"
  ! grep -Fxq "refs/tags/$TAG" <<<"$TAGS" || die "Tag $TAG already exists. Tags are never moved. Push again for a new build number."
fi
# Includes drafts, which "gh release view" can miss.
RELEASES="$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases" --jq '.[].tag_name')"
! grep -Fxq "$TAG" <<<"$RELEASES" || die "A release for $TAG already exists. Releases are never replaced. If it is a draft from a failed run, delete that draft on GitHub and re-run this job."
PREVIOUS_TAG="$(latest_tag)"

step "Uploading to a draft"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
node "$SCRIPTS/release-notes.mjs" "$VERSION" "$EXPECTED_SHA256" "$(stat -c %s "$APK")" "$PREVIOUS_TAG" \
  "$GITHUB_SHA" "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" > "$WORK/notes.md"
gh release create "$TAG" "$APK" "$SUMS" "${CREATE[@]}" --draft --title "Contri $LABEL" --notes-file "$WORK/notes.md"
gh release download "$TAG" --dir "$WORK/draft"
same "$WORK/draft/$APK" || die "The uploaded APK differs from the build. The release stays a draft."
cmp "$SUMS" "$WORK/draft/$SUMS"

take_back() {
  gh release edit "$TAG" --draft=true
  die "$1 $TAG is a draft again, so nobody can download it."
}

step "Publishing, then downloading it the way a user would"
gh release edit "$TAG" --draft=false "${PUBLISH[@]}"
BASE="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/releases/download/$TAG"
mkdir "$WORK/public"
for file in "$APK" "$SUMS"; do
  curl --fail --silent --show-error --location --retry 8 --retry-all-errors --output "$WORK/public/$file" "$BASE/$file" \
    || take_back "$file could not be downloaded."
done
if ! same "$WORK/public/$APK" || ! (cd "$WORK/public" && sha256sum -c "$SUMS"); then
  take_back "The public download differs from the build."
fi
if [[ -n "$STABLE" ]]; then
  [[ "$(latest_tag)" == "$TAG" ]] || die "$TAG is published and correct, but GitHub does not show it as Latest."
else
  [[ "$(gh api "repos/$GITHUB_REPOSITORY/releases/tags/$TAG" --jq .prerelease)" == true && "$(latest_tag)" != "$TAG" ]] \
    || take_back "GitHub does not show it as a pre-release."
  [[ "$(tag_commit)" == "$GITHUB_SHA" ]] || take_back "The new tag is not on the commit that was built."
fi

step "Published $BASE/$APK"
echo "The public APK is the file this run built: $EXPECTED_SHA256"
