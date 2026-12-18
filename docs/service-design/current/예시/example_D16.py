"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if not x['withdraw'] or x['grant']!=x['current']:return {'state':'UNCHANGED'}
    return dict(active=False,cleared=['answers','approval','ref'],cancelSent=False)
