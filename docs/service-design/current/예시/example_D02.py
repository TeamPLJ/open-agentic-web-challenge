"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if 'statement' in x:
        r=x['statement']
        if x.get('subject')!='SELF_ADULT' or x.get('region') not in ('US','KR'):return dict(state='GUIDANCE',calls=0)
        if not x.get('caseId') or not x.get('person') or not r.get('id') or not r.get('targets'):return dict(state='HOLD')
        return dict(person=x['person'],claim={k:r[k] for k in ('id','targets','change','denied','private','unauthorized','identity','revision','exceptions') if k in r},caseId=x['caseId'])

    if x['subject']!='SELF_ADULT' or x['region'] not in ('US','KR'):return {'state':'GUIDANCE','calls':0}
    types=x.get('types',[x['type']])
    if not types or x['type'] not in types or set(types)-{'NCII','SYNTHETIC','IMPERSONATION'}:return {'state':'GUIDANCE','calls':0}
    return dict({k:x[k] for k in ('caseId','type','subject','region','clue') if k in x},types=list(dict.fromkeys(types)),intimate=x.get('intimate') if type(x.get('intimate')) is bool else None)
