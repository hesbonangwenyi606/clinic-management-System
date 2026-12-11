#!/usr/bin/env bash
# Called after the deployment entry point has validated evidence and pulled the
# selected images. The caller owns the lock, Compose target and release state.
cms_apply_release_runtime() {
  write_state in_progress || return
  # Keep old writers stopped if migration or privilege application fails.
  "${compose[@]}" stop api worker || return
  if [[ "$operation" == deploy ]] && ! "${compose[@]}" --profile maintenance run --rm migrate; then
    write_state migration_failed || return
    echo 'Migration failed; application services were not switched. Deployment state requires operator review.' >&2
    return 1
  fi
  "${compose[@]}" up -d nginx db redis web api worker || return
  if ! verify_release_smoke; then
    write_state smoke_failed || return
    echo 'Readiness or smoke verification failed; release state requires operator review before another deployment.' >&2
    return 1
  fi
  write_state active
}
