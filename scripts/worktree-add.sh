#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: bash ./scripts/worktree-add.sh <branch-name> [base-ref]" >&2
  exit 2
fi

BRANCH="$1"
BASE_REF="${2:-HEAD}"
REPO_ROOT="$(git rev-parse --show-toplevel)"
REPO_NAME="$(basename "$REPO_ROOT")"
SLUG="$(printf '%s' "$BRANCH" | tr '/[:space:]' '--' | tr -cd 'A-Za-z0-9._-')"
WORKTREE_DIR="${HOME}/.cache/worktrees/${REPO_NAME}/${SLUG}"

mkdir -p "$(dirname "$WORKTREE_DIR")"

if [[ -f "${REPO_ROOT}/scripts/ensure-ext4-deps.sh" ]]; then
  bash "${REPO_ROOT}/scripts/ensure-ext4-deps.sh" >/dev/null
fi

if git -C "$REPO_ROOT" show-ref --verify --quiet "refs/heads/${BRANCH}"; then
  git -C "$REPO_ROOT" worktree add "$WORKTREE_DIR" "$BRANCH"
else
  git -C "$REPO_ROOT" worktree add -b "$BRANCH" "$WORKTREE_DIR" "$BASE_REF"
fi

if [[ -d "${REPO_ROOT}/node_modules" && ! -e "${WORKTREE_DIR}/node_modules" ]]; then
  ln -s "${REPO_ROOT}/node_modules" "${WORKTREE_DIR}/node_modules"
fi

echo "$WORKTREE_DIR"
