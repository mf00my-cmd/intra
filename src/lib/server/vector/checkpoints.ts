import { db } from '../db';
import { hash } from './context';

export type CheckpointStage = 'extract' | 'analyse' | 'critique';
export type CheckpointKey = {
  jobId: string;
  stage: CheckpointStage;
  packetId: string;
  inputHash: string;
  formatVersion: number;
};

export function checkpointHash(input: unknown): string {
  return hash(JSON.stringify(input));
}

export function packetInputHash(input: {role:string;data:unknown;prompt:string;model:string;endpoint:string;output:number;reasoning:unknown;dependencies:unknown}): string {
  return checkpointHash(input);
}

export function readCheckpoint(key: CheckpointKey): { raw: unknown; normalized: unknown } | undefined {
  const row = db().prepare(`SELECT raw_payload, normalized_payload FROM vector_stage_checkpoint
    WHERE job_id=? AND stage=? AND packet_id=? AND input_hash=? AND format_version=?`)
    .get(key.jobId,key.stage,key.packetId,key.inputHash,key.formatVersion);
  if (!row) return undefined;
  return {raw:JSON.parse(String(row.raw_payload)),normalized:JSON.parse(String(row.normalized_payload))};
}

// Caller must hold the job lease, verify all dependencies and commit any
// associated durable state in the same transaction. Do not log payloads.
export function writeCheckpoint(key: CheckpointKey, raw: unknown, normalized: unknown, dependencies: readonly {source:{kind:string;id:string};stamp:string}[]): void {
  db().prepare(`INSERT INTO vector_stage_checkpoint
    (job_id,stage,packet_id,input_hash,format_version,raw_payload,normalized_payload,created_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`)
    .run(key.jobId,key.stage,key.packetId,key.inputHash,key.formatVersion,
      JSON.stringify(raw),JSON.stringify(normalized),Date.now());
  const insert = db().prepare(`INSERT INTO vector_checkpoint_dependency
    (job_id,stage,packet_id,input_hash,format_version,source_kind,source_id,source_stamp)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`);
  for (const {source,stamp} of dependencies) insert.run(key.jobId,key.stage,key.packetId,key.inputHash,key.formatVersion,source.kind,source.id,stamp);
}
