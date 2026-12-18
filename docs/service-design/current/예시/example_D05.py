"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if not isinstance(x.get('caseId'),str) or not x['caseId'].strip() or ('STATUS' not in x['purposes'] and x.get('requestIds')):return {'active':False}
    if not isinstance(x.get('grant'),str) or not x['grant'].strip() or not x['agree'] or not x['sites'] or not x['purposes'] or set(x['sites'])-{'SOCIAL','VIDEO'} or set(x['purposes'])-{'REPORT','STATUS','FACE_PAST','PUBLIC','ACCOUNT','HASH','PROTECT','NOTICE','CANCEL'}:return {'active':False}
    if 'STATUS' in x['purposes'] and (len(x['sites'])!=1 or x['purposes']!=['STATUS'] or len(x.get('requestIds',[]))!=1 or not isinstance(x['requestIds'][0],str) or not x['requestIds'][0].strip()):return {'active':False}
    if 'sessionScope' in x:
        scope=x['sessionScope']
        if x['purposes']!=['STATUS'] or not x.get('sameTab') or scope.get('enabled') is not True or not x.get('session') or not x.get('account'):return {'active':False}
        if any(scope.get(k)!=x.get(k) for k in ('caseId','account','session')) or scope.get('site')!=x['sites'][0] or scope.get('requestId')!=x['requestIds'][0]:return {'active':False}
        if scope.get('remaining',0)<1 or not scope.get('nextAt',1)<=x.get('now',0)<scope.get('expires',0) or scope.get('interval',0)<=0:return {'active':False}
        return dict(caseId=x['caseId'],sites=x['sites'],grant=x['grant'],active=True,purposes=['STATUS'],requestIds=x['requestIds'],sessionScope=deepcopy(scope))
    return dict(caseId=x['caseId'],sites=x['sites'],grant=x['grant'],active=True,purposes=x['purposes'],requestIds=x.get('requestIds',[]))
