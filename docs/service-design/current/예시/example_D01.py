"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x['resume']:return {'route':'RESTORE'}
    if not x['start'] or not x['issued']:return {'route':'WAIT'}
    return dict(caseId=x['issued'],route='INTAKE')
