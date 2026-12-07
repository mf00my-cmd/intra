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

test('приёмка отделяет тестовый бюджет и снимок от рабочего контейнера', () => {
  const temp=mkdtempSync(join(tmpdir(),'intra-acceptance-test-'));
  const sha='a'.repeat(40);
  try {
    for(const dir of ['bin','state','deploy','candidate','candidate/deploy']) mkdirSync(join(temp,dir));
    const fake=(name:string,body:string)=>writeFileSync(join(temp,'bin',name),'#!/bin/bash\n'+body,{mode:0o700});
    writeFileSync(join(temp,'deploy','preflight'),'exit 0');
    writeFileSync(join(temp,'deploy','intra'),'mkdir -p "$2"; cd "$2"; printf snapshot >intra.sqlite; sha256sum intra.sqlite >SHA256SUMS');
    writeFileSync(join(temp,'candidate','deploy','sqlite.mjs'),'console.log("fixture")');
    const script=readFileSync('deploy/acceptance','utf8')
      .replace('cd /opt/intra','cd "$FAKE_ROOT"').replace('state=/var/lib/intra-ops','state="$FAKE_ROOT/state"');
    fake('systemctl','[[ "$*" == "is-active --quiet intra-backup.timer" ]]');
    fake('git',`case "$1" in
      cat-file) exit 0;;
      archive) tar -C "$FAKE_ROOT/candidate" -cf - .;;
    esac`);
    fake('docker',`printf '%s\\n' "$1" >> "$FAKE_ROOT/actions"
      case "$1" in
        inspect) echo healthy;;
        image) echo sha256:fixture;;
        compose)
          case "$*" in
            *" ps "*) cat >/dev/null; echo app;;
            *" exec "*) if [[ "$*" == *"prices.some"* ]]; then echo '{"INTRA_VECTOR_KEY":"synthetic-secret"}'; else echo '{"healthy":true}'; fi;;
            *) exit 1;;
          esac;;
        run)
          printf '%s\\n' "$*" >> "$FAKE_ROOT/run"
          if [[ "$*" == *'INTRA_LIVE_SYNTHESIS=1'* ]]; then
            [[ "$*" == *'INTRA_VECTOR_MONTHLY_RUB=7'* ]] || exit 1
            read -r cfg
            [[ "$cfg" == *'synthetic-secret'* ]] || exit 1
            echo '{"synthetic":true}'
            [[ "$FAKE_PAID_RESULT" != budget ]] || exit 75
          elif [[ "$*" == *'restored.sqlite'* ]]; then
            [[ "$*" == *'--network none'* && "$(cat)" == snapshot ]] || exit 1
          fi;;
      esac`);
    const run=(rub:string,mode='full',paidResult='pass')=>spawnSync('bash',['-s','--',sha,rub,mode],{encoding:'utf8',input:script,
      env:{...process.env,FAKE_PAID_RESULT:paidResult,FAKE_ROOT:temp,PATH:join(temp,'bin')+':'+process.env.PATH}});
    expect(run('26').status).toBe(64);
    const free=run('0');
    expect(free.status,free.stderr).toBe(0);
    expect(readFileSync(join(temp,'run'),'utf8')).not.toContain('INTRA_LIVE_SYNTHESIS=1');
    const paid=run('7','repeat');
    expect(paid.status,paid.stderr).toBe(0);
    expect(paid.stderr).toContain('проверка сохранённого образа и снимка');
    expect(paid.stderr).not.toContain('сборка кандидата');
    expect(readFileSync(join(temp,'actions'),'utf8').match(/^build$/gm)).toHaveLength(1);
    expect(run('7','repeat','budget').status).toBe(75);
    const prepared=readFileSync(join(temp,'state','acceptance',sha+'.prepared'),'utf8').split('\n')[0];
    writeFileSync(join(prepared,'snapshot','intra.sqlite'),'changed');
    expect(run('7','repeat').status).not.toBe(0);
    const log=readFileSync(join(temp,'run'),'utf8');
    expect(log).toContain('INTRA_VECTOR_MONTHLY_RUB=7');
    expect(log).not.toContain('synthetic-secret');
    expect(log).not.toMatch(/--volume|--mount/);
  } finally { rmSync(temp,{recursive:true,force:true}); }
});
