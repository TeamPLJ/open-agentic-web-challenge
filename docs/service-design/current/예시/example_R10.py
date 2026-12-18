"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if not x['attempted']:return {'state':'UNSENT'}
    pair={k:x[k] for k in ('site','requestId')}
    a=x.get('attempt') or {}
    if not all(a.get(k) for k in ('caseId','account','purpose','target')) or any(a.get(k)!=v for k,v in pair.items()):return {'state':'INVALID'}
    r=x.get('response')
    if r is None:return dict(state='UNKNOWN_OUTCOME',requests=[pair],attempt=a,write=False)
    if not isinstance(r,dict) or any(k in r and r[k]!=v for k,v in pair.items()):return {'state':'INVALID'}
    if r.get('code') in ('IN_PROGRESS','CONFLICT','INVALID','NOT_FOUND') and r.get('stored')==0 and not r.get('receiptId'):
        return dict(state='REJECTED',code=r['code'],requests=[pair],write=False)
    if not r.get('receiptId') or any(r.get(k)!=v for k,v in pair.items()):return {'state':'INVALID'}
    return dict(response=r)
