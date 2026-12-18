"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    passes=set()
    for i in range(1,8):
        group=[e for e in x['evidence'] if e.get('check')==i]
        if group and all(type(e['check']) is int and e.get('build')==x['build'] and e.get('verified') is True and e.get('real') is True for e in group):passes.add(i)
    return dict(build=x['build'],pending=sorted(set(range(1,8))-passes),ready=x['integrated'] and x['officialPass'] and x['exactUrl'] and len(passes)==7 and all(e['build']==x['build'] for e in x['evidence']))
