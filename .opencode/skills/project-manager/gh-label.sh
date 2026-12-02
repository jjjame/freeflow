#!/usr/bin/env bash
set -euo pipefail

STATE_LABELS=(blocked ready-for-agent ready-for-human in-progress needs-info)

usage() {
  cat <<'EOF'
Usage: gh-label.sh --repo <owner/repo> --issue <n> [--remove <label>]...
                   [--add <label>]... [--allow-none] [--dry-run]

Swap state labels on one issue. Exactly one state label must remain unless
--allow-none is used on a closed issue or the epic. Requires gh and jq.
EOF
}

die() {
  printf 'gh-label: %s\n' "$*" >&2
  exit 2
}

json_array() {
  if (($# == 0)); then
    printf '[]'
    return
  fi
  printf '%s\n' "$@" | jq -R . | jq -s -c .
}

is_state() {
  local candidate=$1 label
  for label in "${STATE_LABELS[@]}"; do
    [[ $candidate == "$label" ]] && return 0
  done
  return 1
}

repo=""
issue=""
add=()
remove=()
allow_none=false
dry_run=false

while (($#)); do
  case "$1" in
    --repo)
      (($# >= 2)) || die "--repo needs a value"
      repo=$2
      shift 2
      ;;
    --issue)
      (($# >= 2)) || die "--issue needs a value"
      issue=$2
      shift 2
      ;;
    --add)
      (($# >= 2)) || die "--add needs a value"
      add+=("$2")
      shift 2
      ;;
    --remove)
      (($# >= 2)) || die "--remove needs a value"
      remove+=("$2")
      shift 2
      ;;
    --allow-none)
      allow_none=true
      shift
      ;;
    --dry-run)
      dry_run=true
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      die "unknown argument: $1"
      ;;
  esac
done

[[ -n $repo ]] || die "--repo is required"
[[ $repo =~ ^[A-Za-z0-9][A-Za-z0-9_-]*/[A-Za-z0-9_.-]+$ ]] || die "--repo must be owner/repo"
[[ $issue =~ ^[1-9][0-9]*$ ]] || die "--issue must be a positive integer"
((${#add[@]} + ${#remove[@]} > 0)) || die "give at least one --add or --remove"

for label in "${add[@]}" "${remove[@]}"; do
  is_state "$label" || die "label must be one of ${STATE_LABELS[*]}"
done
for label in "${add[@]}"; do
  for other in "${remove[@]}"; do
    [[ $label != "$other" ]] || die "cannot add and remove $label"
  done
done

command -v gh >/dev/null || die "missing command: gh"
command -v jq >/dev/null || die "missing command: jq"

current_repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
[[ $current_repo == "$repo" ]] || die "repo mismatch: current $current_repo, requested $repo"

issue_json=$(gh issue view "$issue" --repo "$repo" --json state,labels)
state=$(jq -r '.state' <<<"$issue_json")
mapfile -t before < <(jq -r '.labels[].name' <<<"$issue_json")

declare -A next=()
for label in "${before[@]}"; do
  next["$label"]=1
done
for label in "${remove[@]}"; do
  unset 'next[$label]'
done
for label in "${add[@]}"; do
  next["$label"]=1
done

mapfile -t after < <(printf '%s\n' "${!next[@]}" | sort)
if ((${#next[@]} == 0)); then
  after=()
fi
states=()
for label in "${after[@]}"; do
  is_state "$label" && states+=("$label")
done

if [[ $state == CLOSED && ${#states[@]} -gt 0 ]]; then
  die "closed issues cannot carry state labels"
fi
if [[ " ${before[*]} " == *" epic "* && ${#states[@]} -gt 0 ]]; then
  die "epic issues cannot carry state labels"
fi
if [[ ${#states[@]} -ne 1 ]]; then
  allowed_none=false
  if [[ $allow_none == true && ${#states[@]} -eq 0 ]]; then
    if [[ $state == CLOSED || " ${before[*]} " == *" epic "* ]]; then
      allowed_none=true
    fi
  fi
  if [[ $allowed_none != true ]]; then
    die "result would have ${#states[@]} state labels (${states[*]:-none}); exactly one is required"
  fi
fi

before_json=$(json_array "${before[@]}")
after_json=$(json_array "${after[@]}")

if [[ $dry_run == true ]]; then
  jq -n --arg repo "$repo" --argjson issue "$issue" \
    --argjson before "$before_json" --argjson after "$after_json" \
    '{repo: $repo, issue: $issue, before: $before, after: $after, dryRun: true}'
  exit 0
fi

args=(issue edit "$issue" --repo "$repo")
for label in "${remove[@]}"; do
  args+=(--remove-label "$label")
done
for label in "${add[@]}"; do
  args+=(--add-label "$label")
done
gh "${args[@]}"

updated_json=$(gh issue view "$issue" --repo "$repo" --json labels)
mapfile -t actual < <(jq -r '.labels[].name' <<<"$updated_json")
actual_states=()
for label in "${actual[@]}"; do
  is_state "$label" && actual_states+=("$label")
done
expected=$(printf '%s\n' "${states[@]}" | sort)
got=$(printf '%s\n' "${actual_states[@]}" | sort)
if [[ $expected != "$got" ]]; then
  die "label change not applied: expected ${states[*]:-none}, got ${actual_states[*]:-none}"
fi

actual_json=$(json_array "${actual[@]}")
jq -n --arg repo "$repo" --argjson issue "$issue" \
  --argjson before "$before_json" --argjson after "$actual_json" \
  '{repo: $repo, issue: $issue, before: $before, after: $after}'
