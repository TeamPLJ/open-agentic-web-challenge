"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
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
