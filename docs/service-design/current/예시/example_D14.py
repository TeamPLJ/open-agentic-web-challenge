"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if x.get('state') in ('VERIFY_ACCOUNT','RETRY_CHECK','REJECTED'):
        return dict(next=x['state'],write=False)
    if x.get('entry'):
        e=x['entry']
        if e.get('site')!=x.get('site') or e.get('requestId')!=x.get('requestId'):return {'state':'INVALID'}
        terminal={'RESOLVED':'VERIFY','DECLINED':'REVIEW_REASON','NO_ACTION':'SUPPORT','PENDING':'WAIT'}
        if e.get('code') in terminal:return dict(next=terminal[e['code']],write=False)
        if not e.get('service') or not e.get('postId') or e.get('site')!=x.get('site') or e.get('requestId')!=x.get('requestId'):return {'state':'INVALID'}
        target=e['service']+'/'+e['postId']
        if not x.get('target'):return dict(next='CONFIRM_TARGET',target=target,write=False)
        if target!=x['target']:return {'state':'INVALID'}
        if e['code']=='NEED_INFO' and e.get('missing'):return dict(next='PREPARE_SUPPLEMENT',target=target,missing=e['missing'],write=False)
        return dict(next='WAIT',write=False)
    if x['site']!=x['replySite'] or x['target']!=x['replyTarget'] or x['requestId']!=x['replyRequest']:return {'state':'INVALID'}
    return dict(next={'NEED_INFO':'PREPARE_SUPPLEMENT','RESOLVED':'VERIFY','DECLINED':'REVIEW_REASON','NO_ACTION':'SUPPORT'}.get(x['code'],'WAIT'),write=False)
