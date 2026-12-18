"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if len(x['tools'])!=len(set(x['tools'])) or set(x['agents'])&set(x['tools']):return {'state':'INVALID'}
    if not x['resolved'] or x['front'] not in x['agents'] or len(x['agents'])!=len(set(x['agents'])) or set(x['references'])-set(x['agents']+x['tools']) or x['code']:return {'state':'INVALID'}
    return dict(start=x['front'],available=x['peers'])
