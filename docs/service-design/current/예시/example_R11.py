"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    pair={'site':x['site'],'requestId':x['requestId']}
    g=x['newGrant']
    if not g.get('grant') or 'spent' not in x or g['grant'] in x['spent']:return {'state':'STOP','calls':0}
    if not isinstance(x.get('requestId'),str) or not x['requestId'].strip():return {'state':'STOP','calls':0}
    if not x['login'] or not x['fresh'] or pair not in x['requests'] or not g.get('active') or g['caseId']!=x['caseId'] or g['purposes']!=['STATUS'] or g['sites']!=[x['site']] or g['requestIds']!=[x['requestId']]:return {'state':'STOP','calls':0}
    if x['history']=='PENDING' and not x['retry']:
        scope=x.get('sessionScope') or {}
        if not (scope==g.get('sessionScope') and x.get('sameTab') and scope.get('enabled') is True and x.get('account') and x.get('session')
            and all(x.get(k)==scope.get(k) for k in ('caseId','session','account','site','requestId'))
            and scope.get('remaining',0)>0 and scope.get('nextAt',1)<=x.get('now',0)<scope.get('expires',0)):return {'state':'STOP','calls':0}
    elif not x['retry'] and (x['history']!='UNKNOWN' or x['retries']!=0):return {'state':'STOP','calls':0}
    if x['retry'] and (x['history']!='LOOKUP_FAILED' or not x['sameTab'] or x['retries']!=0):return {'state':'STOP','calls':0}
    return dict(site=x['site'],action='report_status',args={'requestId':x['requestId']},statusReads=1,retries=int(x['retry']))
