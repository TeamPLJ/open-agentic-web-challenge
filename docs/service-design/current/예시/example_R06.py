"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    import math
    if len(set(x['chain']))!=len(x['chain']):return {'state':'CYCLE'}
    keys=('depth','agent','remote','parallel','seconds')
    for field in ('limits','projected'):
        if not isinstance(x.get(field),dict) or set(x[field])!=set(keys):return {'state':'OVER_BUDGET'}
        for k,z in x[field].items():
            if type(z) not in (int,float) or not math.isfinite(z) or z<0 or (k!='seconds' and type(z)!=int):return dict(state='OVER_BUDGET',limit=k)
    for k in keys:
        if x['projected'][k]>x['limits'][k]:return dict(state='OVER_BUDGET',limit=k)
    if x.get('remoteStep') is False:return dict(allowed=True,remaining=0)
    used=x['projected']['remote']
    if x.get('remoteStep') is not True or x.get('restored') is not False or used<1:return dict(state='OVER_BUDGET',limit='remote')
    return dict(allowed=True,remaining=x['limits']['remote']-used+1)
