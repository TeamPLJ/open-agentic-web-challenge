"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if 'assessments' in x:
        rows=[]
        for item in x['assessments']:
            key=item['key']
            if key[0]!=x.get('caseId') or len(key)!=4:return {'state':'INVALID'}
            target=key[2]+'/'+key[3]
            reason=item.get('decision',{})
            if reason.get('state')=='HOLD':outcome,code='HELD','INSUFFICIENT_EVIDENCE'
            elif reason.get('qualified') is True and reason.get('basisFor')==item.get('candidate') and reason.get('basisVersion')==item.get('version'):
                missing=item.get('form',{})
                if missing.get('missing') and missing.get('target')==target:outcome,code='WAITING','MISSING_FIELDS'
                elif 'form' in item:return {'state':'INVALID'}
                else:outcome,code='READY','EVIDENCE_CHECKED'
            else:return {'state':'INVALID'}
            rows.append(dict(target=target,outcome=outcome,reasonCode=code))
        x=dict(x,investigation=rows)

    if 'investigation' in x:
        counts={}; rows=[]
        for item in x['investigation']:
            status=item.get('outcome')
            if status not in ('HELD','EXCLUDED','READY','WAITING','UNAVAILABLE'):return {'state':'INVALID'}
            counts[status]=counts.get(status,0)+1
            rows.append(dict(target=item['target'],outcome=status,reasonCode=item['reasonCode']))
        return dict(report=dict(counts=counts,items=rows,receipts=[{k:r[k] for k in ('site','requestId','code','receiptId') if k in r} for r in x['entries']]),deletionVerified=False)

    entries=deepcopy(x['entries']); e=x.get('response')
    invalid={'state':'INVALID'}
    if x.get('state')=='REJECTED' or x.get('lookupCode') in ('NOT_FOUND','LOOKUP_FAILED'):
        if e is not None or len(x.get('requests',[]))!=1:return invalid
        pair=x['requests'][0]
        if pair not in x.get('attempts',[]) or pair.get('site') not in x['sites'] or not x['accountVerified']:return invalid
        rejected=x.get('state')=='REJECTED'
        code=x.get('code') if rejected else x['lookupCode']
        if rejected and code not in ('IN_PROGRESS','CONFLICT','INVALID','NOT_FOUND'):return invalid
        state='REJECTED' if rejected else 'RETRY_CHECK' if code=='LOOKUP_FAILED' else 'VERIFY_ACCOUNT'
        return dict(caseId=x['caseId'],entries=entries,waiting=x['waiting'],deletionVerified=False,state=state,code=code,requests=[pair],write=False)
    if e is not None and x.get('state')=='UNKNOWN_OUTCOME':return invalid
    if e is None:
        if x.get('state')!='UNKNOWN_OUTCOME' or len(x.get('requests',[]))!=1:return invalid
        e=dict(x['requests'][0],code='UNKNOWN_OUTCOME',revision=0)
    elif not e.get('receiptId') or type(e.get('revision')) is not int or e['revision']<1 or not e.get('code'):return invalid
    if e.get('code')=='NEED_INFO':
        if e.get('service') not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(e.get('site'),[]) or not e.get('postId') or not e.get('missing'):return invalid
    pair={k:e.get(k) for k in ('site','requestId')}
    if not pair['requestId'] or pair['site'] not in x['sites'] or not x['accountVerified'] or pair not in x.get('attempts',[]):return invalid
    found=next((r for r in entries if all(r[k]==v for k,v in pair.items())),None)
    if found is None:entries.append(e)
    elif found.get('receiptId') and e['revision']>0 and e.get('receiptId')!=found['receiptId']:return invalid
    elif e['revision']>found['revision']:entries[entries.index(found)]=e
    return dict(caseId=x['caseId'],entries=entries,waiting=x['waiting'],deletionVerified=False)
