"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if 'toolResults' in x:
        r=x['toolResults']
        fail=dict(state='HOLD',released=True)
        if x.get('purpose')!='FACE_PAST' or not r.get('models',{}).get('ready') or not r.get('created',{}).get('case_id'):return fail
        items=r.get('intake',[])
        if not items or any(t.get('original_destroyed') is not True or t.get('error') for t in items):return fail
        ids=[t.get('record_id') for t in items if t.get('accepted') is True]
        count=r.get('template',{}).get('from_records')
        if not all(ids) or len(set(ids))!=len(ids) or len(ids)<2 or count!=len(ids):return fail
        x=dict(x,case_id=r['created']['case_id'],from_records=count,expires_in=r.get('status',{}).get('expires_in',0))

    if x.get('module')!='FACE' or not x.get('ready') or not isinstance(x.get('modelVersion'),str) or not x['modelVersion'].strip() or x['modelVersion']!=x.get('installed'):return {'state':'HOLD','released':True}
    if not x['consented'] or not x['allowed'] or not x['ready'] or x['purpose'] not in ('FACE_PAST','PROTECT') or x['source']!='SELF' or type(x.get('faces')) is not int or x['faces']!=1:return {'state':'HOLD','released':True}
    if x.get('purpose')=='FACE_PAST':
        import re
        if not re.fullmatch('[0-9a-f]{16}',x.get('case_id','')) or x.get('expires_in',0)<=0 or x.get('from_records',0)<2:return {'state':'HOLD','released':True}
    return dict(purpose=x['purpose'],ref=x['alias'],released=True)
