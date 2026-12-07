import { test,expect } from '@playwright/test';
import { mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

test('релиз запускает прежний контейнер при сбое до миграций', () => {
  const temp = mkdtempSync(join(tmpdir(),'intra-release-test-'));
  const target = 'a'.repeat(40);
  const old = 'b'.repeat(40);
  const path = join(temp,'bin');
  try {
    mkdirSync(path);
    mkdirSync(join(temp,'deploy'));
    mkdirSync(join(temp,'state'));
    writeFileSync(join(temp,'.env.production'),'INTRA_DOMAIN=intra.example.org\n');
    writeFileSync(join(temp,'deploy','preflight'),'exit 0\n');
    writeFileSync(join(temp,'deploy','intra'),'[[ "$1" != backup || "$FAIL_AT" != backup ]]\n');
    writeFileSync(join(temp,'release'),readFileSync('deploy/release','utf8')
      .replace('cd /opt/intra','cd "$FAKE_ROOT"').replace('state=/var/lib/intra-ops','state="$FAKE_ROOT/state"'));
    const fake = (name:string,script:string) => writeFileSync(join(path,name),'#!/bin/bash\n'+script,{mode:0o700});
    fake('git',`printf '%s\n' "$*" >> "$FAKE_ROOT/git.log"
    case "$*" in
      'status --porcelain --untracked-files=no') ;;
      'rev-parse HEAD') echo "${old}";;
      'rev-parse FETCH_HEAD') echo "${target}";;
      *) ;;
    esac\n`);
    fake('docker',`printf '%s\\n' "$*" >> "$FAKE_ROOT/docker.log"
      case "$*" in
        *' ps -q app') echo app;;
        inspect*) echo healthy;;
        *' build --pull app') [[ "$FAIL_AT" != build ]];;
        *' up -d --wait --wait-timeout 120 app') [[ "$FAIL_AT" != migration ]];;
        *) ;;
      esac\n`);
    const run = (phase:string) => {
      writeFileSync(join(temp,'docker.log'),'');
      writeFileSync(join(temp,'git.log'),'');
      const result = spawnSync('bash',[join(temp,'release')],{input:target+'\n',encoding:'utf8',
        env:{...process.env,FAKE_ROOT:temp,FAIL_AT:phase,PATH:path+':'+process.env.PATH}});
      return {result,log:readFileSync(join(temp,'docker.log'),'utf8')};
    };
    const backup = run('backup');
    expect(backup.result.status).not.toBe(0);
    expect(backup.log).toContain(' stop app');
    expect(backup.log).toContain(' start app');
    expect(backup.log).toContain('--no-build --no-recreate app');
    expect(backup.log).not.toContain('build --pull app');
    const build = run('build');
    expect(build.result.status).not.toBe(0);
    expect(build.log).toContain(' start app');
    expect(readFileSync(join(temp,'git.log'),'utf8')).toContain('switch --quiet --detach '+old);
    const migration = run('migration');
    expect(migration.result.status).not.toBe(0);
    expect(migration.log).toContain(' up -d --wait --wait-timeout 120 app');
    expect(migration.log).not.toContain(' start app');
    expect(readFileSync(join(temp,'state','pending'),'utf8').trim()).toBe(target);
  } finally { rmSync(temp,{recursive:true,force:true}); }
});
