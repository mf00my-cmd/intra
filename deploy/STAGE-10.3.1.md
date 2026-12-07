# Stage 10.3.1 — durable stage recovery

Base: 76927ec487297ab9d145e654d7031d894e32d8ef. No production deployment or paid provider calls during development.

## Existing gaps
engine.ts processVectorJob persists extraction versions under extraction_checkpoint, but analyse and critique are called again after failure. fit() can silently omit candidates. Do not mark omitted work complete. Persist currently finalizes jobs; separate intermediate writes from finalization.

## Contract
A durable work unit is a bounded input packet, not an entire job. Stable server-assigned packet/object key; stage; job ID; canonical input hash including source stamps, dependency versions, actual prompt, model/config and schema version; upstream checkpoint references; state; raw provider response and normalized output stored separately with format versions. Unique identity per job/stage/packet/input hash. Candidate identities must be stable across retries; critique indexes are local to the packet. Record coverage and outstanding work. Do not infer completion from an empty output unless validated.

Store raw output only in private database, never diagnostics, public fixtures or logs. Before enabling persistence, implement source dependency invalidation and deletion/scrubbing for raw and normalized payloads, including indirect dependencies. Revalidate source permissions and stamps on reuse. No reuse across changed inputs or incompatible normalization versions; renormalization may reuse raw output if still authorized and compatible. Do not store secrets.

Commit validated output and completion atomically. Lease ownership and idempotent final writes prevent duplicate results. A failed critique retries only unfinished critique packets. Existing extraction checkpoints remain compatible. Never promise exactly-once billing for a crash between provider execution and durable receipt; account for ambiguous calls and avoid automatic unbounded retry.

## Acceptance (synthetic provider only)
- Fail analyse after extract; retry with zero additional extract calls.
- Fail critique after at least one successful critique packet; restart process; no additional extract/analyse or completed critique calls.
- Verify per-role ledger deltas, not total spend (unfinished critique may incur cost).
- Change source/context/schema; stale checkpoint cannot be reused.
- Delete/restrict a source; raw and normalized checkpoint data scrubbed, including dependent packets.
- Crash before/after persistence; no duplicate versions or lost pending packets.
- Oversized input and omitted candidates remain pending or explicitly diagnosed.
- Migration from 018 preserves existing jobs, knowledge, and extraction checkpoints.
- Existing CI, isolated Docker and new regression tests pass.

## Scope
Implement checkpoint storage and lifecycle first, then integrate bounded extract/analyse/critique packets and tests. Do not change publication policy, provider pricing, or production configuration in this stage. No claim of completion until acceptance passes.
