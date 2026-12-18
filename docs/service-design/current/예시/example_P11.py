"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x['type'] not in x.get('types',[x['type']]) or x['site']!='SOCIAL' or x['type'] not in ('NCII','SYNTHETIC') or not x['consented'] or x['purpose']!='HASH':return {'state':'STOP'}
    return dict(kind='HASH',ref=x['ref'],requestId=x['issued'])
