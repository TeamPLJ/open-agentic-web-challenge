"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    passes=set()
    for i in range(1,8):
        group=[e for e in x['evidence'] if e.get('check')==i]
        if group and all(type(e['check']) is int and e.get('build')==x['build'] and e.get('verified') is True and e.get('real') is True for e in group):passes.add(i)
    return dict(build=x['build'],pending=sorted(set(range(1,8))-passes),ready=x['integrated'] and x['officialPass'] and x['exactUrl'] and len(passes)==7 and all(e['build']==x['build'] for e in x['evidence']))
