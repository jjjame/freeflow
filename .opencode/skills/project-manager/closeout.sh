#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
LABEL_SCRIPT="$SCRIPT_DIR/gh-label.sh"

usage() {
  cat <<'EOF'
Usage: closeout.sh --repo <owner/repo> --epic <n> --ticket <n> --attempt <n>
                   --feature <branch> --pr <n> --merge-sha <sha>
                   --check <name> [--check <name>]...
                   [--result <path>]

Verify one done ticket from its merged PR, merge commit and CI on that merge
commit, then post Done, close it and remove its state label. Close the epic when
every sub-issue is closed. Requires bash, gh, git and jq.
EOF
}

die() {
  printf 'closeout: %s\n' "$*" >&2
  exit 2
}

failed() {
  printf 'closeout: verification failed: %s\n' "$*" >&2
  exit 1
}

pending() {
  printf 'closeout: pending: %s\n' "$*" >&2
  exit 3
}

repo=""
epic=""
ticket=""
attempt=""
feature=""
pr=""
merge_sha=""
result=""
checks=()

while (($#)); do
  case "$1" in
    --repo)
      (($# >= 2)) || die "--repo needs a value"
      repo=$2
      shift 2
      ;;
    --epic)
      (($# >= 2)) || die "--epic needs a value"
      epic=$2
      shift 2
      ;;
    --ticket)
      (($# >= 2)) || die "--ticket needs a value"
      ticket=$2
      shift 2
      ;;
    --attempt)
      (($# >= 2)) || die "--attempt needs a value"
      attempt=$2
      shift 2
      ;;
    --feature)
      (($# >= 2)) || die "--feature needs a value"
      feature=$2
      shift 2
      ;;
    --pr)
      (($# >= 2)) || die "--pr needs a value"
      pr=$2
      shift 2
      ;;
    --merge-sha)
      (($# >= 2)) || die "--merge-sha needs a value"
      merge_sha=$2
      shift 2
      ;;
    --check)
      (($# >= 2)) || die "--check needs a value"
      checks+=("$2")
      shift 2
      ;;
    --result)
      (($# >= 2)) || die "--result needs a value"
      result=$2
      shift 2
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
[[ $epic =~ ^[1-9][0-9]*$ ]] || die "--epic must be a positive integer"
[[ $ticket =~ ^[1-9][0-9]*$ ]] || die "--ticket must be a positive integer"
[[ $attempt =~ ^[1-9][0-9]*$ ]] || die "--attempt must be a positive integer"
[[ $pr =~ ^[1-9][0-9]*$ ]] || die "--pr must be a positive integer"
[[ $epic != "$ticket" ]] || die "--epic and --ticket must differ"
[[ $merge_sha =~ ^([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$ ]] || die "--merge-sha must be a full Git SHA"
((${#checks[@]} > 0)) || die "at least one --check is required"
git check-ref-format "refs/heads/$feature" >/dev/null 2>&1 || die "invalid feature branch: $feature"

command -v gh >/dev/null || die "missing command: gh"
command -v git >/dev/null || die "missing command: git"
command -v jq >/dev/null || die "missing command: jq"

if [[ -z $result ]]; then
  result=$(git rev-parse --git-path tech-lead/result.json 2>/dev/null) || die "not a Git repository"
fi
[[ -f $result ]] || failed "result file not found: $result"
jq -e 'type == "object"' "$result" >/dev/null 2>&1 || failed "result is not a JSON object: $result"

if ! jq -e \
  --argjson ticket "$ticket" \
  --argjson attempt "$attempt" \
  --argjson pr "$pr" \
  --arg feature "$feature" \
  --arg merge "$merge_sha" \
  '.status == "done"
   and .ticket == $ticket
   and .attempt == $attempt
   and .evidence.pr == $pr
   and (.evidence.featureBranch == $feature
        or .evidence.featureBranch == ("origin/" + $feature))
   and .evidence.mergeCommit == $merge' \
  "$result" >/dev/null; then
  failed "result does not describe this done attempt"
fi

criteria_count=$(jq -r '.evidence.criteria | length? // 0' "$result")
[[ $criteria_count =~ ^[1-9][0-9]*$ ]] || failed "result has no acceptance criteria"
bad_criteria=$(jq -r '[.evidence.criteria[] | select(.status != "pass")] | length' "$result")
[[ $bad_criteria == 0 ]] || failed "not every acceptance criterion passed"
[[ $(jq -r '.evidence.testTreeUnchanged // false' "$result") == true ]] || failed "result says the test tree changed"

if ! jq -e '
  . as $root
  | ["general", "security"] as $required
  | all($required[]; . as $r
      | (([$root.rounds[]? | .verdicts[$r]? | select(. != null)] | last)
         // $root.evidence.reviews[$r].verdict
         // "") == "pass")
' "$result" >/dev/null; then
  failed "latest general and security review verdicts are not both pass"
fi

qa_verdict=$(jq -r '.evidence.qa.verdict // empty' "$result")
[[ $qa_verdict == pass ]] || failed "QA verdict is not pass"
secrets_status=$(jq -r '.evidence.secrets.status // empty' "$result")
[[ $secrets_status == pass ]] || failed "secrets status is not pass"

staging_criteria_count=$(jq -r '.evidence.stagingCriteria | length? // 0' "$result")
if [[ $staging_criteria_count =~ ^[1-9][0-9]*$ ]]; then
  [[ $(jq -r '.evidence.staging.verdict // empty' "$result") == pass ]] \
    || failed "staging verdict is not pass"
  [[ $(jq -r '.evidence.staging.commit // empty' "$result") == "$merge_sha" ]] \
    || failed "staging commit is not the merge commit"
  [[ -n $(jq -r '.evidence.staging.url // empty' "$result") ]] \
    || failed "staging URL is missing"
  [[ $(jq -r '.evidence.staging.health.live // empty' "$result") == pass ]] \
    || failed "staging liveness is not pass"
  [[ $(jq -r '.evidence.staging.health.ready // empty' "$result") == pass ]] \
    || failed "staging readiness is not pass"
  bad_staging=$(jq -r '[.evidence.staging.criteria[]? | select(.status != "pass")] | length' "$result")
  [[ $bad_staging == 0 ]] || failed "not every staging criterion passed"
  missing_staging=$(jq -r '
    (.evidence.stagingCriteria // []) as $required
    | ([.evidence.staging.criteria[]?.id] // []) as $seen
    | [$required[] | select(. as $id | ($seen | index($id)) == null)]
    | length' "$result")
  [[ $missing_staging == 0 ]] || failed "staging criteria evidence is incomplete"
fi

merged_prs=$(gh pr list --repo "$repo" --state merged --search "\"Closes #$ticket\"" \
  --json number,baseRefName,mergeCommit,url,body)
merged_prs=$(jq -c --argjson ticket "$ticket" '
  [ .[]
    | select((.body // "") | test("(?i)(close[sd]?|fix(es|ed)?|resolve[sd]?)\\s+#" + ($ticket | tostring) + "\\b"))
  ]' <<<"$merged_prs")
pr_count=$(jq -r 'length' <<<"$merged_prs")
[[ $pr_count -ge 1 ]] || failed "no merged PR references Closes #$ticket"
candidate=$(jq -c --argjson pr "$pr" '[.[] | select(.number == $pr)][0] // empty' <<<"$merged_prs")
[[ -n $candidate ]] || failed "the merged PRs referencing Closes #$ticket do not include #$pr"
candidate_base=$(jq -r '.baseRefName' <<<"$candidate")
[[ $candidate_base == "$feature" ]] || failed "PR #$pr targets $candidate_base, not $feature"
candidate_merge=$(jq -r '.mergeCommit.oid? // .mergeCommit // empty' <<<"$candidate")
[[ $candidate_merge == "$merge_sha" ]] || failed "PR #$pr merge commit is $candidate_merge, not $merge_sha"

pr_json=$(gh pr view "$pr" --repo "$repo" \
  --json number,state,baseRefName,mergeCommit,url,closingIssuesReferences,body)
[[ $(jq -r '.state' <<<"$pr_json") == MERGED ]] || failed "PR #$pr is not merged"
[[ $(jq -r '.baseRefName' <<<"$pr_json") == "$feature" ]] || failed "PR #$pr does not target $feature"
pr_merge=$(jq -r '.mergeCommit.oid? // .mergeCommit // empty' <<<"$pr_json")
[[ $pr_merge == "$merge_sha" ]] || failed "PR #$pr merge commit is $pr_merge, not $merge_sha"
if ! jq -e --argjson ticket "$ticket" --arg repo "$repo" '
  any(.closingIssuesReferences[]?;
      .number == $ticket
      and ((.repository.nameWithOwner? // $repo) == $repo))
  or ((.body // "") | test("(?i)(close[sd]?|fix(es|ed)?|resolve[sd]?)\\s+#" + ($ticket | tostring) + "\\b"))
' <<<"$pr_json" >/dev/null; then
  failed "PR #$pr does not close ticket #$ticket in $repo"
fi
pr_url=$(jq -r '.url' <<<"$pr_json")

git fetch --quiet -- origin "refs/heads/$feature" || failed "git fetch failed for $feature"
remote_ref="origin/$feature"
git rev-parse --verify --quiet "$remote_ref^{commit}" >/dev/null || failed "missing $remote_ref; fetch it first"
if ! git cat-file -e "$merge_sha^{commit}" 2>/dev/null; then
  failed "merge commit $merge_sha is not available locally"
fi
git merge-base --is-ancestor "$merge_sha" "$remote_ref" || failed "merge commit $merge_sha is not on $remote_ref"
while IFS=$'\t' read -r other_pr other_base other_merge; do
  [[ -n $other_pr ]] || continue
  [[ $other_base == "$feature" ]] || failed "merged PR #$other_pr targets $other_base, not $feature"
  [[ -n $other_merge ]] || failed "merged PR #$other_pr has no merge commit"
  git cat-file -e "$other_merge^{commit}" 2>/dev/null \
    || failed "merged PR #$other_pr merge commit $other_merge is not available locally"
  git merge-base --is-ancestor "$other_merge" "$merge_sha" \
    || failed "merged PR #$other_pr merge commit $other_merge is not contained in $merge_sha"
done < <(jq -r '.[] | [.number, .baseRefName, (.mergeCommit.oid? // .mergeCommit // "")] | @tsv' <<<"$merged_prs")

reviewed_head=$(jq -r '.evidence.head // empty' "$result")
[[ $reviewed_head =~ ^([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$ ]] || failed "result has no reviewed head SHA"
[[ $reviewed_head != "$merge_sha" ]] || failed "reviewed head equals the merge commit"
if ! git cat-file -e "$reviewed_head^{commit}" 2>/dev/null; then
  failed "reviewed head $reviewed_head is not available locally"
fi
git merge-base --is-ancestor "$reviewed_head" "$merge_sha" || failed "reviewed head $reviewed_head is not an ancestor of the merge commit"

runs_json=$(gh run list --repo "$repo" --commit "$merge_sha" --limit 100 \
  --json databaseId,workflowName,status,conclusion,headSha,url)
problems=()
waiting=()
declare -A check_urls=()
for check in "${checks[@]}"; do
  workflows=$(jq -r --arg check "$check" --arg sha "$merge_sha" \
    '[.[] | select(.headSha == $sha and .workflowName == $check)]' <<<"$runs_json")
  if [[ $(jq -r 'length' <<<"$workflows") -gt 0 ]]; then
    success=$(jq -r '[.[] | select(.status == "completed" and .conclusion == "success")] | length' <<<"$workflows")
    if [[ $success -gt 0 ]]; then
      check_urls["$check"]=$(jq -r '[.[] | select(.status == "completed" and .conclusion == "success")][0].url // empty' <<<"$workflows")
      continue
    fi
    running=$(jq -r '[.[] | select(.status != "completed")] | length' <<<"$workflows")
    if [[ $running -gt 0 ]]; then
      waiting+=("$check")
      continue
    fi
    problems+=("$check: workflow did not succeed on the merge commit")
    continue
  fi

  found=false
  found_pending=false
  while IFS= read -r run_id; do
    [[ -n $run_id ]] || continue
    run_json=$(gh run view "$run_id" --repo "$repo" --json jobs,status,conclusion,headSha,url)
    job_success=$(jq -r --arg check "$check" \
      '[.jobs[]? | select(.name == $check and .status == "completed" and .conclusion == "success")] | length' \
      <<<"$run_json")
    if [[ $job_success -gt 0 ]]; then
      check_urls["$check"]=$(jq -r '.url // empty' <<<"$run_json")
      found=true
      break
    fi
    job_pending=$(jq -r --arg check "$check" \
      '[.jobs[]? | select(.name == $check and .status != "completed")] | length' \
      <<<"$run_json")
    if [[ $job_pending -gt 0 ]]; then
      found_pending=true
    fi
  done < <(jq -r '.[].databaseId' <<<"$runs_json")

  if [[ $found == true ]]; then
    continue
  fi
  if [[ $found_pending == true ]]; then
    waiting+=("$check")
    continue
  fi
  problems+=("$check: no successful run or job on the merge commit")
done

if ((${#problems[@]} > 0)); then
  printf 'closeout: verification failed:\n' >&2
  printf '  - %s\n' "${problems[@]}" >&2
  exit 1
fi
if ((${#waiting[@]} > 0)); then
  pending "${waiting[*]}"
fi

criteria=$(jq -r '[.evidence.criteria[].id] | join(", ")' "$result")
check_parts=()
for check in "${checks[@]}"; do
  url=${check_urls[$check]:-}
  if [[ -n $url ]]; then
    check_parts+=("$check ($url)")
  else
    check_parts+=("$check")
  fi
done
check_list=$(printf '%s, ' "${check_parts[@]}")
check_list=${check_list%, }
done_body="Done. Evidence: $pr_url, CI on merge $merge_sha: $check_list. Criteria verified: $criteria."

comments_json=$(gh issue view "$ticket" --repo "$repo" --json comments)
has_done=$(jq -r '[.comments[].body | select(startswith("Done. Evidence:"))] | length' <<<"$comments_json")
if [[ $has_done -eq 0 ]]; then
  gh issue comment "$ticket" --repo "$repo" --body "$done_body" >/dev/null
  printf 'closeout: posted Done on #%s\n' "$ticket"
else
  printf 'closeout: Done already present on #%s\n' "$ticket"
fi

ticket_state=$(gh issue view "$ticket" --repo "$repo" --json state --jq '.state')
if [[ $ticket_state == OPEN ]]; then
  gh issue close "$ticket" --repo "$repo" --reason completed >/dev/null
  printf 'closeout: closed #%s\n' "$ticket"
else
  printf 'closeout: #%s already closed\n' "$ticket"
fi

states=$(gh issue view "$ticket" --repo "$repo" --json labels \
  --jq '[.labels[].name] | map(select(. == "blocked" or . == "ready-for-agent" or . == "ready-for-human" or . == "in-progress" or . == "needs-info")) | .[]')
if [[ -n $states ]]; then
  args=(--repo "$repo" --issue "$ticket" --allow-none)
  while IFS= read -r label; do
    args+=(--remove "$label")
  done <<<"$states"
  bash "$LABEL_SCRIPT" "${args[@]}" >/dev/null
  printf 'closeout: removed state labels from #%s\n' "$ticket"
fi

epic_json=$(gh issue view "$epic" --repo "$repo" --json state,subIssues,comments)
epic_state=$(jq -r '.state' <<<"$epic_json")
if [[ $epic_state != OPEN ]]; then
  printf 'closeout: epic #%s already closed\n' "$epic"
  exit 0
fi

total=$(jq -r '.subIssues.totalCount // 0' <<<"$epic_json")
nodes=$(jq -r '.subIssues.nodes | length' <<<"$epic_json")
open=$(jq -r '[.subIssues.nodes[] | select(.state == "OPEN")] | length' <<<"$epic_json")
has_next=$(jq -r '.subIssues.hasNextPage // false' <<<"$epic_json")
if [[ $total -gt 0 && $nodes -eq $total && $open -eq 0 && $has_next == false ]]; then
  epic_body="All sub-issues are closed and verified."
  has_epic_comment=$(jq -r --arg body "$epic_body" '[.comments[].body | select(. == $body)] | length' <<<"$epic_json")
  if [[ $has_epic_comment -eq 0 ]]; then
    gh issue comment "$epic" --repo "$repo" --body "$epic_body" >/dev/null
  fi
  gh issue close "$epic" --repo "$repo" --reason completed >/dev/null
  printf 'closeout: closed epic #%s\n' "$epic"
else
  printf 'closeout: epic #%s remains open (%s/%s sub-issues closed)\n' \
    "$epic" "$((total - open))" "$total"
fi
