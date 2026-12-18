"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('state') in ('VERIFY_ACCOUNT','RETRY_CHECK','REJECTED'):
        return dict(next=x['state'],write=False)
    if x.get('entry'):
        e=x['entry']
        if not e.get('service') or not e.get('postId') or e.get('site')!=x.get('site') or e.get('requestId')!=x.get('requestId'):return {'state':'INVALID'}
        target=e['service']+'/'+e['postId']
        if not x.get('target'):return dict(next='CONFIRM_TARGET',target=target,write=False)
        if target!=x['target']:return {'state':'INVALID'}
        if e['code']=='NEED_INFO' and e.get('missing'):return dict(next='OPEN_ORIGINAL',target=target,missing=e['missing'],write=False)
        return dict(next='WAIT',write=False)
    if x['site']!=x['replySite'] or x['target']!=x['replyTarget'] or x['requestId']!=x['replyRequest']:return {'state':'INVALID'}
    return dict(next={'NEED_INFO':'OPEN_ORIGINAL','RESOLVED':'VERIFY','DECLINED':'REVIEW_REASON','NO_ACTION':'SUPPORT'}.get(x['code'],'WAIT'),write=False)
