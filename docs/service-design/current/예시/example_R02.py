"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if len(x['tools'])!=len(set(x['tools'])) or set(x['agents'])&set(x['tools']):return {'state':'INVALID'}
    if not x['resolved'] or x['front'] not in x['agents'] or len(x['agents'])!=len(set(x['agents'])) or set(x['references'])-set(x['agents']+x['tools']) or x['code']:return {'state':'INVALID'}
    return dict(start=x['front'],available=x['peers'])
