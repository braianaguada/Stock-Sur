param([Parameter(Mandatory=$true)][string]$PgBin,[Parameter(Mandatory=$true)][int]$Port,[Parameter(Mandatory=$true)][string]$WorkDir)
$ErrorActionPreference='Stop'
$env:PGHOST='127.0.0.1';$env:PGPORT="$Port";$env:PGUSER='supabase_admin';$env:PGDATABASE='postgres';$env:PGCLIENTENCODING='UTF8'
$psql=Join-Path $PgBin 'psql.exe'
$check=(& $psql -X -At -v ON_ERROR_STOP=1 -c "select count(*) from public.qa_remito_ids where k in ('company','standalone','actor','tech','item')").Trim()
if($LASTEXITCODE -ne 0 -or $check -ne '5'){throw 'Synthetic fixture required'}
if(!(Test-Path -LiteralPath $WorkDir)){New-Item -ItemType Directory -Path $WorkDir|Out-Null}
$prefix="begin; select set_config('request.jwt.claim.sub',public.qa_qid('actor')::text,true);select set_config('request.jwt.claims',jsonb_build_object('sub',public.qa_qid('actor'),'role','authenticated')::text,true);set local role authenticated;"
$create="select public.create_internal_material_withdrawal(public.qa_qid('company'),public.qa_qid('standalone'),public.qa_qid('tech'),'QA concurrente',null,1,jsonb_build_array(jsonb_build_object('item_id',public.qa_qid('item'),'quantity',15,'unit','m')));"
function Run([string]$name,[string]$sql){
 $file=Join-Path $WorkDir ($name+'.sql');[IO.File]::WriteAllText($file,$sql,[Text.UTF8Encoding]::new($false))
 Start-Process -FilePath $psql -ArgumentList @('-X','-v','ON_ERROR_STOP=1','-f',('"' + $file + '"')) -WindowStyle Hidden -RedirectStandardOutput (Join-Path $WorkDir ($name+'.out')) -RedirectStandardError (Join-Path $WorkDir ($name+'.err')) -PassThru
}
function WaitSleep{
 for($i=0;$i -lt 60;$i++){
  $sleep=(& $psql -X -At -c "select count(*) from pg_stat_activity where application_name='qa_internal_a' and wait_event='PgSleep'").Trim()
  if($sleep -eq '1'){return}
  Start-Sleep -Milliseconds 100
 }
 throw 'First session failed to reach held transaction'
}
function Finish($process){$process.WaitForExit();return $process.ExitCode}
$a=Run 'create-a' ("set application_name='qa_internal_a';"+$prefix+$create+"select pg_sleep(5);commit;")
WaitSleep
$watch=[Diagnostics.Stopwatch]::StartNew()
$b=Run 'create-b' ($prefix+$create+'commit;')
$br=Finish $b;$ar=Finish $a;$watch.Stop()
if($ar -ne 0 -or $br -ne 0 -or $watch.Elapsed.TotalSeconds -lt 2){throw 'Concurrent idempotency test failed'}
$counts=(& $psql -X -At -c "select count(*), (select count(*) from public.stock_movements where cost_document_id=public.qa_qid('standalone')) from public.documents where id=public.qa_qid('standalone')").Trim()
if($counts -ne '1|0'){throw 'Duplicate document or stock touched in draft'}
$issue=Run 'issue' ($prefix+"select public.issue_document(public.qa_qid('standalone'));commit;")
if((Finish $issue) -ne 0){throw 'Issue failed'}
$line="(select line_id from public.work_material_rows(public.qa_qid('company'),null) where document_id=public.qa_qid('standalone'))"
$confirm="select public.confirm_work_material($line,10,'QA confirmado concurrente');"
$return="select public.save_remito_return_atomic(public.qa_qid('company'),public.qa_qid('standalone'),null,jsonb_build_array(jsonb_build_object('origin_line_id',$line,'quantity',6)),'QA exceso concurrente',true,public.qa_qid('return1'),null);"
$a=Run 'confirm-a' ("set application_name='qa_internal_a';"+$prefix+$confirm+"select pg_sleep(5);commit;")
WaitSleep
$watch2=[Diagnostics.Stopwatch]::StartNew()
$b=Run 'return-b' ($prefix+$return+'commit;')
$br=Finish $b;$ar=Finish $a;$watch2.Stop()
if($ar -ne 0 -or $br -eq 0 -or $watch2.Elapsed.TotalSeconds -lt 2){throw 'Return/confirmation did not serialize'}
$results=(& $psql -X -At -c "select count(*) from public.documents where origin_document_id=public.qa_qid('standalone')").Trim()
if($results -ne '0'){throw 'Conflicting return was not rolled back'}
Write-Output ('PASS: same UUID create converged / wait '+[math]::Round($watch.Elapsed.TotalSeconds,2)+'s; confirmation vs excess return serialized and rejected / wait '+[math]::Round($watch2.Elapsed.TotalSeconds,2)+'s; zero duplicates')
