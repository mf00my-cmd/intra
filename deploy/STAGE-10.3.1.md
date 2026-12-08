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

## Audit decisions (mandatory before PR 19 merge)
Extract packets: one source or bounded fragment. Analyse packets: related observations, with separate global synthesis. Critique packet identity must derive from stable candidate content/IDs, not array offsets. Bound actual serialized request size including prompt and output reserve. No omitted candidates silently completed.
Track actual direct and transitive source dependencies per checkpoint; remove global invalidation only after precise invalidation and privacy tests pass. Audit all source deletion, topic deletion, trash purge, privacy restriction, job deletion and scrub paths; do not assume cascades cover them. Raw and normalized payloads need independently versioned lifecycles before Stage 10.3.2; retain authorized raw data for renormalization without a paid request.
Recovery regression must be included in PR 19 before merge. Instrument synthetic provider call counts by role and packet, and independently compare persisted billing ledger deltas by role. Fail after one successful critique packet, restart worker, assert zero additional extract/analyse/completed critique calls and charges, and no duplicate persisted results. Publish actual test log and CI link. Test source deletion and restriction, indirect dependencies, unaffected packet reuse, changed prompt/model and reordered candidates. No paid calls. Current implementation is not accepted.

## Minimum deletion acceptance scenarios
In PR 19, test actual application paths: hard-delete a processed source and remove all dependent raw/normalized checkpoints; delete a job and verify checkpoint and dependency cascades; trash a processed source, prevent checkpoint use while trashed, then purge and verify deletion. Retain checkpoints during reversible trash only if consistent with existing privacy policy; otherwise document conservative deletion. Topic deletion must be verified to route through covered source deletion or remain a deployment blocker. Full privacy-mode migration/renormalization is Stage 10.3.2 debt, but restricted source data must never be reused or transmitted in 10.3.1; scrub retained prohibited payloads before production deployment. Normalized payloads are sensitive too. No deployment until these guarantees are tested.

## Privacy acceptance boundary and Stage 10.3.2 debt
Stage 10.3.1 requires logical deletion: a unique synthetic source marker must exist in a raw checkpoint before permanent deletion and must be absent from every readable SQLite table after deletion. Reversible trash retains checkpoints but prohibits their use until restoration. Physical erasure from WAL, database free pages, filesystem and backups is separate Stage 10.3.2 work (secure_delete, WAL rotation and backup retention policy). Stage 10.3.2 must audit all SQL triggers and alternate deletion/update paths for checkpoint invalidation bypasses. The existing library erase command rejects non-trash entries; this is not yet a proven system-wide invariant. No production deployment or paid model calls before 10.3.1 acceptance.

## P0: packet-scoped invalidation
The three unconditional checkpoint deletion triggers in migration 019 are a merge blocker, not deferred audit debt. Invalidation must select the complete checkpoint primary key (job_id, stage, packet_id, input_hash, format_version) from vector_checkpoint_dependency for the changed source_kind and source_id. Every packet that actually consumed the changed source must be invalidated; unrelated packets must survive, even within the same job. Dependency registration must reflect actual direct and transitive packet inputs, not merely mentions or the whole job context. Acceptance: two independent source records and two packets; change one record; assert its dependent packet is invalidated and the other survives and remains reusable. No new invalidation test until the trigger implementation is corrected; obtain trash marker test output first.

## Source granularity limitation
Source stamps currently cover the entire record. Editing one fragment may invalidate every fragment of that record; independent records must remain reusable. Fragment-level stamps and stable segmentation are deferred to Stage 10.3.4. Packet input hashes must include the actual question and must not depend on unrelated job-wide source digests. Cost estimates must include retry scenarios; 30% is a planning assumption, not measured telemetry.
